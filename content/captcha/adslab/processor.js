// AdsLab alcaptcha (6grid_strict) processor.
//
// Correct order (the captcha iframe is loaded in the background but its cells
// are only clickable after the visitor HOLDS the fingerprint, which reveals the
// iframe via the .al-show class):
//   1) preloadParams: trusted-HOLD the fingerprint, wait until the iframe is
//      shown, THEN let the generic solver send the GIF to the API.
//   2) onSolved: dispatch the ordered trusted clicks, then VERIFY that the
//      site actually accepted them (hidden alcaptcha-response / success UI).
// Ads are suppressed (window.open + target=_blank) for the whole solve so a
// popup/interstitial can't steal the trusted clicks.
CaptchaProcessors.register({
    captchaType: "adslab",
    canBeProcessed: function(widget, config){
        if(!config.solveAdslab){ return false; }
        if(!widget.captchaUrl){ return false; }
        var frame = widget.frameId ? document.getElementById(widget.frameId) : null;
        if(!frame){ return false; }
        return true;
    },
    attachButton: function(widget, config, button){
        var anchor = widget.containerId ? document.getElementById(widget.containerId) : null;
        if(anchor){
            button.css({ width: anchor.offsetWidth ? anchor.offsetWidth + "px" : "auto" });
            $(anchor).append(button);
        }else{
            $(document.body).append(button);
        }
    },
    getParams: function(widget, config){
        return {
            imageUrl: widget.captchaUrl
        };
    },

    // ---- helpers ----------------------------------------------------------
    _frame: function(widget){
        return widget.frameId ? document.getElementById(widget.frameId) : null;
    },
    _shown: function(frame){
        return !!(frame && frame.classList && frame.classList.contains("al-show"));
    },
    _frameOffset: function(){
        // absolute offset of the top window, to convert client rects -> tab coords
        var ox = 0, oy = 0;
        try{
            var win = window;
            while(win && win !== win.top){
                var fe = win.frameElement;
                if(!fe){ break; }
                var fr = fe.getBoundingClientRect();
                ox += fr.left; oy += fr.top;
                win = win.parent;
            }
        }catch(e){}
        return { x: ox, y: oy };
    },
    _suppressAds: function(on, widget){
        try{ window.postMessage({ source: "tertuyulExt", type: "adslabSuppress", on: !!on }, "*"); }catch(e){}
        try{
            var frame = widget ? this._frame(widget) : null;
            if(frame && frame.contentWindow){
                frame.contentWindow.postMessage({ source: "tertuyulExt", type: "adslabSuppress", on: !!on }, "*");
            }
        }catch(e){}
    },
_hotspot: function(widget){
        var anchor = widget.containerId ? document.getElementById(widget.containerId) : null;
        if(!anchor){ return null; }
        var ui = anchor.querySelector(".alcaptcha-start-ui");
        if(!ui){ return null; }
        return ui.querySelector('[class^="alfp-"]') || ui;
    },
    // An ad BANNER overlaying the widget makes the trusted hold/click hit the
    // banner instead of the captcha. We temporarily disable pointer events on
    // whatever sits on top at that point (restored afterwards). This only
    // affects hit-testing of the ad layer; nothing is injected into the captcha.
    _neutralizeOverlay: function(clientX, clientY, protect){
        var restored = [];
        try{
            for(var i = 0; i < 6; i++){
                var el = document.elementFromPoint(clientX, clientY);
                if(!el || el === document.documentElement || el === document.body){ break; }
                var done = false;
                for(var p = 0; p < protect.length; p++){
                    var pr = protect[p];
                    if(!pr){ continue; }
                    if(pr === el || (pr.contains && pr.contains(el)) || (el.contains && el.contains(pr))){ done = true; break; }
                }
                if(done){ break; }
                restored.push({ el: el, prev: el.style.pointerEvents });
                el.style.pointerEvents = "none";
            }
        }catch(e){}
        return function(){
            for(var j = 0; j < restored.length; j++){
                try{ restored[j].el.style.pointerEvents = restored[j].prev; }catch(e){}
            }
        };
    },

// Runs BEFORE the API submit: perform the trusted hold and wait for the
    // challenge iframe to be revealed. Resolves TRUE only when the challenge is
    // actually open; FALSE otherwise. The caller MUST abort the API submit when
    // this returns false - otherwise we'd pay for a solve and then try to click
    // cells in an iframe that never opened ("mau ngeclick apa?").
    preloadParams: function(widget, config){
        var self = this;
        return new Promise(function(resolve){
            var frame = self._frame(widget);
            if(!frame){ resolve(false); return; }
            self._suppressAds(true, widget);
            if(self._shown(frame)){ resolve(true); return; }   // already revealed

            var fp = self._hotspot(widget);
            if(!fp){ self._suppressAds(false, widget); resolve(false); return; }
            var off = self._frameOffset();
            var r = fp.getBoundingClientRect();
            if(!r.width || !r.height){
                // fingerprint not laid out/visible -> cannot hold, don't waste a solve
                self._suppressAds(false, widget);
                resolve(false);
                return;
            }
            var point = { x: off.x + r.left + r.width / 2, y: off.y + r.top + r.height / 2 };

            function waitShown(deadline, done){
                if(self._shown(frame) || Date.now() > deadline){ done(self._shown(frame)); return; }
                setTimeout(function(){ waitShown(deadline, done); }, 150);
            }

            // drop any ad banner sitting on top of the fingerprint for the hold
            var restore = self._neutralizeOverlay(point.x - off.x, point.y - off.y, [fp]);

            var attempts = 0;
            var MAX_ATTEMPTS = 3;
            function failPreload(){
                restore();
                self._suppressAds(false, widget);
                resolve(false);
            }
            function attemptHold(){
                attempts++;
                // Trusted HOLD ~1.3s (widget needs >=1000ms) to trigger the reveal.
                requestTrustedHold(point, 1400).then(function(){
                    waitShown(Date.now() + 5000, function(ok){
                        if(ok){
                            setTimeout(function(){ restore(); }, 1500);
                            // let the freshly-revealed iframe settle/report its GIF
                            setTimeout(function(){ resolve(true); }, 700);
                            return;
                        }
                        if(attempts < MAX_ATTEMPTS){
                            // the ad banner may have re-appeared / stolen focus;
                            // re-neutralise the overlay and hold again
                            restore();
                            var r2 = fp.getBoundingClientRect();
                            if(r2.width && r2.height){
                                point = { x: off.x + r2.left + r2.width / 2, y: off.y + r2.top + r2.height / 2 };
                            }
                            restore = self._neutralizeOverlay(point.x - off.x, point.y - off.y, [fp]);
                            setTimeout(attemptHold, 400);
                            return;
                        }
                        failPreload();
                    });
                }).catch(function(){ failPreload(); });
            }
            attemptHold();
        });
    },

onSolved: function(widget, answer){
        var self = this;
        var frame = self._frame(widget);
        if(!frame){ return; }

        // During the API round-trip the challenge may have refreshed (new GIF).
        // Tapping the old answer would click the wrong cells; abandon quietly and
        // let the reset (imageKey change) trigger a fresh solve instead.
        try{
            var live = (typeof getWidgetInfo === "function") ? getWidgetInfo("adslab", widget.widgetId) : null;
            if(live && live.imageKey && widget.imageKey && live.imageKey !== widget.imageKey){
                self._suppressAds(false, widget);
                return;
            }
        }catch(e){}

        function fail(msg){
            try{ self._suppressAds(false, widget); }catch(e){}
            try{
                var button = getSolverButton("adslab", widget.widgetId);
                if(button && button.length){
                    changeSolverButtonState(button, "error", "adslab", msg || "TRUSTED_TAP_FAILED");
                }
            }catch(e){}
        }

        function parsePoints(){
            var pts = [];
            String(answer).split(";").forEach(function(seg){
                seg = seg.trim();
                if(!seg){ return; }
                var m = seg.match(/x\s*=\s*(-?\d+)\s*,\s*y\s*=\s*(-?\d+)/i);
                if(m){ pts.push({ x: Number(m[1]), y: Number(m[2]) }); }
            });
            if(!pts.length){
                var idxList = [];
                var re = /idx\s*=\s*(\d+)/gi, im;
                while((im = re.exec(String(answer)))){ idxList.push(parseInt(im[1], 10)); }
                if(idxList.length){
                    var cells = [];
                    try{ cells = JSON.parse(widget.cells || "[]"); }catch(e){ cells = []; }
                    idxList.forEach(function(i){
                        var c = cells[i];
                        if(c){ pts.push({ fx: c.fx, fy: c.fy }); }
                    });
                }
            }
            return pts;
        }

        function successSeen(){
            try{
                var host = widget.containerId ? document.getElementById(widget.containerId) : null;
                if(host && host.querySelector('input[name="alcaptcha-response"]')){ return true; }
                // token may also be injected on the form/container
                if(document.querySelector('input[name="alcaptcha-response"]')){ return true; }
                var succ = host ? host.querySelector('.alcaptcha-success') : document.querySelector('.alcaptcha-success');
                if(succ && getComputedStyle(succ).opacity !== "0"){ return true; }
            }catch(e){}
            return false;
        }

        function waitSuccess(deadline, done){
            if(successSeen() || Date.now() > deadline){ done(successSeen()); return; }
            setTimeout(function(){ waitSuccess(deadline, done); }, 250);
        }

        function doTaps(){
            if(!self._shown(frame)){ fail("ADSLAB_NOT_SHOWN"); return; }
            var pts = parsePoints();
            if(!pts.length){ fail("ADSLAB_NO_ANSWER"); return; }

            var gifW = parseInt(widget.gifW, 10) || 300;
            var gifH = parseInt(widget.gifH, 10) || 100;
            var off = self._frameOffset();
            var rect = frame.getBoundingClientRect();
            if(!rect.width || !rect.height){ fail("ADSLAB_NO_RECT"); return; }

var viewportPoints = pts.map(function(p){
                var fx = (p.fx !== undefined) ? p.fx : (p.x / gifW);
                var fy = (p.fy !== undefined) ? p.fy : (p.y / gifH);
                return {
                    x: off.x + rect.left + fx * rect.width,
                    y: off.y + rect.top + fy * rect.height
                };
            });

            // An ad banner over the captcha would swallow the trusted clicks
            // (that's the "only 2 icons clicked" symptom). Neutralise whatever
            // overlays each tap point, keep it off during the taps, then restore.
            var restores = [];
            for(var i = 0; i < viewportPoints.length; i++){
                restores.push(self._neutralizeOverlay(viewportPoints[i].x - off.x, viewportPoints[i].y - off.y, [frame]));
            }
            function restoreAll(){
                for(var j = 0; j < restores.length; j++){
                    try{ restores[j](); }catch(e){}
                }
            }

            try{
requestTrustedTap(viewportPoints, function(resp, error){
                    // keep overlays neutralised through the verify window, then restore
                    setTimeout(restoreAll, 3000);
                    if(error || !resp || !resp.ok){ fail(error || "TRUSTED_TAP_FAILED"); return; }
                    // the site auto-verifies once the expected number of cells is
                    // tapped; confirm it actually produced a token before we let
                    // the framework mark this "solved".
                    waitSuccess(Date.now() + 8000, function(ok){
                        try{ self._suppressAds(false, widget); }catch(e){}
                        if(!ok){ fail("ADSLAB_VERIFY_FAILED"); }
                    });
                });
            }catch(e){
                restoreAll();
                fail("TRUSTED_TAP_EXCEPTION");
            }
        }

        if(self._shown(frame)){
            doTaps();
            return;
        }
        // Safety net: if somehow not revealed yet, hold now then tap.
        var fp = self._hotspot(widget);
        if(!fp){ fail("ADSLAB_NO_HOTSPOT"); return; }
        var off = self._frameOffset();
        var r = fp.getBoundingClientRect();
        var point = { x: off.x + r.left + r.width / 2, y: off.y + r.top + r.height / 2 };
        try{
            requestTrustedHold(point, 1300).then(function(){
                var waited = 0;
                var timer = setInterval(function(){
                    waited += 150;
                    if(self._shown(frame) || waited >= 6000){
                        clearInterval(timer);
                        setTimeout(doTaps, 500);
                    }
                }, 150);
            });
        }catch(e){ fail("TRUSTED_HOLD_EXCEPTION"); }
    },
getForm: function(widget){
        return false;
    },
    getCallback: function(widget){
        return null;
    },
});

