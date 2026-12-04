// MAIN-world EARLY shortlink guard — runs at document_start, before the page's
// own scripts, so it can stop instant redirects (location.href / meta refresh /
// window.open) on known shortlink hosts. This is a HARDCODED mirror of the
// default hosts — it must not depend on async config to be fast.
(function(){
    "use strict";

    var DEFAULT_HOSTS = [
        "srnky.com","exe.io","oii.io","exeygo.com","cuty.io","fc-lc.xyz",
        "ez4short.com","shrinkme.click","lnbzi.com","xut.io","ouo.io",
        "aii.sh","shortox.com","clksz.com","link.adlink.click","adurl.io",
        "linkforearn.com","ouo.press","mitly.us","tm-earn.com","droplink.co","horrorpay.online",
    ];

    var host = (location.hostname || "").toLowerCase();
    var match = DEFAULT_HOSTS.some(function(h){ return host === h || host.endsWith("." + h); });
    if(!match){ return; }

    // ----- keep the page from navigating away; the solver decides the target -----
    window.__mbShortlinkEarly = true;

    // 1) neutralise popups
    try{
        var _open = window.open;
        window.open = function(){ return null; };
    }catch(e){}

    // 2) neutralise the common programmatic navigations
    try{
        var proto = Object.getPrototypeOf(window.location);
        if(proto && proto.assign){
            var _assign = proto.assign, _replace = proto.replace;
            proto.assign = function(){ /* blocked */ };
            proto.replace = function(){ /* blocked */ };
        }
    }catch(e){}

    // 3) neutralise meta refresh
    function killMetaRefresh(root){
        if(!root || !root.querySelectorAll){ return; }
        try{
            var metas = root.querySelectorAll('meta[http-equiv]');
            for(var i=0;i<metas.length;i++){
                var eq = (metas[i].getAttribute("http-equiv") || "").toLowerCase();
                if(eq === "refresh"){ metas[i].parentNode && metas[i].parentNode.removeChild(metas[i]); }
            }
        }catch(e){}
    }

    // 4) block anchor / form navigations while guarding
    var blockClicks = true;
    document.addEventListener("click", function(e){
        if(!blockClicks){ return; }
        var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
        if(a){ e.preventDefault(); e.stopPropagation(); }
    }, true);
    document.addEventListener("submit", function(e){ if(blockClicks){ e.preventDefault(); e.stopPropagation(); } }, true);

    // release: restore navigation so the solver can redirect to the final URL
    window.addEventListener("message", function(ev){
        var d = ev.data || {};
        if(ev.source !== window){ return; }
        if(d.source === "tertuyulExt" && d.type === "shortlinkRelease"){
            blockClicks = false;
            try{ if(_open){ window.open = _open; } }catch(e){}
            try{
                var proto2 = Object.getPrototypeOf(window.location);
                if(proto2 && _assign){ proto2.assign = _assign; }
                if(proto2 && _replace){ proto2.replace = _replace; }
            }catch(e){}
        }
    });

    // 5) HARD stop: abort the page's own load so its redirect scripts don't run.
    //    Content scripts (isolated world) keep running and will render the
    //    overlay / call the API.
    try{ window.stop(); }catch(e){}

    // re-apply on early mutations (head scripts/meta injected after we stop)
    try{
        var mo = new MutationObserver(function(muts){
            killMetaRefresh(document);
        });
        mo.observe(document.documentElement, { childList: true, subtree: true });
    }catch(e){}

    // keep stopping on the first navigation attempts / readystate changes briefly
    var stops = 0;
    var t = setInterval(function(){
        try{ window.stop(); }catch(e){}
        killMetaRefresh(document);
        if(++stops > 20){ clearInterval(t); }
    }, 50);
    document.addEventListener("readystatechange", function(){ try{ window.stop(); }catch(e){} killMetaRefresh(document); });
})();

