chrome.runtime.onInstalled.addListener(function(details){
    if(details.reason == 'install'){
        if(chrome.runtime.openOptionsPage){
            chrome.runtime.openOptionsPage();
        } 
        else{
            self.open(chrome.runtime.getURL('options/options.html'));
        }
    }
});
var API;
Config.getAll().then(config => {
    if(config.apiKey){
        initApiClient(config.apiKey);
    }
});
function initApiClient(apiKey){
    API = new tertuyul({
        apiKey: apiKey,
        service: "api.tertuyul.my.id",
        defaultTimeoutToken: 300,
        defaultTimeout: 30,
        pollingInterval: 2
    });
}
chrome.runtime.onConnect.addListener(function(port){
    port.onMessage.addListener(function(msg){
        if(msg.action === "trustedTap"){
            content_trustedTap(msg, port.sender)
                .then((response) => port.postMessage({action: msg.action, request: msg, response}))
                .catch((error) => port.postMessage({action: msg.action, request: msg, error: error.message}));
            return;
        }
        if(msg.action === "trustedHold"){
            content_trustedHold(msg, port.sender)
                .then((response) => port.postMessage({action: msg.action, request: msg, response}))
                .catch((error) => port.postMessage({action: msg.action, request: msg, error: error.message}));
            return;
        }
        if(msg.action === "trustedDrag"){
            content_trustedDrag(msg, port.sender)
                .then((response) => port.postMessage({action: msg.action, request: msg, response}))
                .catch((error) => port.postMessage({action: msg.action, request: msg, error: error.message}));
            return;
        }
        if(msg.action === "trustedDragTo"){
            content_trustedDragTo(msg, port.sender)
                .then((response) => port.postMessage({action: msg.action, request: msg, response}))
                .catch((error) => port.postMessage({action: msg.action, request: msg, error: error.message}));
            return;
        }
        let messageHandler = `${port.name}_${msg.action}`;
        if(self[messageHandler] === undefined){return;}
        self[messageHandler](msg)
            .then((response) => {
                port.postMessage({action: msg.action, request: msg, response});
            })
            .catch(error => {
                port.postMessage({action: msg.action, request: msg, error: error.message});
            });
    });
});

// ---- generic trusted input via chrome.debugger (works on every site) --------
// Content scripts cannot create isTrusted events; the debugger protocol can.
// We attach to the tab, dispatch real mouse events at VIEWPORT (CSS px)
// coordinates, then detach. Site-agnostic: any mcaptcha canvas/board uses this.
function debuggerAttach(target){
    return new Promise((resolve, reject) => {
        chrome.debugger.attach(target, "1.3", () => {
            const err = chrome.runtime.lastError;
            if(err){ reject(new Error(err.message || "attach_failed")); }
            else{ resolve(); }
        });
    });
}
function debuggerDetach(target){
    return new Promise((resolve) => {
        try{
            chrome.debugger.detach(target, () => { void chrome.runtime.lastError; resolve(); });
        }catch(e){ resolve(); }
    });
}
function dbgSend(target, method, params){
    return new Promise((resolve, reject) => {
        chrome.debugger.sendCommand(target, method, params || {}, (result) => {
            const err = chrome.runtime.lastError;
            if(err){ reject(new Error(err.message || "command_failed")); }
            else{ resolve(result); }
        });
    });
}
function sleep(ms){ return new Promise(r => setTimeout(r, ms)); }

async function bringTabToFront(sender){
    // Background tabs get timer-throttled: the AdsLab hold uses a 50ms interval
    // so it never completes while the solver tab is hidden behind an ad popup.
    // Activating the tab (and its window) makes the page foreground so the
    // site's own hold/verify timers run at full speed. Focus is needed here;
    // the solve keeps working even if the user was on another tab.
    try{
        const tab = sender && sender.tab;
        if(tab && tab.id !== undefined && chrome.tabs && chrome.tabs.update){
            await new Promise(function(resolve){
                try{
                    chrome.tabs.update(tab.id, { active: true }, function(){
                        void chrome.runtime.lastError; resolve();
                    });
                }catch(e){ resolve(); }
            });
        }
        if(tab && tab.windowId !== undefined && chrome.windows && chrome.windows.update){
            await new Promise(function(resolve){
                try{
                    chrome.windows.update(tab.windowId, { focused: true }, function(){
                        void chrome.runtime.lastError; resolve();
                    });
                }catch(e){ resolve(); }
            });
        }
    }catch(e){}
}

// Force the page to be treated as focused/visible so background tabs don't get
// timer-throttled. The AdsLab hold relies on a 50ms interval; when throttled to
// ~1s it never accumulates enough progress, so the challenge never opens even
// though we dispatch a genuine press. This makes the timers run at full speed
// regardless of which tab is foreground (ads opening new tabs no longer break it).
async function forceActive(target){
    try{ await dbgSend(target, "Emulation.setFocusEmulationEnabled", { enabled: true }); }catch(e){}
    try{ await dbgSend(target, "Page.setWebLifecycleState", { state: "active" }); }catch(e){}
}
async function clearForceActive(target){
    try{ await dbgSend(target, "Emulation.setFocusEmulationEnabled", { enabled: false }); }catch(e){}
}

async function content_trustedTap(msg, sender){
    if(!chrome.debugger || !chrome.debugger.attach){
        throw new Error("DEBUGGER_UNAVAILABLE");
    }
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if(tabId === null || tabId === undefined){
        throw new Error("NO_TAB_ID");
    }
    const points = Array.isArray(msg.points) ? msg.points : [];
    if(!points.length){ throw new Error("NO_POINTS"); }
    const target = { tabId: tabId };   // targets the SOLVER tab, works even if another tab is active/foreground
    let attached = false;
    try{
        // Retry attach a couple of times: a popup/ad opening a new tab or a brief
        // navigation can make the first attach fail transiently. We keep targeting
        // the original tabId, so foreground/background changes don't matter.
        let lastErr = null;
        for(let attempt = 0; attempt < 3 && !attached; attempt++){
            try{
                await debuggerAttach(target);
                attached = true;
            }catch(e){
                lastErr = e;
                // if it's already attached (leftover), detach and retry
                try{ await debuggerDetach(target); }catch(e2){}
                await sleep(150 + attempt * 250);
            }
        }
        if(!attached){ throw lastErr || new Error("attach_failed"); }
        await forceActive(target);
        await bringTabToFront(sender);

        // ---- human-like motion helpers ----
        const fast = !!msg.fast;
        function rnd(min, max){ return min + Math.random() * (max - min); }
        async function moveTo(fromX, fromY, toX, toY){
            // curved multi-step movement with easing + jitter
            const steps = fast
                ? Math.max(4, Math.min(10, Math.round(Math.hypot(toX - fromX, toY - fromY) / 40) + 4))
                : Math.max(8, Math.min(28, Math.round(Math.hypot(toX - fromX, toY - fromY) / 18) + 8));
            const bend = (Math.random() - 0.5) * 40;
            const ctrlX = (fromX + toX) / 2 + bend;
            const ctrlY = (fromY + toY) / 2 + (Math.random() - 0.5) * 40;
            for(let s = 1; s <= steps; s++){
                const t = s / steps;
                const it = 1 - t;
                // quadratic bezier
                let x = it * it * fromX + 2 * it * t * ctrlX + t * t * toX;
                let y = it * it * fromY + 2 * it * t * ctrlY + t * t * toY;
                x = Math.round(x + (Math.random() - 0.5) * 2);
                y = Math.round(y + (Math.random() - 0.5) * 2);
                await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: x, y: y, button: "none" });
                await sleep(fast ? rnd(4, 10) : rnd(8, 26));
            }
        }
        async function clickAt(x, y){
            x = Math.round(x + (Math.random() - 0.5) * 4);
            y = Math.round(y + (Math.random() - 0.5) * 4);
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: x, y: y, button: "none" });
            await sleep(rnd(40, 90));
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mousePressed", x: x, y: y, button: "left", buttons: 1, clickCount: 1 });
            await sleep(rnd(50, 110));
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: x, y: y, button: "left", buttons: 0, clickCount: 1 });
        }

        // random entry point near the first target, then move in
        const first = points[0];
        let curX = Math.max(1, Math.round(first.x + (Math.random() - 0.5) * 160));
        let curY = Math.max(1, Math.round(first.y + (Math.random() - 0.5) * 160));
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: curX, y: curY, button: "none" });

        // When the caller provides normalized points + a selector, re-read the
        // element's viewport rect right before EACH tap so scrolling / layout
        // shifts / ads between taps can't make later taps miss the icon.
        const rel = Array.isArray(msg.relPoints) ? msg.relPoints : null;
        const sel = msg.anchorSelector || null;
        async function livePoint(i){
            if(!rel || !rel[i]){ return null; }
            if(!sel){ return null; }
            try{
                const expr = "(()=>{var e=document.querySelector(" + JSON.stringify(sel) + ");if(!e)return null;var r=e.getBoundingClientRect();return {l:r.left,t:r.top,w:r.width,h:r.height};})()";
                const res = await dbgSend(target, "Runtime.evaluate", { expression: expr, returnByValue: true });
                const rr = res && res.result ? res.result.value : null;
                if(!rr || !rr.w || !rr.h){ return null; }
                return { x: rr.l + rel[i].x * rr.w, y: rr.t + rel[i].y * rr.h };
            }catch(e){ return null; }
        }

        for(let i = 0; i < points.length; i++){
            const p = points[i];
            const live = await livePoint(i);
            const tx = live ? live.x : p.x;
            const ty = live ? live.y : p.y;
            await moveTo(curX, curY, tx, ty);
            curX = Math.round(tx); curY = Math.round(ty);
            await sleep(fast ? rnd(30, 70) : rnd(80, 180));
            await clickAt(tx, ty);
            // randomized, human-like pause between separate taps
            await sleep(fast ? rnd(220, 480) : rnd(550, 1250));
        }
        // brief settle movement after the last click
        await moveTo(curX, curY, curX + Math.round((Math.random() - 0.5) * 40), curY + Math.round(rnd(20, 50)));
        return { ok: true, count: points.length };
    } finally {
        if(attached){ await debuggerDetach(target); }
    }
}

// Trusted HOLD: press at a point, keep the button down for msg.ms, then release.
// Used to trigger "hold the fingerprint" gates  that only load the
// captcha while the pointer stays pressed.
async function content_trustedHold(msg, sender){
    if(!chrome.debugger || !chrome.debugger.attach){ throw new Error("DEBUGGER_UNAVAILABLE"); }
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if(tabId === null || tabId === undefined){ throw new Error("NO_TAB_ID"); }
    const p = (msg.point && typeof msg.point.x === "number") ? msg.point : null;
    if(!p){ throw new Error("NO_POINT"); }
    const ms = Math.max(300, Math.min(6000, parseInt(msg.ms, 10) || 3500));
    const target = { tabId };
    let attached = false;
    try{
        let lastErr = null;
        for(let attempt = 0; attempt < 3 && !attached; attempt++){
            try{ await debuggerAttach(target); attached = true; }
            catch(e){ lastErr = e; try{ await debuggerDetach(target); }catch(e2){} await sleep(150 + attempt * 250); }
        }
        if(!attached){ throw lastErr || new Error("attach_failed"); }
        await forceActive(target);
        await bringTabToFront(sender);
        const x = Math.round(p.x), y = Math.round(p.y);
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: x, y: y, button: "none" });
        await sleep(40);
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mousePressed", x: x, y: y, button: "left", buttons: 1, clickCount: 1 });
        // keep the button down for ms, with tiny movements (some "hold" widgets
        // only advance the progress ring while pointermove events keep coming)
        let held = 0;
        let toggle = 0;
        while(held < ms){
            await sleep(150);
            held += 150;
            toggle = 1 - toggle;
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: x + toggle, y: y, button: "left", buttons: 1 });
        }
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: x, y: y, button: "left", buttons: 0, clickCount: 1 });
        return { ok: true };
    } finally {
        if(attached){ await debuggerDetach(target); }
    }
}

// Trusted CLOSED-LOOP DRAG for sliders. Events come from the browser input
// pipeline (isTrusted=true), but the motion is shaped like a human drag:
// approach, reaction delay, ease-in/out, vertical drift, a mid-drag aim pause,
// closed-loop corrections, then a settle before release.
async function content_trustedDragTo(msg, sender){
    if(!chrome.debugger || !chrome.debugger.attach){ throw new Error("DEBUGGER_UNAVAILABLE"); }
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if(tabId === null || tabId === undefined){ throw new Error("NO_TAB_ID"); }
    const from = (msg.from && typeof msg.from.x === "number") ? msg.from : null;
    if(!from){ throw new Error("NO_POINT"); }
    const maxDx = Math.max(1, Number(msg.maxDx) || 0);
    const targetValue = Number(msg.targetValue);
    const tol = Math.max(0.3, Number(msg.tol) || 0.6);
    const startDx = Math.max(0, Math.min(maxDx, Number(msg.startDx) || 0));
    const expr = typeof msg.sampleExpr === "string" ? msg.sampleExpr : null;
    if(!expr || !isFinite(targetValue)){ throw new Error("NO_SAMPLE"); }
    const target = { tabId };
    let attached = false;
    let pressed = false;
    let ptrX = Math.round(from.x);
    let ptrY = Math.round(from.y);
    const rnd = (min, max) => min + Math.random() * (max - min);
    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    try{
        let lastErr = null;
        for(let attempt = 0; attempt < 3 && !attached; attempt++){
            try{ await debuggerAttach(target); attached = true; }
            catch(e){ lastErr = e; try{ await debuggerDetach(target); }catch(e2){} await sleep(150 + attempt * 250); }
        }
        if(!attached){ throw lastErr || new Error("attach_failed"); }
        await forceActive(target);
        await bringTabToFront(sender);

        let vw = 1280, vh = 900;
        try{
            const r = await dbgSend(target, "Runtime.evaluate", { expression: "({w:innerWidth,h:innerHeight})", returnByValue: true });
            const v = r && r.result ? r.result.value : null;
            if(v && v.w > 80 && v.h > 80){ vw = v.w; vh = v.h; }
        }catch(e){}

        async function sample(){
            try{
                const r = await dbgSend(target, "Runtime.evaluate", { expression: expr, returnByValue: true });
                const v = r && r.result ? r.result.value : null;
                return (typeof v === "number" && isFinite(v)) ? v : null;
            }catch(e){ return null; }
        }
        async function moveTo(x, y, dragging){
            const nx = clamp(Math.round(x), 1, vw - 2);
            const ny = clamp(Math.round(y), 1, vh - 2);
            if(nx === ptrX && ny === ptrY){ return false; }
            await dbgSend(target, "Input.dispatchMouseEvent", {
                type: "mouseMoved", x: nx, y: ny,
                button: dragging ? "left" : "none",
                buttons: dragging ? 1 : 0
            });
            ptrX = nx; ptrY = ny;
            return true;
        }

        const x0 = clamp(Math.round(from.x), 1, vw - 2);
        const y0 = clamp(Math.round(from.y), 1, vh - 2);

        const startAx = clamp(Math.round(x0 + rnd(-170, 170)), 2, vw - 3);
        const startAy = clamp(Math.round(y0 + rnd(-110, 110)), 2, vh - 3);
        ptrX = startAx; ptrY = startAy;
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: startAx, y: startAy, button: "none" });
        const aSteps = Math.round(rnd(8, 15));
        const ctrlX = (startAx + x0) / 2 + rnd(-35, 35);
        const ctrlY = (startAy + y0) / 2 + rnd(-28, 28);
        for(let i = 1; i <= aSteps; i++){
            const t = i / aSteps;
            const it = 1 - t;
            const x = it * it * startAx + 2 * it * t * ctrlX + t * t * x0 + rnd(-1.2, 1.2);
            const y = it * it * startAy + 2 * it * t * ctrlY + t * t * y0 + rnd(-1.2, 1.2);
            await moveTo(x, y, false);
            await sleep(rnd(5, 13) + (Math.random() < 0.06 ? rnd(10, 35) : 0));
        }
        await moveTo(x0, y0, false);
        await sleep(rnd(90, 230));

        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, button: "left", buttons: 1, clickCount: 1 });
        pressed = true;
        ptrX = x0; ptrY = y0;
        await sleep(rnd(95, 230));

        const yDrift = rnd(0.6, 2.8);
        const yAmp = rnd(1.4, 3.3);
        const yPhase = rnd(3.4, 5.9);
        let curDx = 0;
        function yAt(dx){
            const u = clamp(dx / maxDx, 0, 1);
            return y0 + yDrift * u + yAmp * Math.sin(2 * Math.PI * u + yPhase) + rnd(-0.55, 0.55);
        }
        async function dragTo(toDx, duration, ease){
            toDx = clamp(toDx, 0, maxDx);
            const fromDx = curDx;
            const dist = toDx - fromDx;
            if(Math.abs(dist) < 0.4){ return; }
            const dur = Math.max(60, duration);
            const steps = Math.round(clamp(dur / rnd(9, 14), 4, 90));
            const jitter = Math.min(1.0, Math.abs(dist) / 10);
            for(let i = 1; i <= steps; i++){
                const t = i / steps;
                let e;
                if(ease === 1){ e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
                else{ e = 1 - Math.pow(1 - t, 3); }
                let dx = fromDx + dist * e;
                if(i > 1 && i < steps){ dx += rnd(-jitter, jitter); }
                dx = clamp(dx, 0, maxDx);
                await moveTo(x0 + dx, yAt(dx), true);
                curDx = dx;
                if(i < steps){ await sleep(rnd(3, 9) + (Math.random() < 0.07 ? rnd(6, 18) : 0)); }
            }
        }

        if(startDx > 3){
            const part = startDx * rnd(0.58, 0.78);
            await dragTo(part, clamp(150 + part * rnd(1.0, 1.9), 190, 600), 1);
            await sleep(rnd(105, 200));
            await dragTo(startDx, clamp(90 + Math.abs(startDx - curDx) * rnd(1.1, 2.1), 130, 480), 0);
        }else if(targetValue > 6){
            const probe = Math.min(maxDx, rnd(28, 60));
            await dragTo(probe, rnd(120, 210), 0);
            await sleep(rnd(105, 170));
        }

        let val = await sample();
        if(val === null){
            for(let i = 1; i <= 8; i++){
                const dx = curDx * (1 - i / 8);
                await moveTo(x0 + dx, yAt(dx), true);
                await sleep(rnd(8, 16));
            }
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: ptrX, y: ptrY, button: "left", buttons: 0, clickCount: 1 });
            pressed = false;
            return { ok: false, reason: "NO_SAMPLE", sample: null, dx: curDx };
        }

        let gain = curDx > 8 ? val / curDx : 0.98;
        if(!isFinite(gain) || gain < 0.35){ gain = 0.98; }
        gain = clamp(gain, 0.35, 1.6);

        let prevDx = curDx;
        let prevVal = val;
        let rounds = 0;
        while(rounds < 6){
            if(val !== null && Math.abs(targetValue - val) <= tol){ break; }
            if(val === null){ break; }
            const err = targetValue - val;
            let need = err / gain;
            if(Math.abs(need) < 0.35){ break; }
            let step;
            const absNeed = Math.abs(need);
            if(absNeed > 18){ step = Math.sign(need) * Math.min(absNeed, rnd(14, 20)); }
            else if(absNeed > 5){ step = need * rnd(0.75, 0.95); }
            else if(absNeed > 1.6){ step = Math.sign(need) * Math.max(1, absNeed * rnd(0.55, 0.85)); }
            else { step = Math.sign(need); }
            const to = clamp(curDx + step, 0, maxDx);
            if(Math.abs(to - curDx) < 0.5){ break; }
            await dragTo(to, clamp(45 + Math.abs(step) * rnd(1.8, 3.4), 55, 420), Math.abs(step) > 8 ? 1 : 0);
            val = await sample();
            rounds++;
            if(val !== null && Math.abs(targetValue - val) <= tol){ break; }
            if(val !== null && Math.abs(curDx - prevDx) >= 1.5){
                const measured = (val - prevVal) / (curDx - prevDx);
                if(isFinite(measured) && measured > 0.3 && measured < 2.0){
                    gain = clamp(gain * 0.5 + measured * 0.5, 0.35, 1.6);
                }
            }
            prevDx = curDx;
            prevVal = val;
            await sleep(rnd(32, 85));
        }

        await sleep(rnd(90, 230));
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: ptrX, y: ptrY, button: "left", buttons: 0, clickCount: 1 });
        pressed = false;
        return { ok: true, sample: val, dx: curDx, error: val === null ? null : Math.abs(val - targetValue) };
    } finally {
        if(pressed){
            try{ await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: ptrX, y: ptrY, button: "left", buttons: 0, clickCount: 1 }); }catch(e){}
        }
        if(attached){ await debuggerDetach(target); }
    }
}

// Trusted DRAG: press at `from`, move horizontally by `dx` over duration, then
// release. Used by slider captchas. When `revert` is set we move back to the
// start before releasing (calibration without submitting), and optionally
// sample the page via Runtime.evaluate at the far point.
async function content_trustedDrag(msg, sender){
    if(!chrome.debugger || !chrome.debugger.attach){ throw new Error("DEBUGGER_UNAVAILABLE"); }
    const tabId = sender && sender.tab ? sender.tab.id : null;
    if(tabId === null || tabId === undefined){ throw new Error("NO_TAB_ID"); }
    const from = (msg.from && typeof msg.from.x === "number" && typeof msg.from.y === "number") ? msg.from : null;
    if(!from){ throw new Error("NO_POINT"); }
    const dx = Number(msg.dx) || 0;
    const steps = Math.max(8, Math.min(140, parseInt(msg.steps, 10) || 40));
    const duration = Math.max(200, Math.min(5000, parseInt(msg.durationMs, 10) || 900));
    const revert = !!msg.revert;
    const sampleExpr = typeof msg.sampleExpr === "string" ? msg.sampleExpr : null;
    const target = { tabId };
    let attached = false;
    try{
        let lastErr = null;
        for(let attempt = 0; attempt < 3 && !attached; attempt++){
            try{ await debuggerAttach(target); attached = true; }
            catch(e){ lastErr = e; try{ await debuggerDetach(target); }catch(e2){} await sleep(150 + attempt * 250); }
        }
        if(!attached){ throw lastErr || new Error("attach_failed"); }
        await forceActive(target);
        await bringTabToFront(sender);

        const x0 = Math.round(from.x);
        const y0 = Math.round(from.y);
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: x0, y: y0, button: "none" });
        await sleep(60);
        await dbgSend(target, "Input.dispatchMouseEvent", { type: "mousePressed", x: x0, y: y0, button: "left", buttons: 1, clickCount: 1 });

        function ease(t){ return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
        for(let i = 1; i <= steps; i++){
            const t = i / steps;
            const x = Math.round(x0 + dx * ease(t) + (Math.random() - 0.5) * 1.2);
            const y = Math.round(y0 + (Math.random() - 0.5) * 1.6);
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: x, y: y, button: "left", buttons: 1 });
            await sleep(Math.max(6, Math.round(duration / steps)));
        }

        let sample = null;
        if(sampleExpr){
            try{
                const r = await dbgSend(target, "Runtime.evaluate", { expression: sampleExpr, returnByValue: true });
                sample = r && r.result ? r.result.value : null;
            }catch(e){}
        }

        if(revert){
            const backSteps = 8;
            for(let i = 1; i <= backSteps; i++){
                const x = Math.round(x0 + dx * (1 - i / backSteps));
                await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseMoved", x: x, y: y0, button: "left", buttons: 1 });
                await sleep(Math.max(8, Math.round(180 / backSteps)));
            }
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: x0, y: y0, button: "left", buttons: 0, clickCount: 1 });
        }else{
            const xEnd = Math.round(x0 + dx);
            await dbgSend(target, "Input.dispatchMouseEvent", { type: "mouseReleased", x: xEnd, y: y0, button: "left", buttons: 0, clickCount: 1 });
        }
        return { ok: true, sample: sample };
    } finally {
        if(attached){ await debuggerDetach(target); }
    }
}

async function popup_login(msg){
    initApiClient(msg.apiKey);
    let info = await API.userInfo();
    Config.set({
        apiKey: msg.apiKey,
        email:  info.email,
    });
    return info;
}
async function popup_logout(msg){
    Config.set({apiKey: null});
    return {};
}
async function popup_getAccountInfo(msg){
    let config = await Config.getAll();
    if(!config.apiKey){
        throw new Error("No apiKey");
    }
    let info = await API.userInfo();
    return info;
}
async function content_solve(msg){
    return await API[msg.captchaType](msg.params);
}
// Shortlink solver: port name "shortlink", action "solve" -> shortlink_solve(msg).
// Returns the final URL the shortlink resolves to.
async function shortlink_solve(msg){
    if(!API){ throw new Error("NO_API"); }
    const res = await API.shortlink({ url: msg.url });
    // res = { captchaId, code } where code is the final URL string
    return { url: (res && res.code) ? String(res.code).trim() : "" };
}
