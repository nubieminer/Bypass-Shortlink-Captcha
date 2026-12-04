(() => {
    let hCaptchaInstance;
    let nextWidgetId = 0;
    var widgetIdToCallback = new Map();

    function createHCaptchaWidget(container, opts) {
        if (typeof container !== 'string') {
            if (!container.id) {
                container.id = "hcaptcha-container-" + Date.now();
            }
            container = container.id;
        }
        let callback = opts.callback;
        if (callback !== undefined && typeof callback === "function") {
            let key = "hcaptchaCallback" + Date.now();
            window[key] = callback;
            callback = key;
        }
        let widgetInfo = {
            captchaType: "hcaptcha",
            widgetId: nextWidgetId++,
            containerId: container,
            sitekey: opts.sitekey,
            callback: callback,
        };

        let iter = 0;
        const intId = setInterval(() => {
            if (++iter > 200) {
                clearInterval(intId);
            }
            if (window._mbRegisterCaptchaWidget) {
                clearInterval(intId);
                _mbRegisterCaptchaWidget(widgetInfo);
            }
        }, 500);
    }

    function getResponseValue(containerId) {
        if (containerId) {
            var containerEl = document.getElementById(containerId);
            if (containerEl) {
                var el = containerEl.querySelector('[name=h-captcha-response]');
                if (el) return el.value;
            }
        }
        var el = document.querySelector('[name=h-captcha-response]');
        return el ? el.value : '';
    }

    function invokeCallback(widgetId, token) {
        var info = widgetIdToCallback.get(widgetId);
        if (!info) return false;
        var callback = info.callback;
        if (typeof callback === 'function') {
            try { callback(token); return true; } catch (e) { return false; }
        }
        if (typeof window[callback] === 'function') {
            try { window[callback](token); return true; } catch (e) { return false; }
        }
        return false;
    }

    Object.defineProperty(window, 'hcaptcha', {
        configurable: true,
        enumerable: true,
        get() {
            return hCaptchaInstance;
        },
        set(value) {
            hCaptchaInstance = value;

            if (hCaptchaInstance && typeof hCaptchaInstance.render === 'function') {
                const originalRender = hCaptchaInstance.render;
                hCaptchaInstance.render = function (container, opts) {
                    createHCaptchaWidget(container, opts);
                    var realWidgetId = originalRender.call(this, container, opts);
                    var containerId = typeof container === 'string'
                        ? container
                        : (container && container.id ? container.id : null);
                    widgetIdToCallback.set(realWidgetId, {
                        callback: (opts && opts.callback != null) ? opts.callback : null,
                        containerId: containerId
                    });
                    return realWidgetId;
                };
            }

            if (hCaptchaInstance && typeof hCaptchaInstance.execute === 'function') {
                const originalExecute = hCaptchaInstance.execute;
                hCaptchaInstance.execute = function (widgetId, opts) {
                    var isAsync = !!(opts && opts.async);
                    var info = widgetIdToCallback.get(widgetId);
                    if (!info) {
                        return originalExecute.apply(this, arguments);
                    }
                    var token = getResponseValue(info.containerId);

                    function wrapToken(t) {
                        // hcaptcha.execute({async:true}) resolves with {response: token}
                        return isAsync ? { response: t } : t;
                    }

                    function fireCallback(t) {
                        if (!info.callback) return;
                        var cb = info.callback;
                        if (typeof cb === 'function') { try { cb(t); } catch (e) {} }
                        else if (typeof window[cb] === 'function') { try { window[cb](t); } catch (e) {} }
                    }

                    if (token) {
                        fireCallback(token);
                        return Promise.resolve(wrapToken(token));
                    }

                    // No pre-solved token — let native hCaptcha handle it first
                    // (covers invisible/passive captchas like Stripe Radar that auto-solve in the browser).
                    var nativeResult = originalExecute.apply(this, arguments);
                    if (nativeResult) {
                        // Native returned a Promise — it will resolve when hCaptcha solves passively.
                        return nativeResult;
                    }

                    // Native returned undefined (callback mode) — fall back to polling
                    // so our extension can still deliver the token via onSolved.
                    return new Promise(function (resolve) {
                        var attempts = 0;
                        var maxAttempts = 180; // up to 90 s
                        var poll = setInterval(function () {
                            attempts++;
                            var t = getResponseValue(info.containerId);
                            if (t) {
                                clearInterval(poll);
                                fireCallback(t);
                                resolve(wrapToken(t));
                            } else if (attempts >= maxAttempts) {
                                clearInterval(poll);
                                resolve(isAsync ? { response: undefined } : undefined);
                            }
                        }, 500);
                    });
                };
            }

            hCaptchaInstance.getResponse = getResponseValue;
            if (window.grecaptcha) {
                grecaptcha.getResponse = getResponseValue;
            }
        },
    });
})()