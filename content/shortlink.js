// Shortlink auto-solver (isolated world content script).
// When the current page host matches a configured shortlink host, the extension
// asks the API to resolve the shortlink to its final URL, prevents the page from
// redirecting itself, waits the configured delay (counted from the moment solving
// started, i.e. solve time is included), then navigates to the final URL.
(function(){
    "use strict";

    var startedAt = Date.now();
    var processed = false;

    function parseHosts(value){
        if(!value){ return []; }
        return String(value)
            .split(/[\s,]+/)
            .map(function(h){ return h.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""); })
            .filter(Boolean);
    }
    function hostMatches(hostname, hosts){
        hostname = (hostname || "").toLowerCase();
        return hosts.some(function(h){
            return hostname === h || hostname.endsWith("." + h);
        });
    }
    // Fixed default hosts (cannot be removed) + user's extra hosts.
    function allHosts(config){
        var out = [];
        function push(v){
            parseHosts(v).forEach(function(h){ if(out.indexOf(h) < 0){ out.push(h); } });
        }
        push(config.shortlinkDefaultHosts);
        push(config.shortlinkHosts);
        return out;
    }

    function postBlock(on){
        try{ window.postMessage({ source: "tertuyulExt", type: "shortlinkBlock", on: !!on }, "*"); }catch(e){}
    }
    function postGo(url){
        try{ window.postMessage({ source: "tertuyulExt", type: "shortlinkGo", url: url }, "*"); }catch(e){}
    }
    function postRelease(){
        try{ window.postMessage({ source: "tertuyulExt", type: "shortlinkRelease" }, "*"); }catch(e){}
    }

    var background = chrome.runtime.connect({ name: "shortlink" });

    // ---- on-screen status overlay (so the user knows what is happening) ----
    var overlay = null, elStatus = null, elCount = null, elSub = null, elBar = null, elSpin = null, elUrl = null, elActions = null;
    function ensureOverlay(){
        if(overlay && document.documentElement.contains(overlay)){ return overlay; }
        overlay = document.createElement("div");
        overlay.id = "mb-shortlink-overlay";
        overlay.style.cssText = "position:fixed;inset:0;z-index:2147483647;display:flex;align-items:center;justify-content:center;background:rgba(8,11,18,.78);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);font-family:system-ui,Segoe UI,Arial,sans-serif;";
        var card = document.createElement("div");
        card.style.cssText = "width:340px;max-width:92vw;background:linear-gradient(180deg,#171d30,#111624);border:1px solid #2b3550;border-radius:16px;padding:26px 24px 22px;text-align:center;box-shadow:0 18px 50px rgba(0,0,0,.55);color:#e9ecf5;";

        var brand = document.createElement("div");
        brand.textContent = "tertuyul";
        brand.style.cssText = "font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#6ea8ff;margin-bottom:14px;opacity:.9;";

        // logo + spinner row
        var logoWrap = document.createElement("div");
        logoWrap.style.cssText = "position:relative;width:64px;height:64px;margin:0 auto 14px;";
        var logo = document.createElement("img");
        try{ logo.src = chrome.runtime.getURL("assets/images/tertuyul.png"); }catch(e){}
        logo.style.cssText = "position:absolute;inset:0;margin:auto;width:44px;height:44px;object-fit:contain;border-radius:10px;";
        elSpin = document.createElement("div");
        elSpin.style.cssText = "position:absolute;inset:0;border-radius:50%;border:3px solid rgba(110,168,255,.18);border-top-color:#6ea8ff;animation:mb-sl-spin 0.85s linear infinite;box-sizing:border-box;";
        logoWrap.appendChild(elSpin);
        logoWrap.appendChild(logo);
        if(!document.getElementById("mb-sl-kf")){
            var st = document.createElement("style");
            st.id = "mb-sl-kf";
            st.textContent = "@keyframes mb-sl-spin{to{transform:rotate(360deg)}} @keyframes mb-sl-indet{0%{left:-40%}100%{left:100%}}";
            (document.head || document.documentElement).appendChild(st);
        }

        elStatus = document.createElement("div");
        elStatus.style.cssText = "font-size:15px;font-weight:600;color:#cfd8e6;margin-bottom:6px;";

        elCount = document.createElement("div");
        elCount.style.cssText = "font-size:40px;font-weight:800;line-height:1.1;color:#6ea8ff;margin-bottom:10px;letter-spacing:1px;";

        var barWrap = document.createElement("div");
        barWrap.style.cssText = "height:6px;border-radius:4px;background:#232b40;overflow:hidden;margin:6px 0 12px;";
        elBar = document.createElement("div");
        elBar.style.cssText = "height:100%;width:0%;background:linear-gradient(90deg,#3b82f6,#6ea8ff);transition:width .25s linear;";
        barWrap.appendChild(elBar);

        elSub = document.createElement("div");
        elSub.style.cssText = "font-size:12px;color:#8b96a8;line-height:1.5;word-break:break-all;";

        elUrl = document.createElement("a");
        elUrl.style.cssText = "display:none;font-size:11px;color:#6ea8ff;line-height:1.5;word-break:break-all;margin-top:8px;text-decoration:underline;cursor:pointer;";
        elUrl.target = "_blank";
        elUrl.rel = "noopener";
        elUrl.addEventListener("click", function(e){ e.preventDefault(); try{ window.open(elUrl.textContent, "_blank"); }catch(err){} });

        elActions = document.createElement("div");
        elActions.style.cssText = "display:none;gap:8px;margin-top:14px;justify-content:center;flex-wrap:wrap;";

        function mkBtn(text, primary, onClick){
            var b = document.createElement("button");
            b.textContent = text;
            b.style.cssText = "cursor:pointer;border-radius:8px;padding:8px 14px;font-size:13px;font-weight:600;border:1px solid " +
                (primary ? "#3b82f6;background:#2563eb;color:#fff;" : "#2f3a5c;background:#1a2136;color:#cfd8e6;");
            b.addEventListener("click", function(e){ e.preventDefault(); e.stopPropagation(); onClick(); });
            return b;
        }
        elActions._mkBtn = mkBtn;

        card.appendChild(brand);
        card.appendChild(logoWrap);
        card.appendChild(elStatus);
        card.appendChild(elCount);
        card.appendChild(barWrap);
        card.appendChild(elSub);
        card.appendChild(elUrl);
        card.appendChild(elActions);
        overlay.appendChild(card);
        (document.documentElement || document.body).appendChild(overlay);
        return overlay;
    }
    function setStatus(text){ try{ ensureOverlay(); elStatus.textContent = text || ""; }catch(e){} }
    function setCount(text){ try{ ensureOverlay(); elCount.textContent = text || ""; }catch(e){} }
    function setSub(text){ try{ ensureOverlay(); elSub.textContent = text || ""; }catch(e){} }
    function setUrl(url){
        try{
            ensureOverlay();
            if(url){
                elUrl.style.display = "block";
                elUrl.textContent = url;
                elUrl.href = url;
            }else{
                elUrl.style.display = "none";
                elUrl.textContent = "";
            }
        }catch(e){}
    }
    // Persistent error state: overlay stays, shows the error and action buttons.
    // Never auto-disappear, so the user always knows what happened.
    function showError(title, detail){
        try{
            ensureOverlay();
            showSpinner(false);
            elCount.style.display = "none";
            elBar.style.width = "0%";
            setStatus(title || "Shortlink error");
            elStatus.style.color = "#ff6b6b";
            setSub(detail || "");
            if(elUrl){ elUrl.style.display = "none"; }
            renderActions({ retry: true, cancel: true, cancelLabel: "Cancel" });
        }catch(e){}
    }
    function setProgress(frac){
        try{
            ensureOverlay();
            elBar.style.animation = "none";
            elBar.style.position = "relative";
            elBar.style.left = "0";
            elBar.style.width = Math.max(0, Math.min(1, frac)) * 100 + "%";
        }catch(e){}
    }
    function showSpinner(on){ try{ ensureOverlay(); elSpin.style.display = on ? "block" : "none"; }catch(e){} }
    function removeOverlay(){
        try{ if(overlay && overlay.parentNode){ overlay.parentNode.removeChild(overlay); } }catch(e){}
        overlay = null;
    }

    // Current run's cancel hook (set by start()). Calling cancel stops timers,
    // unblocks the page and closes the overlay.
    var cancelCurrent = null;
    function doCancel(){
        try{ if(cancelCurrent){ cancelCurrent(); } }catch(e){}
    }
    // Renders the action buttons for a given state.
    function renderActions(opts){
        try{
            ensureOverlay();
            elActions.style.display = "flex";
            elActions.innerHTML = "";
            if(opts && opts.retry){
                elActions.appendChild(elActions._mkBtn("Retry", true, function(){ try{ location.reload(); }catch(e){} }));
            }
            if(opts && opts.cancel){
                elActions.appendChild(elActions._mkBtn(opts.cancelLabel || "Cancel", false, doCancel));
            }
        }catch(e){}
    }
    function hideActions(){
        try{ if(elActions){ elActions.style.display = "none"; elActions.innerHTML = ""; } }catch(e){}
    }

    function requestSolve(url){
        return new Promise(function(resolve, reject){
            background.onMessage.addListener(function listener(msg){
                if(msg.action != "solve"){ return; }
                background.onMessage.removeListener(listener);
                if(msg.error){ reject(new Error(msg.error)); }
                else{ resolve(msg.response || {}); }
            });
            try{
                background.postMessage({ action: "solve", url: url });
            }catch(e){ reject(e); }
        });
    }

    function start(){
        if(processed){ return; }
        processed = true;
        startedAt = Date.now();

        postBlock(true);

        var finalUrl = "";
        var delaySec = 60;
        var phase = "solving";   // solving | redirect | done

        // One continuous progress bar 0 -> 1 across the whole timeline
        // (progress = elapsed / delay), so it never jumps or disappears.
        showSpinner(true);
        setStatus("Solving shortlink…");
        elStatus.style.color = "#cfd8e6";
        elCount.style.display = "";
        setCount("");
        setProgress(0);
        setSub("Elapsed 0s");
        // while processing, allow the user to cancel
        renderActions({ cancel: true, cancelLabel: "Cancel" });

        Config.getAll().then(function(config){
            if(!config.isPluginEnabled || !config.solveShortlink || !config.apiKey || !config.email){
                postRelease(); removeOverlay(); return;
            }
            var hosts = allHosts(config);
            if(!hostMatches(location.hostname, hosts)){
                postRelease(); removeOverlay(); return;
            }

            var parsed = parseInt(config.shortlinkRedirectDelay, 10);
            delaySec = (Number.isFinite(parsed) && parsed > 0) ? parsed : 60;

            var timer = null;
            function render(){
                var now = Date.now();
                var elapsedMs = now - startedAt;
                var totalMs = delaySec * 1000;
                var frac = Math.max(0, Math.min(1, elapsedMs / totalMs));
                setProgress(frac);

                if(phase === "solving"){
                    setStatus("Solving shortlink…");
                    setSub("Elapsed " + Math.round(elapsedMs / 1000) + "s");
                    timer = setTimeout(render, 200);
                }else if(phase === "redirect"){
                    var left = Math.max(0, Math.ceil((totalMs - elapsedMs) / 1000));
                    setStatus("Redirecting in");
                    setCount(left + "s");
                    setSub("Final link ready — solver done, waiting for redirect window.");
                    timer = setTimeout(render, 200);
                }
            }
            render();

            function go(){
                if(phase === "done"){ return; }
                phase = "done";
                if(timer){ clearTimeout(timer); }
                cancelCurrent = null;
                hideActions();
                setStatus("Redirecting now…");
                setCount("0s");
                setProgress(1);
                setSub("Final link ready.");
                setTimeout(function(){
                    postRelease();
                    try{ window.location.href = finalUrl; }catch(e){}
                    postGo(finalUrl);
                }, 800);
            }

            // Cancelling stops the run and hands control back to the page.
            cancelCurrent = function(){
                phase = "done";
                processed = true;
                if(timer){ clearTimeout(timer); }
                cancelCurrent = null;
                postBlock(false);
                postRelease();
                removeOverlay();
            };

            requestSolve(location.href).then(function(res){
                finalUrl = (res && res.url) ? String(res.url).trim() : "";
                if(!finalUrl || !/^https?:\/\//i.test(finalUrl)){
                    if(timer){ clearTimeout(timer); }
                    showError("Shortlink could not be resolved",
                        "The solver did not return a final link (it may be expired, require login, or be unsupported).");
                    return;
                }
                showSpinner(false);
                setUrl(finalUrl);
                setSub("Final link ready.");
                var totalMs = delaySec * 1000;
                var elapsedMs = Date.now() - startedAt;
                if(elapsedMs >= totalMs){
                    // solving already used up the whole window -> go now
                    go();
                }else{
                    phase = "redirect";
                    // render() keeps running and will reach the end
                    var wait = totalMs - elapsedMs;
                    setTimeout(go, wait + 50);
                }
            }).catch(function(err){
                if(timer){ clearTimeout(timer); }
                showError("Shortlink error",
                    "Failed to process shortlink: " + (err && err.message ? err.message : "unknown error"));
            });
        }).catch(function(){
            postBlock(false);
            removeOverlay();
        });
    }

    // inject the MAIN-world blocker as early as possible
    function injectMain(){
        if(document.getElementById("mb-shortlink-main")){ return; }
        var s = document.createElement("script");
        s.id = "mb-shortlink-main";
        s.src = chrome.runtime.getURL("content/shortlink_main.js");
        s.onload = function(){ this.remove(); };
        (document.head || document.documentElement).prepend(s);
    }

    // Host gate only here (not the solve flag): start() decides whether to solve
    // and releases the early guard when solving is disabled/unavailable. This
    // guarantees the early MAIN-world guard never leaves the page stuck.
    Config.getAll().then(function(config){
        if(!config){ return; }
        var hosts = allHosts(config);
        if(!hostMatches(location.hostname, hosts)){
            // not a shortlink host — if the early guard somehow fired, release it
            if(window.__mbShortlinkEarly){ postRelease(); }
            return;
        }
        injectMain();
        if(document.documentElement){
            start();
        }else{
            document.addEventListener("readystatechange", start, { once: true });
        }
    });
})();
