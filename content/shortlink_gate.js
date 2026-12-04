// Extension "gate" page: the request to a shortlink host was intercepted by
// declarativeNetRequest and redirected here with ?orig=<original url>. We solve
// it via the API, show progress, then navigate to the final URL. This works even
// when the shortlink server replies with a 302, because the request never reached
// the server.
(function(){
    "use strict";

    var startedAt = Date.now();
    var origUrl = "";
    try{
        // read everything after "?orig=" (do not use searchParams; raw URL may
        // contain '?' or '&')
        var s = location.href;
        var i = s.indexOf("?orig=");
        origUrl = i >= 0 ? decodeURIComponent(s.slice(i + 6)) : "";
    }catch(e){}

    function $(id){ return document.getElementById(id); }
    var elStatus = $("status"), elCount = $("count"), elBar = $("bar"), elSub = $("sub"),
        elUrl = $("url"), elActions = $("actions"), elSpin = $("spin"), elLogo = $("logo");
    try{ elLogo.src = chrome.runtime.getURL("assets/images/tertuyul.png"); }catch(e){}

    function setStatus(t){ elStatus.textContent = t || ""; }
    function setCount(t){ elCount.textContent = t || ""; }
    function setSub(t){ elSub.textContent = t || ""; }
    function setProgress(f){ elBar.style.width = Math.max(0, Math.min(1, f)) * 100 + "%"; }
    function showSpinner(on){ elSpin.style.display = on ? "block" : "none"; }
    function setUrl(u){
        if(u){ elUrl.style.display = "inline-block"; elUrl.textContent = u; elUrl.href = u; }
        else { elUrl.style.display = "none"; elUrl.textContent = ""; }
    }
    function mkBtn(text, primary, onClick){
        var b = document.createElement("button");
        b.textContent = text;
        b.className = primary ? "primary" : "secondary";
        b.addEventListener("click", function(e){ e.preventDefault(); onClick(); });
        return b;
    }
    function renderActions(opts){
        elActions.style.display = "flex";
        elActions.innerHTML = "";
        if(opts.retry){ elActions.appendChild(mkBtn("Retry", true, function(){ location.reload(); })); }
        if(opts.cancel){ elActions.appendChild(mkBtn(opts.cancelLabel || "Cancel", false, function(){ cancelAll(); })); }
    }
    function hideActions(){ elActions.style.display = "none"; elActions.innerHTML = ""; }

    var finalUrl = "";
    var delaySec = 60;
    var phase = "solving";     // solving | redirect | done
    var timer = null;

    // Remove our DNR interception rules, then navigate to the original shortlink
    // so it loads normally (used when disabled or when the user cancels).
    function passThrough(){
        function nav(){
            try{
                if(origUrl){ window.location.href = origUrl; }
                else if(history.length > 1){ history.back(); }
                else { location.href = "about:blank"; }
            }catch(e){}
        }
        try{
            if(chrome.declarativeNetRequest && chrome.declarativeNetRequest.getDynamicRules){
                chrome.declarativeNetRequest.getDynamicRules(function(rules){
                    var ids = (rules || []).map(function(r){ return r.id; }).filter(function(id){ return id >= 9000; });
                    chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: ids, addRules: [] }, function(){ nav(); });
                });
            }else{
                nav();
            }
        }catch(e){ nav(); }
    }

    function cancelAll(){
        phase = "done";
        if(timer){ clearTimeout(timer); }
        // leaving the gate: stop intercepting this host, then load the real page
        passThrough();
    }

    function showError(title, detail){
        showSpinner(false);
        elCount.style.display = "none";
        setProgress(0);
        elStatus.style.color = "#ff6b6b";
        setStatus(title || "Shortlink error");
        setSub(detail || "");
        setUrl("");
        renderActions({ retry: true, cancel: true, cancelLabel: "Cancel" });
    }

    function render(){
        var now = Date.now();
        var elapsed = now - startedAt;
        var total = delaySec * 1000;
        setProgress(Math.max(0, Math.min(1, elapsed / total)));
        if(phase === "solving"){
            setStatus("Solving shortlink…");
            setSub("Elapsed " + Math.round(elapsed / 1000) + "s");
            timer = setTimeout(render, 200);
        }else if(phase === "redirect"){
            var left = Math.max(0, Math.ceil((total - elapsed) / 1000));
            setStatus("Redirecting in");
            setCount(left + "s");
            setSub("Final link ready — solver done, waiting for redirect window.");
            timer = setTimeout(render, 200);
        }
    }

    function go(){
        if(phase === "done"){ return; }
        phase = "done";
        if(timer){ clearTimeout(timer); }
        hideActions();
        setStatus("Redirecting now…");
        setCount("0s");
        setProgress(1);
        setUrl(finalUrl);
        setTimeout(function(){ try{ window.location.href = finalUrl; }catch(e){} }, 800);
    }

    function start(){
        if(!origUrl){ showError("Invalid shortlink", "Missing original URL."); return; }
        showSpinner(true);
        elStatus.style.color = "#cfd8e6";
        elCount.style.display = "";
        setCount("");
        setProgress(0);
        setSub("Elapsed 0s");
        renderActions({ cancel: true, cancelLabel: "Cancel" });
        render();

        // Read config FRESH from storage (avoid any cached value) so a disabled
        // toggle is always respected here.
        chrome.storage.local.get("config", function(result){
            var config = (result && result.config) || {};
            if(!config.isPluginEnabled || !config.solveShortlink || !config.apiKey){
                // Solver disabled: make sure this host isn't intercepted anymore,
                // then let the page load normally.
                passThrough();
                return;
            }
            var parsed = parseInt(config.shortlinkRedirectDelay, 10);
            delaySec = (Number.isFinite(parsed) && parsed > 0) ? parsed : 60;

            var api = new tertuyul({
                apiKey: config.apiKey,
                service: "api.tertuyul.my.id",
                defaultTimeoutToken: 300,
                defaultTimeout: 30,
                pollingInterval: 5
            });

            api.shortlink({ url: origUrl }).then(function(res){
                finalUrl = (res && res.code) ? String(res.code).trim() : "";
                if(!finalUrl || !/^https?:\/\//i.test(finalUrl)){
                    showError("Shortlink could not be resolved",
                        "The solver did not return a final link (expired, login required, or unsupported).");
                    return;
                }
                showSpinner(false);
                setUrl(finalUrl);
                setSub("Final link ready.");
                var elapsed = Date.now() - startedAt;
                var total = delaySec * 1000;
                if(elapsed >= total){
                    go();
                }else{
                    phase = "redirect";
                    timer = setTimeout(function(){ /* render continues */ }, 0);
                    render();
                    setTimeout(go, total - elapsed + 50);
                }
            }).catch(function(err){
                if(timer){ clearTimeout(timer); }
                showError("Shortlink error",
                    "Failed to process shortlink: " + (err && err.message ? err.message : "unknown error"));
            });
        });
    }

    start();
})();
