const SITE_RULE_METHODS = [
    "solveHCaptcha",
    "solveRecaptchaV2",
    "solveRecaptchaV3",
    "solveTurnstile",
    "solveGeetest",
    "solveSmartCaptcha",
    "solveAmazon",
    "solveTencent",
    "solveYidun",
    "solveCaptchaFox",
    "solveAntiBot",
    "solveIconCaptcha",
    "solveMcaptcha",
    "solveNeCaptchav2",
    "solveAdslab",
    "solveSlider",
    "solvepCaptcha",
    "solveNormal",
    "solveFaucetPay",
    "solveUpside",
];
const MB_PAGE_BRIDGE_SOURCE = "tertuyulExt";
const MB_PAGE_BRIDGE_TARGET = "tertuyulPage";
let mbPageBridgeInjected = false;
let mbPageConfigName = "";
let mbConfigListenerReady = false;
let mbCaptchaStateReady = false;

function postPageConfigMessage(type, payload){
    try{
        window.postMessage({ source: MB_PAGE_BRIDGE_SOURCE, type, payload }, "*");
    }catch(e){}
}

function injectPageConfigBridge(onReady){
    if(mbPageBridgeInjected){
        if(onReady){onReady();}
        return;
    }
    mbPageBridgeInjected = true;
    let script = document.createElement('script');
    script.src = chrome.runtime.getURL("content/page_config_bridge.js");
    script.onload = function(){
        this.remove();
        if(onReady){onReady();}
    };
    (document.head || document.documentElement).prepend(script);
}

function ensurePageConfigBridge(config){
    const name = (config.windowConfigName || "").trim();
    if(!name){
        if(mbPageConfigName){
            postPageConfigMessage("mbConfigRemove", { globalVariable: mbPageConfigName });
        }
        mbPageConfigName = "";
        return;
    }
    const prevName = mbPageConfigName;
    mbPageConfigName = name;
    injectPageConfigBridge(function(){
        if(prevName && prevName !== name){
            postPageConfigMessage("mbConfigRemove", { globalVariable: prevName });
        }
        postPageConfigMessage("mbConfigInit", { ...config, globalVariable: name });
    });
}

function registerPageConfigListener(){
    if(mbConfigListenerReady){return;}
    mbConfigListenerReady = true;
    window.addEventListener("message", function(event){
        if(event.source !== window){return;}
        const data = event.data || {};
        if(data.source !== MB_PAGE_BRIDGE_TARGET || data.type !== "mbConfigSet"){return;}
        if(!mbPageConfigName){return;}
        const key = data.key;
        if(!key || !Object.prototype.hasOwnProperty.call(Config.default, key)){return;}
        Config.set({ [key]: data.value }).catch(() => {});
    });
    chrome.storage.onChanged.addListener(function(changes, area){
        if(area !== "local" || !changes.config || !changes.config.newValue){return;}
        const nextConfig = changes.config.newValue;
        ensurePageConfigBridge(nextConfig);
        postMcaptchaEnabled(nextConfig);
        postNeCaptchaV2Enabled(nextConfig);
        if((nextConfig.windowConfigName || "").trim()){
            postPageConfigMessage("mbConfigUpdate", nextConfig);
        }
    });
}

function ensureCaptchaStateBridge(config){
    const name = (config.windowConfigName || "").trim();
    if(!name){return;}
    if(mbCaptchaStateReady){return;}
    mbCaptchaStateReady = true;
    injectPageConfigBridge();
}

function publishCaptchaState(config, captchaType, widgetId, state, message){
    if(!config || !(config.windowConfigName || "").trim()){return;}
    ensureCaptchaStateBridge(config);
    postPageConfigMessage("mbCaptchaState", {
        captchaType,
        widgetId,
        state,
        message,
        frameUrl: location.href
    });
}
function parseBlacklist(value){
    if(!value){return [];}
    return value
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
}
function isBlacklisted(config, url){
    const list = parseBlacklist(config.blackListUrls);
    return list.some(item => url.includes(item));
}
function findSiteRule(url, rules){
    if(!Array.isArray(rules)){return null;}
    for(let i = 0; i < rules.length; i++){
        let rule = rules[i];
        if(!rule){continue;}
        const urls = Array.isArray(rule.urls) ? rule.urls : (rule.url ? [rule.url] : []);
        if(urls.some(item => item && url.includes(item))){
            return rule;
        }
    }
    return null;
}
function applySiteRule(config, url){
    const rule = findSiteRule(url, config.siteRules);
    if(!rule){return config;}
    const allowed = new Set(Array.isArray(rule.methods) ? rule.methods : []);
    let next = { ...config };
    SITE_RULE_METHODS.forEach(method => {
        next[method] = allowed.has(method);
    });
    return next;
}
function postMcaptchaEnabled(config){
    try{
        const enabled = !!(config && config.isPluginEnabled && config.solveMcaptcha && config.email);
        window.postMessage({ source: MB_PAGE_BRIDGE_SOURCE, type: "mbMcaptchaEnabled", enabled: enabled }, "*");
    }catch(e){}
}
function postNeCaptchaV2Enabled(config){
    try{
        const enabled = !!(config && config.isPluginEnabled && config.solveNeCaptchav2 && config.email);
        window.postMessage({ source: MB_PAGE_BRIDGE_SOURCE, type: "necaptchav2Enabled", enabled: enabled }, "*");
    }catch(e){}
}
// The necaptcha hunter runs in the MAIN world and may initialize before the
// first enable message reaches it (manifest injection at document_start). Re-post
// periodically so the flag is always current, and on storage changes.
setInterval(function(){
    Config.getAll().then(function(config){
        postMcaptchaEnabled(config);
        postNeCaptchaV2Enabled(config);
    }).catch(function(){});
}, 1000);
Config.getAll().then(function(config){
    registerPageConfigListener();
    ensurePageConfigBridge(config);
    postMcaptchaEnabled(config);
    postNeCaptchaV2Enabled(config);
    if(config.isPluginEnabled && config.email){
        if(isBlacklisted(config, location.href)){
            console.debug('[mb] url blacklisted', location.href);
            return;
        }
        const effectiveConfig = applySiteRule(config, location.href);
        let scripts = [
            ["content/captcha/upside/hunter.js", effectiveConfig.solveUpside],
            ["content/captcha/turnstile/hunter.js", effectiveConfig.solveTurnstile],
            ["content/captcha/iconcaptcha/hunter.js", effectiveConfig.solveIconCaptcha],
            ["content/captcha/recaptcha/hunter.js", effectiveConfig.solveRecaptchaV2 || effectiveConfig.solveRecaptchaV3],
            ["content/captcha/hcaptcha/hunter.js", effectiveConfig.solveHCaptcha],
            ["content/communication_helpers.js", true],
            ["content/captcha/turnstile/interceptor.js", effectiveConfig.solveTurnstile],
            ["content/captcha/recaptcha/interceptor.js", effectiveConfig.interceptorRecaptcha && (effectiveConfig.solveRecaptchaV2 || effectiveConfig.solveRecaptchaV3)],
            ["content/captcha/hcaptcha/interceptor.js", effectiveConfig.solveHCaptcha],
            ["content/captcha/hcaptcha/rqdata_interceptor.js", effectiveConfig.solveHCaptcha],
            ["content/core_helpers.js", true]
        ];
        scripts.forEach(s => {
            if (s.length > 1 && !s[1]) return;
            let script = document.createElement('script');
            script.src = chrome.runtime.getURL(s[0]);
            
            // Передаем список Enterprise доменов в rqdata_interceptor
            if (s[0].includes('rqdata_interceptor.js')) {
                const enterpriseDomains = config.hcaptchaEnterpriseDomains || '';
                script.setAttribute('data-enterprise-domains', enterpriseDomains);
            }
            
            script.onload = function() {
                this.remove();
            };
            (document.head||document.documentElement).prepend(script);
        });
    }
});
var CaptchaProcessors = {
    list: {},
    register: function(processor){
        this.list[processor.captchaType] = processor;
    },
    get: function(captchaType){
        return this.list[captchaType];
    },
};
// When "solve after AntiBot" is on we must not start ANY other captcha until
// the AntiBot is solved. The AdsLab iframe registers earlier than the AntiBot
// widget in the DOM, so we keep a small grace window after page start during
// which non-AntiBot widgets are deferred, giving the AntiBot time to appear.
let mbPageStartedAt = Date.now();
const MB_ANTIBOT_GRACE_MS = 12000;
let CAPTCHA_WIDGETS_LOOP = setInterval(function(){
    Config.getAll().then(config => {
        if(!config.isPluginEnabled){return;}
        if(config.apiKey === null){return;}
        if(isBlacklisted(config, location.href)){return;}
        const effectiveConfig = applySiteRule(config, location.href);
        // When "solve after AntiBot" is on, process AntiBot widgets first so the
        // AntiBot is registered/solving before other captchas are considered.
        let widgetEls = $("head").find("captcha-widget").get();
        if(effectiveConfig.afterDecisionAntibot){
            widgetEls.sort(function(a, b){
                let aa = a.dataset.captchaType === "antibot" ? 0 : 1;
                let bb = b.dataset.captchaType === "antibot" ? 0 : 1;
                return aa - bb;
            });
        }
        $(widgetEls).each(function(){
            let widget = $(this);
            let widgetInfo = prepareWidgetInfo(widget[0].dataset);
            if(widgetInfo.reset){
                getSolverButton(widgetInfo.captchaType, widgetInfo.widgetId).remove();
                widget.removeAttr("data-loaded");
                widget.removeAttr("data-reset");
            }
            if(widgetInfo.loaded){return;}
            if(nextcreateSolverButton(effectiveConfig,widgetInfo.captchaType)){
                let processor = CaptchaProcessors.get(widgetInfo.captchaType);
                if(processor.canBeProcessed(widgetInfo, effectiveConfig)){
                    // If another widget with same sitekey is already being solved, wait for its result
                    if (hasSameSitekeyLoaded(widgetInfo.captchaType, widgetInfo.sitekey, widgetInfo.widgetId)) {
                        widget[0].dataset.loaded = true;
                        widget[0].dataset.waitingForSitekey = true;
                    } else {
                        let button = createSolverButton(widgetInfo.captchaType, widgetInfo.widgetId);
                        attachSolverButton(widgetInfo, effectiveConfig, button, processor);
                        solveCaptcha(button, widgetInfo.captchaType, widgetInfo.widgetId);
                        widget[0].dataset.loaded = true;
                    }
                }
            }
        });
    });
}, 1000);
var background = chrome.runtime.connect({name: "content"});

function safePostMessage(port, message) {
    try {
        if (port && !chrome.runtime.lastError) {
            port.postMessage(message);
            return true;
        }
    } catch (e) {
        console.log(e);
    }
    return false;
}

background.onMessage.addListener(function(msg){
    if(msg.action == "solve"){
        if(msg.request.messageId){
            return respondToWebPageMessage(msg);
        }
        let button = getSolverButton(msg.request.captchaType, msg.request.widgetId);
        if(msg.error === undefined){
            changeSolverButtonState(button,"solved", msg.request.captchaType, chrome.i18n.getMessage("solved"));
            doActionsOnSuccess(msg);
        } 
        else{
            changeSolverButtonState(button,"error", msg.request.captchaType, msg.error);
        }
        return;
    }
    if(msg.action == "trustedTap" || msg.action == "trustedHold" || msg.action == "trustedDrag" || msg.action == "trustedDragTo"){
        var cb = pendingTrustedTaps[msg.request && msg.request.tapId];
        if(cb){
            delete pendingTrustedTaps[msg.request.tapId];
            cb(msg.response, msg.error);
        }
        return;
    }
});

var pendingTrustedTaps = {};
function requestTrustedTap(points, callback, fast, extra){
    var tapId = "tt-" + Date.now() + "-" + Math.random().toString(16).slice(2);
    pendingTrustedTaps[tapId] = callback;
    var payload = { action: "trustedTap", points: points, tapId: tapId, fast: !!fast };
    if(extra){
        if(extra.relPoints){ payload.relPoints = extra.relPoints; }
        if(extra.anchorSelector){ payload.anchorSelector = extra.anchorSelector; }
    }
    safePostMessage(background, payload);
}
function requestTrustedHold(point, ms){
    return new Promise(function(resolve){
        var id = "th-" + Date.now() + "-" + Math.random().toString(16).slice(2);
        pendingTrustedTaps[id] = function(){ resolve(); };
        safePostMessage(background, { action: "trustedHold", point: point, ms: ms, tapId: id });
    });
}
function requestTrustedDragTo(params){
    return new Promise(function(resolve){
        var id = "dt-" + Date.now() + "-" + Math.random().toString(16).slice(2);
        pendingTrustedTaps[id] = function(resp, error){
            if(error){ resolve(null); return; }
            resolve(resp || null);
        };
        safePostMessage(background, {
            action: "trustedDragTo",
            from: params.from,
            maxDx: params.maxDx,
            startDx: params.startDx,
            targetValue: params.targetValue,
            tol: params.tol,
            sampleExpr: params.sampleExpr,
            tapId: id
        });
    });
}
function requestTrustedDrag(params){
    return new Promise(function(resolve){
        var id = "td-" + Date.now() + "-" + Math.random().toString(16).slice(2);
        pendingTrustedTaps[id] = function(resp, error){
            if(error){ resolve(null); return; }
            resolve(resp || null);
        };
        var payload = {
            action: "trustedDrag",
            from: params.from,
            dx: params.dx,
            steps: params.steps,
            durationMs: params.durationMs,
            revert: !!params.revert,
            sampleExpr: params.sampleExpr || null,
            tapId: id
        };
        safePostMessage(background, payload);
    });
}

background.onDisconnect.addListener(function(port){
    clearInterval(CAPTCHA_WIDGETS_LOOP);
});
function clearHOnlySessionCookie(){
    document.cookie.replace(
      /(?<=^|;).+?(?=\=|;|$)/g,
      name => location.hostname
        .split(/\.(?=[^\.]+\.)/)
        .reduceRight((acc, val, i, arr) => i ? arr[i]='.'+val+acc : (arr[i]='', arr), '')
        .map(domain => document.cookie=`${name}=;max-age=0;path=/;domain=${domain}`)
    );
};

function nextcreateSolverButton(config,captchaType){
    // "Solve captcha after successful AntiBot": a non-antibot captcha must wait
    // until the AntiBot on the page is solved. We check the registered AntiBot
    // widget AND the AntiBot solver button state (not just existing buttons),
    // so a captcha that is detected before/after the AntiBot both wait properly.
    if(config.afterDecisionAntibot && config.solveAntiBot && captchaType !== "antibot"){
        const antibotWidgets = $("head").find('captcha-widget[data-captcha-type="antibot"]');
        if(antibotWidgets.length){
            let antibotSolved = false;
            // solved if there is an antibot solver button in "solved" state
            $(".captcha-solver").each(function(){
                if($(this).attr('data-captcha-type') === "antibot" && $(this).attr('data-state') === "solved"){
                    antibotSolved = true;
                }
            });
            if(!antibotSolved){
                return false;
            }
        }else{
            // AntiBot widget not registered yet. The AdsLab iframe registers
            // earlier than the AntiBot widget, so defer other captchas while the
            // AntiBot DOM exists-but-unregistered OR within the startup grace
            // window (so AntiBot has time to appear). Sliders do NOT need this
            // wait: sites like BitcoTasks have no AntiBot, and the grace window
            // only delayed their "Slider Solving..." start by 12s.
            const antibotDom = document.querySelector('a#antibotlinks_reset') || document.querySelector('.antibot-instruction');
            if(antibotDom){ return false; }
            if(captchaType !== "slider" && Date.now() - mbPageStartedAt < MB_ANTIBOT_GRACE_MS){ return false; }
        }
    }

    let captcha_solver = $(".captcha-solver");
    for(let captcha of captcha_solver){
        if($(captcha).attr('data-captcha-type')==="antibot"){
            if(config.afterDecisionAntibot && config.solveAntiBot){
                if($(captcha).attr('data-state')!="solved"){
                    return false;
                }
            }
        }
        else if(config.oneCaptchaPerPage && !["slider", "icons"].includes($(captcha).attr('data-captcha-type'))){
            return false;
        }
    }
    return true;
}
function fireCaptchaCallback(processor, widget, token, config) {
    let callback = processor.getCallback(widget);
    if (callback) {
        let textarea = document.createElement('textarea');
        textarea.id = 'mb-callback-trigger';
        textarea.setAttribute('data-function', callback);
        textarea.value = token;
        document.body.appendChild(textarea);
    }
    if (config.autoSubmitForms === true) {
        if (processor.getForm(widget)) {
            let timeout = parseInt(config.submitFormsDelay) * 1000;
            setTimeout(function () {
                processor.getForm(widget).submit();
            }, timeout);
        }
    }
}

function hasSameSitekeyLoaded(captchaType, sitekey, excludeWidgetId) {
    if (!sitekey) return false;
    let found = false;
    $("head").find(`captcha-widget[data-captcha-type="${captchaType}"]`).each(function(){
        let w = prepareWidgetInfo(this.dataset);
        if (w.widgetId === excludeWidgetId) return;
        if (w.sitekey !== sitekey) return;
        if (w.loaded) { found = true; return false; }
    });
    return found;
}

function doActionsOnSuccess(msg){
    let widget = getWidgetInfo(msg.request.captchaType, msg.request.widgetId);
    let processor = CaptchaProcessors.get(msg.request.captchaType);
    processor.onSolved(widget, msg.response.code);
    Config.getAll().then(config => {
        fireCaptchaCallback(processor, widget, msg.response.code, config);
        // Deliver token to widgets that were waiting for this sitekey to be solved
        if (widget && widget.sitekey) {
            $("head").find(`captcha-widget[data-captcha-type="${widget.captchaType}"][data-waiting-for-sitekey="true"]`).each(function(){
                let dup = prepareWidgetInfo(this.dataset);
                if (dup.sitekey !== widget.sitekey) return;
                processor.onSolved(dup, msg.response.code);
                delete this.dataset.waitingForSitekey;
                let btn = getSolverButton(dup.captchaType, dup.widgetId);
                if (btn.length) {
                    changeSolverButtonState(btn, "solved", dup.captchaType, chrome.i18n.getMessage("solved"));
                }
                fireCaptchaCallback(processor, dup, msg.response.code, config);
            });
        }
    });
}

function solveCaptcha(button, captchaType, widgetId) {
    if (!["ready", "error"].includes(button.attr("data-state"))) return;

    const widgetEl = getWidgetElement(captchaType, widgetId);
    if (widgetEl && widgetEl.dataset.exhausted === "true") {
        return changeSolverButtonState(button, "error", captchaType, "EXPIRED");
    }

    if (button[0].dataset.countErrors && button[0].dataset.disposable) {
        return changeSolverButtonState(button, "error", captchaType, "EXPIRED");
    }

    changeSolverButtonState(
        button,
        "solving",
        captchaType,
        chrome.i18n.getMessage("solving")
    );

    let widget = getWidgetInfo(captchaType, widgetId);

    Config.getAll().then(async function(config){
        if(isBlacklisted(config, location.href)){return;}
        const effectiveConfig = applySiteRule(config, location.href);
        let processor = CaptchaProcessors.get(captchaType);
        // processors that need to preload data before solve (e.g. AdsLab: the
        // challenge must be OPENED first). If preloading reports false we must
        // NOT submit to the API - otherwise we'd waste a solve and then have
        // nothing to click. Abort cleanly instead.
        if(processor && typeof processor.preloadParams === "function"){
            let preloaded = true;
            try{ preloaded = await processor.preloadParams(widget, effectiveConfig); }catch(e){ preloaded = false; }
            if(preloaded === false){
                return changeSolverButtonState(button, "error", captchaType, "CAPTCHA_NOT_OPENED");
            }
            // refresh snapshot so preloaded data (stored in dataset) is included
            let refreshed = getWidgetInfo(captchaType, widgetId);
            if(refreshed){ widget = refreshed; }
        }
        let params = processor.getParams(widget, effectiveConfig);
        if (effectiveConfig.proxy) {
            params.proxy = effectiveConfig.proxy;
        }

        // Получение rqdata из sessionStorage (быстрый способ)
        let rqdata = null;
        try {
            const stored = sessionStorage.getItem('_mb_rqdata');
            if (stored) {
                const data = JSON.parse(stored);
                if (data.timestamp && Date.now() - data.timestamp < 5 * 60 * 1000) {
                    rqdata = data.value;
                }
            }
        } catch (e) {}
        
        // Если не нашли в storage, пробуем через postMessage
        if (rqdata === null) {
            const rqdataPromise = new Promise((resolve) => {
                const timeout = setTimeout(() => resolve(null), 100);
                const handler = function(event) {
                    if (event.data && event.data.source === 'tertuyulPageScript' && event.data.type === 'rqdataResponse') {
                        clearTimeout(timeout);
                        window.removeEventListener('message', handler);
                        resolve(event.data.rqdata);
                    }
                };
                window.addEventListener('message', handler);
                window.postMessage({
                    source: 'tertuyulContentScript',
                    type: 'getRqdata'
                }, '*');
            });
            
            rqdataPromise.then(function(result) {
                rqdata = result;
                if (rqdata !== null && rqdata !== undefined) {
                    params.data = rqdata;
                }
                
                safePostMessage(background, {
                    action: "solve",
                    captchaType,
                    widgetId,
                    params,
                });
            });
            return;
        }
        
        // Добавляем rqdata если найден
        if (rqdata !== null && rqdata !== undefined) {
            params.data = rqdata;
        }

        safePostMessage(background, {
            action: "solve",
            captchaType,
            widgetId,
            params,
        });
    });
}

function solverIconSvg(state){
    var common = 'width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"';
    if(state === "solving"){
        // animated ring spinner
        return '<svg ' + common + ' class="mb-spin">' +
            '<circle cx="12" cy="12" r="9" stroke="#cfe0ff" stroke-width="3" opacity="0.25"/>' +
            '<path d="M21 12a9 9 0 0 0-9-9" stroke="#3b82f6" stroke-width="3" stroke-linecap="round"/>' +
            '</svg>';
    }
    if(state === "solved"){
        return '<svg ' + common + '>' +
            '<circle cx="12" cy="12" r="10" fill="#1f9d55"/>' +
            '<path d="M7 12.5l3 3 7-7.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>';
    }
    if(state === "error"){
        return '<svg ' + common + '>' +
            '<circle cx="12" cy="12" r="10" fill="#e5484d"/>' +
            '<path d="M8 8l8 8M16 8l-8 8" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>' +
            '</svg>';
    }
    // ready: bolt / wand
    return '<svg ' + common + '>' +
        '<circle cx="12" cy="12" r="10" fill="#2563eb"/>' +
        '<path d="M13 6l-5 7h4l-1 5 5-7h-4l1-5z" fill="#fff"/>' +
        '</svg>';
}

function createSolverButton(captchaType, widgetId) {
    let type_captcha = (captchaType=='normal')
        ? 'Image'
        : captchaType[0].toUpperCase() + captchaType.slice(1);

    let button = $(`
        <div class="captcha-solver"
             data-state="ready"
             data-captcha-type="${captchaType}"
             data-widget-id="${widgetId}">
            <div class="captcha-solver-image">
                <div class="captcha-solver-icon">${solverIconSvg("ready")}</div>
            </div>
            <div class="captcha-solver-info">
                ${chrome.i18n.getMessage("solveWith2Captcha")} ${type_captcha}
            </div>
        </div>
    `);

    // если нужен ручной режим — оставляем
    button.on("click", () => {
        solveCaptcha(button, captchaType, widgetId);
    });

    return button;
}
function ensureSolverPanel(){
    let panel = document.getElementById("mb-solver-panel");
    if (panel) { return panel; }
    panel = document.createElement("div");
    panel.id = "mb-solver-panel";
    panel.className = "mb-solver-panel";
    document.body.appendChild(panel);
    return panel;
}
function attachSolverButton(widgetInfo, config, button, processor){
    if (config && config.solverPanelPinned) {
        const panel = ensureSolverPanel();
        panel.appendChild(button[0]);
        return;
    }
    processor.attachButton(widgetInfo, config, button);
}

function changeSolverButtonState(button, state, captchaType, message){
    Config.getAll().then(config => {
        let type_captcha = (captchaType=='normal') ? 'Image' : captchaType[0].toUpperCase() + captchaType.slice(1);
        const widgetId = button.attr("data-widget-id");
        const widgetEl = getWidgetElement(captchaType, widgetId);
        const attemptsLimit = getAttemptsLimit(config);
        button.attr("data-state", state)
        button.find(".captcha-solver-info").text(`${type_captcha} ${message}`);
        if(state === "error"){
            if(button[0]){
                button[0].dataset.countErrors = parseInt(button[0].dataset.countErrors || 0) + 1;
            }
            if (widgetEl) {
                const attempts = parseInt(widgetEl.dataset.attempts || 0, 10) + 1;
                widgetEl.dataset.attempts = attempts;
                if (attemptsLimit > 0 && attempts >= attemptsLimit) {
                    widgetEl.dataset.exhausted = true;
                }
            }
            button.find(".captcha-solver-icon").html(solverIconSvg("error"));
            if(config.refreshPage){
                if(config.deleteCoockie){
                    clearHOnlySessionCookie();
                }
                setTimeout(() => {
                    location.reload();
                }, 5000);
            }
        }
        else if(state === "solving"){
            button.find(".captcha-solver-icon").html(solverIconSvg("solving"));
        }
        else if(state === "solved"){
            button.find(".captcha-solver-icon").html(solverIconSvg("solved"));
        }
        publishCaptchaState(config, captchaType, widgetId, state, message);
    });
}
function getSolverButton(captchaType, widgetId){
    return $(`.captcha-solver[data-captcha-type="${captchaType}"][data-widget-id="${widgetId}"]`);
}
function getWidgetInfo(captchaType, widgetId){
    let widget = $("head").find(`captcha-widget[data-captcha-type="${captchaType}"][data-widget-id="${widgetId}"]`);
    if (!widget.length) return null;
    return prepareWidgetInfo(widget[0].dataset);
}
function getWidgetElement(captchaType, widgetId){
    return document.querySelector(`head > captcha-widgets > captcha-widget[data-captcha-type="${captchaType}"][data-widget-id="${widgetId}"]`);
}
function getAttemptsLimit(config){
    const limit = parseInt(config.attemptsLimit, 10);
    if (!Number.isFinite(limit)) { return 0; }
    return Math.max(0, limit);
}
function prepareWidgetInfo(dataset){
    let w = {};
    for(let k in dataset){
        w[k] = dataset[k];
        if(w[k] === "null"){w[k] = null;}
        if(w[k] === "false"){w[k] = false;}
        if(w[k] === "true") {w[k] = true;}
    }
    return w;
}
let webPageMsgInterval = setInterval(function(){
    $("body > solver-ext-messages").children().each(function(){
        let msg = $(this)[0];
        if(!msg.dataset.received){
            msg.dataset.received = true;
            if(msg.dataset.action === "getConfig"){
                Config.getAll().then(config => {
                    setWebPageMessageResponse(msg, config);
                }).catch(e => {
                    setWebPageMessageResponse(msg, {error: e});
                });
            } 
            else if(msg.dataset.action === "solve"){
                let data = JSON.parse(decodeURIComponent(msg.dataset.data));
                safePostMessage(background, {
                    action: "solve",
                    captchaType: data.captchaType,
                    widgetId: data.widgetId,
                    params: data.params,
                    messageId: msg.dataset.messageId,
                });
            } 
            else{
                setWebPageMessageResponse(msg, {error: "unknown_action"});
            }
        }
    });
}, 200);
function respondToWebPageMessage(msg){
    let message = $(`body > solver-ext-messages > solver-ext-message[data-message-id="${msg.request.messageId}"]`);
    if(!message.length){return;}
    if(msg.error){
        setWebPageMessageResponse(message[0], {error: msg.error});
    } 
    else{
        setWebPageMessageResponse(message[0], {response: msg.response.code});
    }
}
function setWebPageMessageResponse(message, response){
    message.dataset.response = encodeURIComponent(JSON.stringify(response));
}
let contextMenuEl = null;
document.addEventListener("contextmenu", function(event){
    contextMenuEl = event.target;
    try {
        chrome.runtime.sendMessage({
            command: "storeContextMenuXpath",
            xpath: getXPath(contextMenuEl),
            frameUrl: location.href,
        });
    } catch (e) {}
}, true);
chrome.runtime.onMessage.addListener(function(request, sender, sendResponse){
    if(request.command == "getContextMenuEl"){
        sendResponse({xpath: getXPath(contextMenuEl)});
        if(request.element == 'input'){
            $('.mb-toast .close').click();
        } 
        else if(request.showManual){
            showToast(chrome.i18n.getMessage("normalManual"));
        }
    }
});
function showToast(message){
    if(!$('body > .mb-toast-container').length){
        $('body').append(`<div class="mb-toast-container"></div>`);
    }
    let toastEl = $(`
        <div class="mb-toast">
            <img src="${chrome.runtime.getURL("assets/images/logo.svg")}" class="mb-toast-logo">
            <button type="button" class="close">&times;</button>
            <div class="mb-toast-message">${message}</div>
        </div>
    `).appendTo('.mb-toast-container');
    setTimeout(function (){
        toastEl.addClass('visible');
    }, 50);
    toastEl.find('button.close').click(function(e){
        toastEl.removeClass('visible');
        setTimeout(function(){
            toastEl.remove();
        }, 300);
    });
}
function getXPath(node){
    var comp, comps = [];
    var parent = null;
    var xpath = '';
    var getPos = function(node){
        var position = 1, curNode;
        if(node.nodeType == Node.ATTRIBUTE_NODE){
            return null;
        }
        for(curNode = node.previousSibling; curNode; curNode = curNode.previousSibling){
            if(curNode.nodeName == node.nodeName){
                ++position;
            }
        }
        return position;
    }
    if(node instanceof Document){
        return '/';
    }
    for(; node && !(node instanceof Document); node = node.nodeType == Node.ATTRIBUTE_NODE ? node.ownerElement : node.parentNode){
        comp = comps[comps.length] = {};
        switch (node.nodeType){
            case Node.TEXT_NODE:
                comp.name = 'text()';
                break;
            case Node.ATTRIBUTE_NODE:
                comp.name = '@' + node.nodeName;
                break;
            case Node.PROCESSING_INSTRUCTION_NODE:
                comp.name = 'processing-instruction()';
                break;
            case Node.COMMENT_NODE:
                comp.name = 'comment()';
                break;
            case Node.ELEMENT_NODE:
                comp.name = node.nodeName;
                break;
        }
        comp.position = getPos(node);
    }
    for(var i = comps.length - 1; i >= 0; i--){
        comp = comps[i];
        xpath += '/' + comp.name;
        if(comp.position != null){
            xpath += `[${comp.position}]`;
        }
    }
    return xpath;
}