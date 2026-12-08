(function(){
    "use strict";

    // NOTE: this hunter runs in the PAGE (MAIN) world (injected by script.js as
    // a <script src>), so extension APIs are NOT available here. We hook
    // fetch/XHR to read the captcha JSON and hook attachShadow to capture the
    // CLOSED shadow roots that host the scene/ref canvases, so we can dispatch
    // REAL taps (which produce the site's on-canvas markers and taps[] state).

    if(window.__mbNeCaptchav2HunterInstalled){return;}
    window.__mbNeCaptchav2HunterInstalled = true;

    // stable reference to the untouched fetch (used to download pic/badge images)
    var origFetchForB64 = window.fetch ? window.fetch.bind(window) : null;

    // Whether mcaptcha solving is enabled (set by the content script from the
    // extension config). When disabled we do nothing: no gate click, no taps.
    var mbEnabled = false;
    window.addEventListener("message", function(event){
        var d = event.data || {};
        if(d.source === "tertuyulExt" && d.type === "necaptchav2Enabled"){
            mbEnabled = !!d.enabled;
        }
        if(d.source === "tertuyulExt" && d.type === "suppressAds"){
            setAdSuppress(!!d.on);
        }
    });

    // ---- temporarily block ad popups while a multi-tap solve is running ----
    // Ads on faucet sites often open a new tab on click; if that happens between
    // icon taps the remaining taps are lost ("only 1 clicked"). While solving we
    // neutralize window.open and target=_blank anchor clicks, then restore.
    var adOrigOpen = null;
    function setAdSuppress(on){
        try{
            if(on){
                if(window.open && !window.open.__mbSuppressed){
                    adOrigOpen = window.open;
                    var blocked = function(){ return null; };
                    blocked.__mbSuppressed = true;
                    window.open = blocked;
                }
                if(!document.__mbBlankBlocker){
                    document.__mbBlankBlocker = function(e){
                        var a = e.target && e.target.closest ? e.target.closest('a[target="_blank"]') : null;
                        if(a){ e.preventDefault(); e.stopPropagation(); }
                    };
                    document.addEventListener('click', document.__mbBlankBlocker, true);
                }
                // While taps are being dispatched, a manual scroll (wheel/touch)
                // shifts the canvas and makes remaining taps miss. Block scroll
                // inputs only — NOT clicks/pointer, because our CDP-dispatched
                // taps are trusted and must still reach the page.
                if(!document.__mbScrollBlocker){
                    document.__mbScrollBlocker = function(e){ e.preventDefault(); };
                    window.addEventListener('wheel', document.__mbScrollBlocker, { capture: true, passive: false });
                    window.addEventListener('touchmove', document.__mbScrollBlocker, { capture: true, passive: false });
                }
            }else{
                if(adOrigOpen){ window.open = adOrigOpen; adOrigOpen = null; }
                if(document.__mbBlankBlocker){
                    document.removeEventListener('click', document.__mbBlankBlocker, true);
                    document.__mbBlankBlocker = null;
                }
                if(document.__mbScrollBlocker){
                    window.removeEventListener('wheel', document.__mbScrollBlocker, { capture: true });
                    window.removeEventListener('touchmove', document.__mbScrollBlocker, { capture: true });
                    document.__mbScrollBlocker = null;
                }
            }
        }catch(e){}
    }

    // ---- capture closed shadow roots --------------------------------------
    // The site builds the scene/ref canvases inside closed shadow roots. patch
    // attachShadow BEFORE the site creates them so we keep a reference.
    if(Element.prototype.attachShadow && !Element.prototype.attachShadow.__mbNeCaptchav2Patched){
        var origAttachShadow = Element.prototype.attachShadow;
        var shadowMap = new WeakMap();       // host -> shadowRoot
        var hostList = [];                   // for lookup without a host ref
        Element.prototype.attachShadow = function(init){
            var root = origAttachShadow.apply(this, arguments);
            try{
                shadowMap.set(this, root);
                hostList.push(this);
                if(hostList.length > 200){ hostList.splice(0, 100); }
            }catch(e){}
            return root;
        };
        Element.prototype.attachShadow.__mbNeCaptchav2Patched = true;
        window.__mbNeCaptchav2GetShadowRoot = function(host){ return host ? (shadowMap.get(host) || null) : null; };
        window.__mbNeCaptchav2ShadowHosts = hostList;
    }

    // ---- captcha JSON capture ---------------------------------------------
    var latest = null;

    function publish(data){
        try{
            if(!data || typeof data !== "object"){return;}
            if(!data.scene || !data.ref){return;}
            latest = { scene: data.scene, ref: data.ref, q: data.q || null, s: data.s || null, at: Date.now() };
            window.__mbNeCaptchav2Latest = latest;
        }catch(e){}
    }
    function parseMaybe(text){
        try{
            var obj = JSON.parse(text);
            if(obj && obj.scene && obj.ref){publish(obj);}
            if(obj && obj.s === "puzzle" && obj.pic && obj.badge){ publishAgate(obj); }
        }catch(e){}
    }

    // ---- Arena Gate (gamerlee.com) capture -------------------------------
    // Puzzle is delivered as JSON from POST /ag/open: {s:'puzzle', gid, need,
    // title, key, sub, pic, badge, mode}. pic/badge are URLs; we fetch them to
    // base64 so the solver can read the actual images.
    var agLatest = null;
    var agSolvedGid = {};   // gid -> timestamp of last dispatched tap (avoid re-solve loops)
    function blobToB64(url, cb){
        try{
            origFetchForB64(url, {credentials: "same-origin"}).then(function(r){ return r.blob(); }).then(function(b){
                var fr = new FileReader();
                fr.onload = function(){ cb(String(fr.result || "").split(",")[1] || ""); };
                fr.onerror = function(){ cb(""); };
                fr.readAsDataURL(b);
            }).catch(function(){ cb(""); });
        }catch(e){ cb(""); }
    }
    function publishAgate(j){
        if(!j || j.s !== "puzzle" || !j.pic || !j.badge){return;}
        var entry = {
            variant: "agate",
            gid: j.gid,
            need: j.need | 0,
            ord: !!j.ord,
            title: j.title || "",
            key: j.key || "",
            sub: j.sub || "",
            mode: j.mode || "tap",
            picUrl: j.pic,
            badgeUrl: j.badge,
            pic: null,
            badge: null,
            at: Date.now()
        };
        agLatest = entry;
        window.__mbNeCaptchav2AgateLatest = entry;
        blobToB64(j.pic, function(b64){ entry.pic = b64; });
        blobToB64(j.badge, function(b64){ entry.badge = b64; });
    }

    if(window.fetch && !window.fetch.__mbNeCaptchav2Patched){
        var origFetch = window.fetch;
        var patchedFetch = function(){
            return origFetch.apply(this, arguments).then(function(resp){
                try{
                    var clone = resp.clone();
                    clone.text().then(function(txt){ parseMaybe(txt); }).catch(function(){});
                }catch(e){}
                return resp;
            });
        };
        patchedFetch.__mbNeCaptchav2Patched = true;
        window.fetch = patchedFetch;
    }
    if(window.XMLHttpRequest && !window.XMLHttpRequest.prototype.__mbNeCaptchav2Patched){
        var origSend = window.XMLHttpRequest.prototype.send;
        window.XMLHttpRequest.prototype.send = function(){
            var xhr = this;
            try{
                xhr.addEventListener("load", function(){
                    try{
                        if(xhr.responseType === "" || xhr.responseType === "text"){ parseMaybe(xhr.responseText); }
                        else if(xhr.responseType === "json" && xhr.response){ publish(xhr.response); }
                    }catch(e){}
                });
            }catch(e){}
            return origSend.apply(this, arguments);
        };
        window.XMLHttpRequest.prototype.__mbNeCaptchav2Patched = true;
    }

    // ---- helpers -----------------------------------------------------------
    function buildInstruction(q){
        if(!Array.isArray(q)){return "";}
        var out = "";
        for(var i = 0; i < q.length; i++){
            var part = q[i];
            if(part && part.length >= 1){ out += String(part[0] == null ? "" : part[0]); }
        }
        return out.trim();
    }
    function hashString(value){
        if(!value){return "";}
        var hash = 0;
        for(var i = 0; i < value.length; i++){ hash = ((hash << 5) - hash) + value.charCodeAt(i); hash |= 0; }
        return hash.toString(16);
    }
    function stripDataUri(uri){
        if(!uri){return "";}
        var s = String(uri);
        var comma = s.indexOf(",");
        if(s.indexOf("data:") === 0 && comma >= 0){ return s.slice(comma + 1); }
        return s;
    }
    function findAnswerInput(){ return document.querySelector('input[name="captcha_answer"]'); }
    function suffixOf(ansEl){ return ansEl && ansEl.id && ansEl.id.length > 3 ? ansEl.id.slice(3) : ""; }
    function isVisible(el){ if(!el){return false;} return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length); }
    function clickEl(el){
        if(!el){return;}
        try{ el.click(); }
        catch(e){
            ["pointerdown","mousedown","pointerup","mouseup","click"].forEach(function(t){
                try{ el.dispatchEvent(new MouseEvent(t,{bubbles:true,cancelable:true,view:window})); }catch(err){}
            });
        }
    }

    function findCanvasIn(host){
        try{
            var root = window.__mbNeCaptchav2GetShadowRoot ? window.__mbNeCaptchav2GetShadowRoot(host) : (host && host.shadowRoot);
            if(!root){return null;}
            return root.querySelector("canvas");
        }catch(e){ return null; }
    }

    // Dispatch REAL taps on the scene canvas at scene-space (W x H) coordinates.
    function performTaps(hostId, points, W, H){
        var host = hostId ? document.getElementById(hostId) : null;
        if(!host){return false;}
        var canvas = findCanvasIn(host);
        if(!canvas){
            // canvas may be a sibling/nested; scan captured hosts for one whose rect matches stage
            var rectH = host.getBoundingClientRect();
            var hosts = window.__mbNeCaptchav2ShadowHosts || [];
            for(var i = hosts.length - 1; i >= 0; i--){
                var c = findCanvasIn(hosts[i]);
                if(!c){continue;}
                var r = c.getBoundingClientRect();
                if(Math.abs(r.width - rectH.width) < 4 && Math.abs(r.height - rectH.height) < 4){
                    canvas = c; break;
                }
            }
        }
        if(!canvas){return false;}
        var rect = canvas.getBoundingClientRect();
        if(!rect.width || !rect.height){return false;}
        W = W || 450; H = H || 280;

        var i = 0;
        (function next(){
            if(i >= points.length){return;}
            var p = points[i++];
            var cx = rect.left + (p.x / W) * rect.width;
            var cy = rect.top + (p.y / H) * rect.height;
            var opts = {
                bubbles: true, cancelable: true, composed: true, view: window,
                clientX: cx, clientY: cy,
                screenX: cx + (window.screenX || 0), screenY: cy + (window.screenY || 0),
                button: 0, buttons: 1, detail: 1
            };
            try{
                canvas.dispatchEvent(new PointerEvent("pointerover", opts));
                canvas.dispatchEvent(new MouseEvent("mouseover", opts));
                canvas.dispatchEvent(new PointerEvent("pointerdown", opts));
                canvas.dispatchEvent(new MouseEvent("mousedown", opts));
                canvas.dispatchEvent(new PointerEvent("pointerup", Object.assign({}, opts, {buttons:0})));
                canvas.dispatchEvent(new MouseEvent("mouseup", Object.assign({}, opts, {buttons:0})));
                canvas.dispatchEvent(new MouseEvent("click", opts));
            }catch(e){
                try{ canvas.dispatchEvent(new MouseEvent("click", opts)); }catch(err){}
            }
            setTimeout(next, 180);
        })();
        return true;
    }

    // Dispatch REAL taps on the Arena Gate <img class="ag-board"> image.
    // points are PIXEL coordinates in the pic's natural size; convert to the
    // on-screen board rect and fire genuine clicks so the site's own tap handler
    // fills its `sel` state and draws the .ag-mark rings.
    function performAgateTaps(points, naturalW, naturalH){
        var board = document.querySelector('[class$="-board"]');
        if(!board){return false;}
        var img = board.querySelector("img");
        if(!img){return false;}
        var rect = board.getBoundingClientRect();
        if(!rect.width || !rect.height){return false;}
        naturalW = naturalW || img.naturalWidth || 0;
        naturalH = naturalH || img.naturalHeight || 0;
        if(!naturalW || !naturalH){return false;}

        var i = 0;
        (function next(){
            if(i >= points.length){return;}
            var p = points[i++];
            var nx = p.x / naturalW;   // normalized 0..1 (site uses fractions of board)
            var ny = p.y / naturalH;
            var cx = Math.round(rect.left + nx * rect.width);
            var cy = Math.round(rect.top + ny * rect.height);
            var target = img;
            var opts = {
                bubbles: true, cancelable: true, composed: true, view: window,
                clientX: cx, clientY: cy,
                screenX: cx + (window.screenX || 0), screenY: cy + (window.screenY || 0),
                button: 0, buttons: 1, detail: 1
            };
            try{
                target.dispatchEvent(new PointerEvent("pointerover", opts));
                target.dispatchEvent(new MouseEvent("mouseover", opts));
                target.dispatchEvent(new PointerEvent("pointerdown", opts));
                target.dispatchEvent(new MouseEvent("mousedown", opts));
                target.dispatchEvent(new PointerEvent("pointerup", Object.assign({}, opts, {buttons:0})));
                target.dispatchEvent(new MouseEvent("mouseup", Object.assign({}, opts, {buttons:0})));
                target.dispatchEvent(new MouseEvent("click", opts));
            }catch(e){
                try{ target.dispatchEvent(new MouseEvent("click", opts)); }catch(err){}
            }
            setTimeout(next, 260);
        })();
        return true;
    }

    // Listen for tap requests coming from the isolated-world processor.
    window.addEventListener("message", function(event){
        var data = event.data || {};
        if(data.source !== "tertuyulExt"){return;}
        if(data.type === "necaptchav2Tap"){
            var payload = data.payload || {};
            try{
                if(!mbEnabled){
                    window.postMessage({ source: "tertuyulPage", type: "necaptchav2TapResult", ok: false, __id: data.__id, disabled: true }, "*");
                    return;
                }
                var ok = performTaps(payload.stageId, payload.points || [], payload.W || 450, payload.H || 280);
                window.postMessage({ source: "tertuyulPage", type: "necaptchav2TapResult", ok: !!ok, __id: data.__id }, "*");
            }catch(e){}
            return;
        }
        if(data.type === "agateTap"){
            var payload2 = data.payload || {};
            var gid = payload2.gid || "";
            try{
                if(!mbEnabled){
                    window.postMessage({ source: "tertuyulPage", type: "agateTapResult", ok: false, __id: data.__id, disabled: true }, "*");
                    return;
                }
                // one dispatch per gid (avoid penalty-building re-solve loops);
                // allow a retry only if >20s passed (puzzle likely expired/refreshed)
                var prev = gid ? (agSolvedGid[gid] || 0) : 0;
                if(gid && prev && (Date.now() - prev) < 20000){
                    window.postMessage({ source: "tertuyulPage", type: "agateTapResult", ok: true, __id: data.__id, skipped: true }, "*");
                    return;
                }
                if(gid){ agSolvedGid[gid] = Date.now(); }
                var ok2 = performAgateTaps(payload2.points || [], payload2.naturalW || 0, payload2.naturalH || 0);
                window.postMessage({ source: "tertuyulPage", type: "agateTapResult", ok: !!ok2, __id: data.__id }, "*");
            }catch(e){}
            return;
        }
    });

    // ---- widget registration ----------------------------------------------
    function registerFrom(data){
        if(!data || !data.scene || !data.ref){return;}
        if(!window._mbRegisterCaptchaWidget){return;}
        var ansEl = findAnswerInput();
        if(!ansEl){return;}
        var suffix = suffixOf(ansEl);
        var stageEl = suffix ? document.getElementById("st_" + suffix) : null;
        if(!stageEl){return;}
        var promptEl = suffix ? document.getElementById("pq_" + suffix) : null;
        var form = ansEl.closest("form");
        if(!ansEl.id){ ansEl.id = "necaptchav2-answer-" + Date.now(); }

        var instruction = buildInstruction(data.q);
        if(!instruction){ instruction = promptEl ? (promptEl.innerText || "").trim() : ""; }

        var imageKey = hashString(data.scene);
        var widgetInfo = {
            captchaType: "necaptchav2",
            widgetId: 0,
            scene: stripDataUri(data.scene),
            ref: stripDataUri(data.ref),
            instruction: instruction,
            stageId: stageEl.id,
            answerId: ansEl.id,
            verifyId: suffix ? ("vf_" + suffix) : null,
            containerId: form && form.id ? form.id : stageEl.id,
            imageKey: imageKey,
            attempts: 0,
            exhausted: false
        };

        var existing = document.querySelector('head > captcha-widgets > captcha-widget[data-captcha-type="necaptchav2"][data-widget-id="0"]');
        if(existing){
            if(existing.dataset.imageKey === imageKey){return;}
            var prevAttempts = parseInt(existing.dataset.attempts || "0", 10);
            var nextAttempts = isNaN(prevAttempts) ? 1 : prevAttempts + 1;
            var wasExhausted = existing.dataset.exhausted === "true";
            for(var k in widgetInfo){
                if(widgetInfo[k] === null || widgetInfo[k] === undefined){continue;}
                existing.dataset[k] = widgetInfo[k];
            }
            existing.dataset.attempts = nextAttempts;
            if(wasExhausted){ existing.dataset.exhausted = "true"; }
            existing.dataset.reset = true;
            existing.removeAttribute("data-loaded");
            return;
        }
        window._mbRegisterCaptchaWidget(widgetInfo);
    }

    // "Gate" style tap captcha (gamerlee "Arena Gate", linksfly "Fly Gate", ...).
    // These are the same engine with different prefixes (ag-, qz-, ...), so we
    // detect them generically by class suffix: .*-board / .*-door / .*-go.
    // Shares the mcaptcha processor with variant="agate" (board-image taps).
    function findBoard(){
        return document.querySelector('[class$="-board"]');
    }
    function findDoor(){
        return document.querySelector('[class$="-door"]');
    }
    function registerAgate(data){
        if(!data || !data.pic || !data.badge){return;}
        if(!window._mbRegisterCaptchaWidget){return;}
        var board = findBoard();
        if(!board){return;}
        var img = board.querySelector("img");
        if(!img){return;}
        if(!board.id){ board.id = "necaptchav2-gate-board-" + Date.now(); }
        var instruction = (data.title || "").trim();
        if(data.key){ instruction += (instruction ? " " : "") + data.key; }
        if(!instruction && data.sub){ instruction = data.sub; }

        var imageKey = hashString(data.pic.slice(0, 500) + "|" + data.gid);
        var widgetInfo = {
            captchaType: "necaptchav2",
            widgetId: 0,
            variant: "agate",
            gid: data.gid || "",
            scene: stripDataUri(data.pic),
            ref: stripDataUri(data.badge),
            instruction: instruction,
            need: data.need | 0,
            boardId: board.id,
            containerId: board.id,
            imageKey: imageKey,
            attempts: 0,
            exhausted: false
        };

        var existing = document.querySelector('head > captcha-widgets > captcha-widget[data-captcha-type="necaptchav2"][data-widget-id="0"]');
        if(existing){
            if(existing.dataset.imageKey === imageKey){return;}
            for(var k in widgetInfo){
                if(widgetInfo[k] === null || widgetInfo[k] === undefined){continue;}
                existing.dataset[k] = widgetInfo[k];
            }
            existing.dataset.reset = true;
            existing.removeAttribute("data-loaded");
            return;
        }
        window._mbRegisterCaptchaWidget(widgetInfo);
    }

    // The challenge is only fetched after the user taps the gate/card.
    // Trigger that tap ourselves, wait for the JSON, then register the widget.
    setInterval(function(){
        try{
            if(!mbEnabled){return;}
            if(!window._mbRegisterCaptchaWidget){return;}

            // Gate-style captcha (arena/fly/…): puzzle shown as .*-board image
            var board = findBoard();
            var ag = window.__mbNeCaptchav2AgateLatest;
            if(board && isVisible(board) && ag && ag.pic && ag.badge && ag.at && (Date.now() - ag.at < 180000)){
                registerAgate(ag);
                return;
            }

            // Gate closed: the page shows an "Open the … Gate" button (.*-door).
            // Click it for the user so the puzzle loads automatically.
            var gateDoor = findDoor();
            if(gateDoor && isVisible(gateDoor) && !board){
                clickEl(gateDoor);
                return;
            }

            var ansEl = findAnswerInput();
            if(!ansEl){return;}
            var suffix = suffixOf(ansEl);
            var stageEl = suffix ? document.getElementById("st_" + suffix) : null;
            var gateEl = suffix ? document.getElementById("g_" + suffix) : null;

            var fresh = latest && !(latest.at && (Date.now() - latest.at) > 180000);
            if(fresh && stageEl && isVisible(stageEl)){
                registerFrom(latest);
                return;
            }
            if(isVisible(gateEl)){
                clickEl(gateEl);
                return;
            }
            if(!latest && stageEl && isVisible(stageEl)){
                clickEl(stageEl);
            }
        }catch(e){}
    }, 2000);
})();
