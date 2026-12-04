// AdsLab "alcaptcha" (6grid_strict) hunter.
// Runs in the MAIN world on every frame (see manifest, world: "MAIN").
//
// Two roles:
//  1) IFRAME role (adslab.me/alcaptcha): the real animated GIF and the
//     clickable grid cells live in this frame. We extract the GIF URL, the
//     natural GIF size and the clickable cell centers (as fractions), then
//     post them to the host page.
//  2) HOST role (the page embedding the widget): we receive that data and
//     register a "adslab" captcha widget so the generic solver picks it up.
(function(){
    "use strict";
    if(window.__mbAdslabHunterInstalled){ return; }
    window.__mbAdslabHunterInstalled = true;

    var HOSTS_MSG_SOURCE = "tertuyulPage";

    // ---- ad suppression while holding/clicking (popups steal trusted clicks) ----
    // AdsLab/faucet ads open new tabs on the hold & taps via window.open(),
    // programmatic <a target=_blank>.click() or target=_blank form submits. A
    // later patch is bypassed if the ad grabbed window.open before us, so we
    // install the guard ONCE at document_start and only toggle a flag. This
    // does not inject anything into the captcha; it only stops ad popups so the
    // genuine trusted clicks land and the tab is never navigated away.
    var adGuardInstalled = false;
    function installAdGuard(){
        if(adGuardInstalled){ return; }
        adGuardInstalled = true;
        try{
            var origOpen = window.open;
            window.open = function(){
                if(window.__mbAdslabBlock){ return null; }
                return origOpen.apply(window, arguments);
            };
        }catch(e){}
        try{
            var origAnchor = HTMLAnchorElement.prototype.click;
            HTMLAnchorElement.prototype.click = function(){
                if(window.__mbAdslabBlock){
                    try{ if(this.target === "_blank"){ return; } }catch(e){}
                }
                return origAnchor.apply(this, arguments);
            };
        }catch(e){}
        try{
            var origSubmit = HTMLFormElement.prototype.submit;
            HTMLFormElement.prototype.submit = function(){
                if(window.__mbAdslabBlock){
                    try{ if(this.target === "_blank"){ return; } }catch(e){}
                }
                return origSubmit.apply(this, arguments);
            };
        }catch(e){}
        try{
            document.addEventListener('click', function(e){
                if(!window.__mbAdslabBlock){ return; }
                var a = e.target && e.target.closest ? e.target.closest('a[target="_blank"]') : null;
                if(a){ e.preventDefault(); e.stopPropagation(); }
            }, true);
            document.addEventListener('submit', function(e){
                if(!window.__mbAdslabBlock){ return; }
                var f = e.target && e.target.closest ? e.target.closest('form[target="_blank"]') : null;
                if(f){ e.preventDefault(); e.stopPropagation(); }
            }, true);
        }catch(e){}
    }
    installAdGuard();

    // Broadcast the flag to every (same-origin) child frame of this document so
    // ad iframes that share our extension also stop opening tabs.
    function setAdSuppress(on){
        window.__mbAdslabBlock = !!on;
        try{
            var frames = document.querySelectorAll('iframe');
            for(var i = 0; i < frames.length; i++){
                try{ frames[i].contentWindow.postMessage({ source: "tertuyulExt", type: "adslabSuppress", on: !!on }, "*"); }catch(e){}
            }
        }catch(e){}
    }
    window.addEventListener("message", function(event){
        var d = event.data || {};
        if(d.source === "tertuyulExt" && d.type === "adslabSuppress"){
            setAdSuppress(!!d.on);
        }
    });

    // ---------------------------------------------------------------- IFRAME
    function bgUrl(el){
        try{
            var bg = getComputedStyle(el).backgroundImage || "";
            var m = bg.match(/url\((['"]?)(.*?)\1\)/);
            return m ? m[2] : "";
        }catch(e){ return ""; }
    }

    function collectFrameData(){
        try{
            if(!document.querySelector('input[name="user_security_check_hp"]')){ return null; }
            var gifEl = null;
            var cands = document.querySelectorAll('div[style*="background-image"]');
            for(var i = 0; i < cands.length; i++){
                var u = bgUrl(cands[i]);
                if(u && /^https?:/i.test(u)){ gifEl = cands[i]; break; }
            }
            if(!gifEl){ return null; }
            var captchaUrl = bgUrl(gifEl);
            if(!captchaUrl){ return null; }

            var W = window.innerWidth || 300;
            var H = window.innerHeight || 100;
            var cells = [];
            var divs = document.querySelectorAll('div.cursor-pointer');
            for(var j = 0; j < divs.length; j++){
                var d = divs[j];
                var cs = getComputedStyle(d);
                if(parseFloat(cs.opacity) < 0.5){ continue; }
                if(cs.pointerEvents === 'none'){ continue; }
                var r = d.getBoundingClientRect();
                if(r.width < 1 || r.height < 1){ continue; }
                cells.push({
                    fx: (r.left + r.width / 2) / W,
                    fy: (r.top + r.height / 2) / H
                });
            }
            if(!cells.length){ return null; }
            return { captchaUrl: captchaUrl, cells: cells, gifW: 0, gifH: 0, vw: W, vh: H };
        }catch(e){ return null; }
    }

    function withGifSize(data, cb){
        try{
            var img = new Image();
            img.onload = function(){
                data.gifW = img.naturalWidth || 0;
                data.gifH = img.naturalHeight || 0;
                cb(data);
            };
            img.onerror = function(){ cb(data); };
            img.src = data.captchaUrl;
        }catch(e){ cb(data); }
    }

    function frameLoop(){
        if(window.parent === window){ return; }
        var lastPosted = "";
        var sizeCache = {};
        setInterval(function(){
            var data = collectFrameData();
            if(!data){ return; }
            // Re-post periodically even for the same URL: the host may attach its
            // listener only after the DOM/widget is ready. Host dedupes by key.
            if(data.captchaUrl === lastPosted){
                try{
                    window.parent.postMessage({
                        source: HOSTS_MSG_SOURCE,
                        type: "adslabFrameData",
                        captchaUrl: data.captchaUrl,
                        cells: data.cells,
                        gifW: sizeCache[data.captchaUrl] ? sizeCache[data.captchaUrl].w : 0,
                        gifH: sizeCache[data.captchaUrl] ? sizeCache[data.captchaUrl].h : 0,
                        vw: data.vw,
                        vh: data.vh
                    }, "*");
                }catch(e){}
                return;
            }
            lastPosted = data.captchaUrl;
            withGifSize(data, function(payload){
                sizeCache[payload.captchaUrl] = { w: payload.gifW, h: payload.gifH };
                try{
                    window.parent.postMessage({
                        source: HOSTS_MSG_SOURCE,
                        type: "adslabFrameData",
                        captchaUrl: payload.captchaUrl,
                        cells: payload.cells,
                        gifW: payload.gifW,
                        gifH: payload.gifH,
                        vw: payload.vw,
                        vh: payload.vh
                    }, "*");
                }catch(e){}
            });
        }, 1000);
    }

    // ------------------------------------------------------------------ HOST
    function isHostPage(){
        try{ return !!document.querySelector('.adslab-captcha'); }catch(e){ return false; }
    }

    function hashString(value){
        if(!value){ return ""; }
        var hash = 0;
        for(var i = 0; i < value.length; i++){ hash = ((hash << 5) - hash) + value.charCodeAt(i); hash |= 0; }
        return hash.toString(16);
    }

    function findFrame(source){
        var frames = document.querySelectorAll('iframe');
        for(var i = 0; i < frames.length; i++){
            try{ if(frames[i].contentWindow === source){ return frames[i]; } }catch(e){}
        }
        return null;
    }

    function registerHost(frame, data){
        if(!window._mbRegisterCaptchaWidget){ return false; }
        if(!frame){ return false; }
        if(!frame.id){ frame.id = "mb-adslab-frame-" + Date.now() + "-" + Math.floor(Math.random() * 1000); }
        var host = frame.closest('.adslab-captcha') || frame.closest('.alcaptcha-container') || frame.parentElement;
        if(host && !host.id){ host.id = "mb-adslab-host-" + Date.now() + "-" + Math.floor(Math.random() * 1000); }

        var imageKey = hashString(data.captchaUrl);
        var widgetInfo = {
            captchaType: "adslab",
            widgetId: 0,
            captchaUrl: data.captchaUrl,
            cells: JSON.stringify(data.cells || []),
            gifW: data.gifW || 0,
            gifH: data.gifH || 0,
            frameId: frame.id,
            containerId: host ? host.id : frame.id,
            imageKey: imageKey,
            attempts: 0,
            exhausted: false
        };

        var existing = document.querySelector('head > captcha-widgets > captcha-widget[data-captcha-type="adslab"][data-widget-id="0"]');
        if(existing){
            if(existing.dataset.imageKey === imageKey){ return true; }
            for(var k in widgetInfo){
                if(widgetInfo[k] === null || widgetInfo[k] === undefined){ continue; }
                existing.dataset[k] = widgetInfo[k];
            }
            existing.dataset.reset = true;
            existing.removeAttribute("data-loaded");
            return true;
        }
        window._mbRegisterCaptchaWidget(widgetInfo);
        return true;
    }

    function hostLoop(){
        // The challenge iframe is loaded HIDDEN in the background from the start,
        // so the GIF already exists before the visitor holds the fingerprint.
        // We register the widget as soon as we have its data. The widget stays
        // invisible/unsolved until the generic solver decides to process it
        // (which respects the "AdsLab Image" toggle AND the AntiBot gate).
        // The actual trusted HOLD is done by the processor's preloadParams -
        // never from here - so disabling AdsLab truly stops all interaction.
        window.addEventListener("message", function(event){
            var d = event.data || {};
            if(d.source !== HOSTS_MSG_SOURCE || d.type !== "adslabFrameData"){ return; }
            var frame = findFrame(event.source);
            if(!frame){ return; }
            registerHost(frame, d);
        });
    }

    // Both roles run in every frame:
    //  - frameLoop posts the challenge data (GIF/cells) to its parent; guarded so
    //    it only fires inside a real alcaptcha iframe.
    //  - hostLoop registers a widget when it receives that data from a child
    //    frame. Running it in every frame also supports sites that embed the
    //    AdsLab widget inside a nested iframe (not only the top document).
    frameLoop();
    hostLoop();
})();
