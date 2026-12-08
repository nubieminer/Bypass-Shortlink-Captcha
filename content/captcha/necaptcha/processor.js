CaptchaProcessors.register({
    captchaType: "necaptchav2",
    canBeProcessed: function(widget, config){
        if(!config.solveNeCaptchav2){return false;}
        if(!widget.scene || !widget.ref){return false;}
        if(widget.variant === "agate"){
            var board = widget.boardId ? document.getElementById(widget.boardId) : document.querySelector('[class$="-board"]');
            if(!board){return false;}
            if(!board.querySelector("img")){return false;}
            return true;
        }
        if(widget.answerId && !document.getElementById(widget.answerId)){return false;}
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
            main: widget.scene,
            task: widget.ref,
            textinstructions: widget.instruction || ""
        };
    },
    onSolved: function(widget, answer){
        // parse "x=..,y=..;x=..,y=.." plus optional w/h boxes (agate returns boxes)
        var raw = [];
        String(answer).split(";").forEach(function(seg){
            seg = seg.trim();
            if(!seg){return;}
            var m = seg.match(/x\s*=\s*(-?\d+)\s*,\s*y\s*=\s*(-?\d+)(?:\s*,\s*w\s*=\s*(\d+)\s*,\s*h\s*=\s*(\d+))?/i);
            if(m){
                raw.push({
                    x: Number(m[1]), y: Number(m[2]),
                    w: m[3] ? Number(m[3]) : 0,
                    h: m[4] ? Number(m[4]) : 0
                });
                return;
            }
            var parts = seg.split(/[:,]/);
            if(parts.length >= 2){
                raw.push({ x: Number(parts[0]) || 0, y: Number(parts[1]) || 0, w: 0, h: 0 });
            }
        });
        if(!raw.length){return;}

        function scrollIntoViewIfNeeded(el){
            if(!el || typeof el.scrollIntoView !== "function"){return;}
            var r = el.getBoundingClientRect();
            if(r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth){
                try{ el.scrollIntoView({ block: "center", inline: "center" }); }catch(e){}
            }
        }

        // Decide the element + the logical coordinate space the API used.
        // NOTE: the solver returns x,y as the CENTER of the icon (w,h is just the
        // box size), so we tap x,y directly for every variant — never add w/2,h/2.
        var el = null, logicalW = 0, logicalH = 0, useCenter = false;
        if(widget.variant === "agate"){
            var board = widget.boardId ? document.getElementById(widget.boardId) : document.querySelector('[class$="-board"]');
            el = board ? board.querySelector("img") : null;
            if(!el){ return; }
            logicalW = el.naturalWidth || 0;
            logicalH = el.naturalHeight || 0;
            useCenter = false;   // x,y already the icon center
        }else{
            var ansEl = document.getElementById(widget.answerId);
            if(!ansEl){ return; }
            el = widget.stageId ? document.getElementById(widget.stageId) : null;
            if(!el){ return; }
            logicalW = 450; logicalH = 280;   // site's scene mapper size
            useCenter = false;                 // scene coords are tap points
        }
        if(!logicalW || !logicalH){ return; }

        scrollIntoViewIfNeeded(el);
        var rect = el.getBoundingClientRect();
        if(!rect.width || !rect.height){ return; }

        // Convert logical coords -> viewport (CSS px) coordinates for CDP input.
        var viewportPoints = raw.map(function(p){
            var lx = p.x, ly = p.y;
            if(useCenter){ lx = p.x + p.w / 2; ly = p.y + p.h / 2; }
            return {
                x: rect.left + (lx / logicalW) * rect.width,
                y: rect.top + (ly / logicalH) * rect.height
            };
        });

        // Normalized points (0..1 within the anchor element) + an anchor selector,
        // so the background can re-read the element rect right before EACH tap.
        // This keeps taps aligned even if the page scrolls or shifts mid-solve.
        var relPoints = raw.map(function(p){
            var lx = p.x, ly = p.y;
            if(useCenter){ lx = p.x + p.w / 2; ly = p.y + p.h / 2; }
            return { x: lx / logicalW, y: ly / logicalH };
        });
        var anchorSelector = null;
        if(el && el.id){ anchorSelector = "#" + el.id; }

        function reportError(msg){
            Config.getAll().then(function(config){
                if(config.refreshPage){
                    if(config.deleteCoockie){
                        try{ clearHOnlySessionCookie(); }catch(e){}
                    }
                    setTimeout(function(){ location.reload(); }, 5000);
                }
            }).catch(function(){});
            try{
                var button = getSolverButton(widget.captchaType, widget.widgetId);
                if(button && button.length){
                    changeSolverButtonState(button, "error", "necaptchav2", msg || "TRUSTED_TAP_FAILED");
                }
            }catch(e){}
        }

        function maybeVerify(){
            // Give the site time to auto-verify after the last tap; only press
            // Verify ourselves if the captcha is STILL present and needs it.
            setTimeout(function(){
                if(widget.variant === "agate"){
                    var card = document.querySelector('[class$="-card"]');
                    if(!card){ return; }
                    var go = document.querySelector('[class$="-go"]');
                    if(go && !go.disabled){ go.click(); }
                }else{
                    var stillThere = widget.answerId ? document.getElementById(widget.answerId) : null;
                    if(!stillThere){ return; }
                    if(widget.verifyId){
                        var vf = document.getElementById(widget.verifyId);
                        if(vf && !vf.disabled){ vf.click(); }
                    }
                }
            }, 2500);
        }

        // Generic trusted input via the extension's service worker (chrome.debugger).
        // This produces isTrusted:true events on ANY site — required by captchas
        // (like Arena Gate) that reject synthetic events. No DOM value injection.
        // While the multi-tap solve runs, suppress ad popups so a new tab can't
        // interrupt the remaining icon clicks ("only 1 clicked" bug).
        function setAdSuppress(on){
            try{ window.postMessage({ source: "tertuyulExt", type: "suppressAds", on: !!on }, "*"); }catch(e){}
        }
        setAdSuppress(true);
        var adSuppressTimer = setTimeout(function(){ setAdSuppress(false); }, 12000);
        try{
            requestTrustedTap(viewportPoints, function(resp, error){
                clearTimeout(adSuppressTimer);
                // release ad-block a moment after taps+auto-verify settle
                setTimeout(function(){ setAdSuppress(false); }, 3000);
                if(error || !resp || !resp.ok){
                    reportError(error || "TRUSTED_TAP_FAILED");
                    return;
                }
                maybeVerify();
            }, true, { relPoints: relPoints, anchorSelector: anchorSelector });
        }catch(e){
            clearTimeout(adSuppressTimer);
            setAdSuppress(false);
            reportError("TRUSTED_TAP_EXCEPTION");
        }
    },
    getForm: function(widget){
        return false;
    },
    getCallback: function(widget){
        return null;
    },
});
