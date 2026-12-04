// MAIN-world helper for shortlink handling.
// When the content script enables blocking, we prevent the shortlink page from
// navigating away (redirect / popups / new-tab links) so the extension can call
// the API, wait the configured delay, then redirect to the resolved final URL.
(function(){
    "use strict";
    if(window.__mbShortlinkMain){return;}
    window.__mbShortlinkMain = true;

    var blocked = false;
    var origOpen = window.open;

    function active(){ return blocked; }

    // window.open -> no-op while blocked
    window.open = function(){
        if(active()){ return null; }
        return origOpen.apply(window, arguments);
    };

    // Location.assign / replace -> swallowed while blocked (common redirect path)
    try{
        var locProto = Object.getPrototypeOf(window.location);
        if(locProto && locProto.assign && !locProto.assign.__mbPatched){
            var oAssign = locProto.assign, oReplace = locProto.replace;
            locProto.assign = function(url){ if(active()){ return; } return oAssign.call(this, url); };
            locProto.replace = function(url){ if(active()){ return; } return oReplace.call(this, url); };
            locProto.assign.__mbPatched = true;
            locProto.replace.__mbPatched = true;
        }
    }catch(e){}

    // Block anchor clicks / form submissions / new-tab links while blocked
    document.addEventListener("click", function(e){
        if(!active()){ return; }
        var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
        if(a){
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
        }
    }, true);

    document.addEventListener("submit", function(e){
        if(active()){ e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    // Belt & suspenders: if the page tries to leave while blocked, cancel it.
    window.addEventListener("beforeunload", function(e){
        if(active()){
            e.preventDefault();
            e.returnValue = "";
            return "";
        }
    });

    // countdown timers on shortlink pages often end in location.href=... ; we
    // cannot patch the href setter, but we can keep the page busy by forcing the
    // top-level navigation check. If it slips through, content script will still
    // land on the final URL via its own redirect.

    window.addEventListener("message", function(ev){
        var d = ev.data || {};
        if(ev.source !== window){ return; }
        if(d.source === "tertuyulExt" && d.type === "shortlinkBlock"){
            blocked = !!d.on;
        }
        if(d.source === "tertuyulExt" && d.type === "shortlinkGo"){
            blocked = false;
            if(d.url){
                try{ window.location.href = d.url; }catch(e){}
            }
        }
    });
})();
