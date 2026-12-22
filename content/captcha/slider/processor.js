// Slider captcha (bitcotasks "captcha4" style) processor.
// Reads the background + piece images from the page, asks the API (method=slider)
// for the target x, then performs a real trusted DRAG of the slider knob so the
// site's own validation runs. Nothing is injected; the site verifies itself.
CaptchaProcessors.register({
    captchaType: "slider",
    canBeProcessed: function(widget, config){
        if(!config.solveSlider){ return false; }
        if(!widget.bgB64 || !widget.pieceB64){ return false; }
        var box = document.getElementById(widget.containerId || "captcha-active");
        if(!box){ return false; }
        var imgs = box.querySelectorAll("img");
        return imgs.length >= 2;
    },
    attachButton: function(widget, config, button){
        var anchor = document.getElementById(widget.containerId || "captcha-active");
        if(anchor){
            button.css({ width: anchor.offsetWidth ? anchor.offsetWidth + "px" : "auto" });
            $(anchor).append(button);
        }else{
            $(document.body).append(button);
        }
    },
    getParams: function(widget, config){
        function raw(b64){ return String(b64 || "").replace(/^data:image\/[a-z]+;base64,/i, ""); }
        return {
            base64: raw(widget.bgB64),
            piece: raw(widget.pieceB64)
        };
    },

    _frameOffset: function(){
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
    // The widget uses OBFUSCATED, per-load random tag names (e.g. <qqfmjhmt>),
    // so we must locate parts structurally, not by tag name:
    //   imgs[0] = background, imgs[1] = slider piece
    //   [role="slider"] = knob, its parent = track, track.firstChild = fill
    _parts: function(widget){
        var box = document.getElementById(widget.containerId || "captcha-active");
        if(!box){ return null; }
        var imgs = box.querySelectorAll("img");
        if(imgs.length < 2){ return null; }
        var knob = box.querySelector('[role="slider"]');
        if(!knob){ return null; }
        var track = knob.parentElement;
        if(!track){ return null; }
        var fill = track.firstElementChild;
        return { box: box, bg: imgs[0], piece: imgs[1], track: track, knob: knob, fill: fill };
    },
    _parseTarget: function(answer){
        var m = String(answer).match(/x\s*=\s*(-?\d+(?:\.\d+)?)/i);
        if(m){ return parseFloat(m[1]); }
        var n = parseFloat(String(answer));
        return isFinite(n) ? n : null;
    },
    _drag: function(params){
        return new Promise(function(resolve){
            if(typeof requestTrustedDrag !== "function"){ resolve(null); return; }
            requestTrustedDrag(params).then(function(resp){ resolve(resp || null); }).catch(function(){ resolve(null); });
        });
    },

    onSolved: function(widget, answer){
        var self = this;
        var parts = self._parts(widget);
        if(!parts){ return; }

        function fail(msg){
            try{
                var b = getSolverButton("slider", widget.widgetId);
                if(b && b.length){ changeSolverButtonState(b, "error", "slider", msg || "SLIDER_FAILED"); }
            }catch(e){}
        }
        function verified(){
            // Only trust the site's own hidden token. Do NOT scan innerText: our
            // injected solver button text ("Slider solved!") lives inside the box
            // and would cause a false positive.
            try{
                var inp = parts.box.querySelector('input[type="hidden"]');
                if(inp && inp.value && String(inp.value).length > 4){ return true; }
            }catch(e){}
            return false;
        }
        function waitVerified(deadline, done){
            if(verified()){ done(true); return; }
            if(Date.now() > deadline){ done(false); return; }
            setTimeout(function(){ waitVerified(deadline, done); }, 250);
        }

        // The API answer (x,y,w,h) is the CENTER of the piece in the background's
        // natural coordinate space. The widget slides a piece STRIP; the piece
        // shape sits at a fixed offset inside that strip. So the strip's left
        // offset must be:  stripLeft = targetCenterX - pieceCenterInStrip.
        var centerX = self._parseTarget(answer);
        if(centerX === null){ fail("SLIDER_NO_ANSWER"); return; }

        var bgNat = parts.bg.naturalWidth || 320;
        var pieceNat = parts.piece.naturalWidth || 60;
        var bgRect = parts.bg.getBoundingClientRect();
        var k = bgRect.width / bgNat;
        if(!k || !isFinite(k)){ fail("SLIDER_NO_SCALE"); return; }
        var maxNat = Math.max(1, bgNat - pieceNat);

        function pieceCenterInStrip(){
            try{
                var im = parts.piece;
                var c = document.createElement("canvas");
                c.width = im.naturalWidth; c.height = im.naturalHeight;
                var cx = c.getContext("2d");
                cx.drawImage(im, 0, 0);
                var data = cx.getImageData(0, 0, c.width, c.height).data;
                var minX = 1e9, maxX = -1;
                for(var yy = 0; yy < c.height; yy++){
                    for(var xx = 0; xx < c.width; xx++){
                        if(data[(yy * c.width + xx) * 4 + 3] > 16){
                            if(xx < minX){ minX = xx; }
                            if(xx > maxX){ maxX = xx; }
                        }
                    }
                }
                if(maxX < 0){ return null; }
                return (minX + maxX) / 2;
            }catch(e){ return null; }
        }
        var pcx = pieceCenterInStrip();
        if(pcx === null){ pcx = pieceNat / 2; }

        var stripLeft = Math.max(0, Math.min(maxNat, centerX - pcx));
        var targetDisplayX = stripLeft * k;

        var trackRect = parts.track.getBoundingClientRect();
        var knobRect = parts.knob.getBoundingClientRect();
        var mk = trackRect.width - knobRect.width;
        if(mk <= 0){ fail("SLIDER_NO_RANGE"); return; }
        var off = self._frameOffset();
        var grabX = knobRect.left + knobRect.width * (0.5 + (Math.random() - 0.5) * 0.56);
        var grabY = knobRect.top + knobRect.height * (0.5 + (Math.random() - 0.5) * 0.44);
        var from = { x: off.x + grabX, y: off.y + grabY };

        var sampleExpr = "(function(){var p=document.querySelectorAll('#" + parts.box.id + " img')[1];var s=p?(p.style.transform||''):'';var m=/translateX\\(([-0-9.]+)px\\)/.exec(s);return m?parseFloat(m[1]):null;})()";

        if(typeof requestTrustedDragTo !== "function"){ fail("SLIDER_NO_DRAG"); return; }
        // Rough linear estimate for the initial jump (widget curve is near-linear).
        var roughU = (stripLeft / maxNat) || 0;
        var startDx = Math.max(0, Math.min(mk, roughU * mk));

        // Small systematic offsets: piece/hole center detection can be off by a
        // pixel or two per puzzle. Retry the same puzzle with tiny nudges.
        var offsetPlan = [0, -2, 2, -4, 4];
        function tryDrag(n){
            var adj = targetDisplayX + offsetPlan[n] * k;
            adj = Math.max(0, Math.min((bgNat - pieceNat) * k, adj));
            requestTrustedDragTo({
                from: from,
                maxDx: mk,
                startDx: startDx + offsetPlan[n] * k,
                targetValue: adj,
                tol: 0.55,
                sampleExpr: sampleExpr
            }).then(function(res){
                if(!res || !res.ok){ fail("SLIDER_DRAG_FAILED"); return; }
                // The site validates instantly on release; if it rejected, it
                // resets the piece to 0 and offers a retry on the SAME puzzle.
                waitVerified(Date.now() + 3000, function(ok){
                    if(ok){ return; }
                    if(n + 1 < offsetPlan.length){ setTimeout(function(){ tryDrag(n + 1); }, 400); }
                    else{ fail("SLIDER_VERIFY_FAILED"); }
                });
            }).catch(function(){ fail("SLIDER_DRAG_EXCEPTION"); });
        }
        tryDrag(0);
    },
    getForm: function(widget){
        return false;
    },
    getCallback: function(widget){
        return null;
    },
});

// Detect/refresh the captcha4 slider and register it for the generic solver.
(function(){
    function hashString(value){
        var hash = 0;
        for(var i = 0; i < value.length && i < 500; i++){ hash = ((hash << 5) - hash) + value.charCodeAt(i); hash |= 0; }
        return hash.toString(16);
    }
    function findBox(){
        return document.querySelector("#captcha-active") ||
               document.querySelector("jguhpmfy") ||
               document.querySelector("tvpmobnzopjw");
    }
    function scan(){
        var box = findBox();
        if(!box){ return; }
        var imgs = box.querySelectorAll("img");
        if(imgs.length < 2){ return; }
        var bg = imgs[0].src || "";
        var piece = imgs[1].src || "";
        if(bg.indexOf("data:image") !== 0 || piece.indexOf("data:image") !== 0){ return; }

        var imageKey = hashString(bg.slice(0, 300) + "|" + piece.slice(0, 300));
        var list = document.querySelector("head > captcha-widgets");
        if(!list){ list = document.createElement("captcha-widgets"); document.head.appendChild(list); }
        var el = list.querySelector('captcha-widget[data-captcha-type="slider"][data-widget-id="0"]');
        if(!el){
            el = document.createElement("captcha-widget");
            el.dataset.captchaType = "slider";
            el.dataset.widgetId = "0";
            el.dataset.attempts = "0";
            el.dataset.imageKey = imageKey;
            el.dataset.containerId = box.id || "captcha-active";
            if(!box.id){ box.id = "captcha-active"; }
            el.dataset.bgB64 = bg;
            el.dataset.pieceB64 = piece;
            list.appendChild(el);
            return;
        }
        if(el.dataset.imageKey === imageKey){
            if(el.dataset.bgB64 !== bg){ el.dataset.bgB64 = bg; }
            if(el.dataset.pieceB64 !== piece){ el.dataset.pieceB64 = piece; }
            return;
        }
        el.dataset.attempts = String(parseInt(el.dataset.attempts || "0", 10) + 1);
        el.dataset.imageKey = imageKey;
        el.dataset.bgB64 = bg;
        el.dataset.pieceB64 = piece;
        el.dataset.containerId = box.id || "captcha-active";
        el.dataset.reset = "true";
        el.removeAttribute("data-loaded");
    }
    setInterval(scan, 1200);
    scan();
})();