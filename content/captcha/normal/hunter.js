let normalHunterInterval = setInterval(function() {
    Config.getAll().then(config => {
        let host = "";
        let referrerHost = "";
        try {
            host = new URL(location.href).host;
        } catch (e) {
            host = "";
        }
        try {
            referrerHost = document.referrer ? new URL(document.referrer).host : "";
        } catch (e) {
            referrerHost = "";
        }
        let source = null;
        let sourceElements = null;
        config.normalSources.forEach(s => {
            let imgEl = getElementByXpath(s.image);
            let inputEl = getElementByXpath(s.input);
            if (
                (s.host == host || (referrerHost && s.host == referrerHost)) &&
                s.image.length &&
                s.input.length &&
                imgEl &&
                inputEl
            ) {
                source = s;
                sourceElements = {
                    img: imgEl,
                    input: inputEl
                };
            }
        });
        let isSmartCaptchaHost = (host === "smartcaptcha.cloud.yandex.ru" || referrerHost === "smartcaptcha.cloud.yandex.ru");
        if (isSmartCaptchaHost) {
            let smartEls = findSmartCaptchaElements();
            if (smartEls) {
                getNormalCaptchaWidgetInfoFromElements(smartEls.img, smartEls.input, function(widgetInfo) {
                    registerOrUpdateWidget(widgetInfo);
                });
                return;
            }
        }
        if (!source) {
            return;
        }
        if (sourceElements) {
            getNormalCaptchaWidgetInfoFromElements(sourceElements.img, sourceElements.input, function(widgetInfo) {
                registerOrUpdateWidget(widgetInfo);
            });
            return;
        }
        getNormalCaptchaWidgetInfo(source, function(widgetInfo) {
            registerOrUpdateWidget(widgetInfo);
        });
    }).catch(e => {
        clearInterval(normalHunterInterval);
    });
}, 2000);
let getRegisteredWidget = function(captchaType, widgetId) {
    return document.querySelector(`head > captcha-widgets > captcha-widget[data-captcha-type="${captchaType}"][data-widget-id="${widgetId}"]`);
};
let updateRegisteredWidget = function(widgetEl, widgetInfo) {
    const prevAttempts = parseInt(widgetEl.dataset.attempts || '0', 10);
    const nextAttempts = Number.isNaN(prevAttempts) ? 1 : prevAttempts + 1;
    const wasExhausted = widgetEl.dataset.exhausted === "true";
    for (let k in widgetInfo) {
        widgetEl.dataset[k] = widgetInfo[k];
    }
    widgetEl.dataset.attempts = nextAttempts;
    if (wasExhausted) {
        widgetEl.dataset.exhausted = "true";
    }
    widgetEl.dataset.reset = true;
    widgetEl.removeAttribute("data-loaded");
};
let registerOrUpdateWidget = function(widgetInfo) {
    let existing = getRegisteredWidget(widgetInfo.captchaType, widgetInfo.widgetId);
    if (existing) {
        if (existing.dataset.imageKey === widgetInfo.imageKey) {
            return;
        }
        updateRegisteredWidget(existing, widgetInfo);
        return;
    }
    _mbRegisterCaptchaWidget(widgetInfo);
};
let hashString = function(value) {
    if (!value) {
        return "";
    }
    let hash = 0;
    for (let i = 0; i < value.length; i++) {
        hash = ((hash << 5) - hash) + value.charCodeAt(i);
        hash |= 0;
    }
    return hash.toString(16);
};
let getElementByXpath = function(path) {
    return document.evaluate(path, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
};
let findSmartCaptchaElements = function() {
    let img = document.querySelector(".AdvancedCaptcha-View img");
    let input = document.querySelector(".AdvancedCaptcha-FormField input");
    if (!img || !input) {
        return null;
    }
    return {
        img,
        input
    };
};
let getNormalCaptchaWidgetInfo = function(source, callback) {
    let img = getElementByXpath(source.image);
    let input = getElementByXpath(source.input);
    let form = input.closest('form');
    if (!canStartImageRead(img)) {
        return;
    }
    img.setAttribute('image-reader', Date.now().toString());
    let done = false;
    let timeout = setTimeout(function() {
        if (!done) {
            img.removeAttribute('image-reader');
        }
    }, 12000);
    ImageReader.getBase64(img, function(imgBase64) {
        done = true;
        clearTimeout(timeout);
        if (!imgBase64) {
            img.removeAttribute('image-reader');
            return;
        }
        if (!img.id) {
            img.id = "normal-captcha-" + Date.now();
        }
        if (!input.id) {
            input.id = "normal-captcha-answer-" + Date.now();
        }
        if (form && !form.id) {
            form.id = "normal-captcha-container-" + Date.now();
        }
        img.removeAttribute('image-reader');
        let imageKey = hashString(imgBase64);
        callback({
            captchaType: "normal",
            widgetId: 0,
            imageId: img.id,
            inputId: input.id,
            containerId: form ? form.id : undefined,
            base64: imgBase64,
            imageKey: imageKey,
            attempts: 0,
            exhausted: false
        });
    });
};
let getNormalCaptchaWidgetInfoFromElements = function(img, input, callback) {
    let form = input.closest('form');
    if (!canStartImageRead(img)) {
        return;
    }
    img.setAttribute('image-reader', Date.now().toString());
    let done = false;
    let timeout = setTimeout(function() {
        if (!done) {
            img.removeAttribute('image-reader');
        }
    }, 12000);
    ImageReader.getBase64(img, function(imgBase64) {
        done = true;
        clearTimeout(timeout);
        if (!imgBase64) {
            img.removeAttribute('image-reader');
            return;
        }
        if (!img.id) {
            img.id = "normal-captcha-" + Date.now();
        }
        if (!input.id) {
            input.id = "normal-captcha-answer-" + Date.now();
        }
        if (form && !form.id) {
            form.id = "normal-captcha-container-" + Date.now();
        }
        img.removeAttribute('image-reader');
        let imageKey = hashString(imgBase64);
        callback({
            captchaType: "normal",
            widgetId: 0,
            imageId: img.id,
            inputId: input.id,
            containerId: form ? form.id : undefined,
            base64: imgBase64,
            imageKey: imageKey,
            attempts: 0,
            exhausted: false
        });
    });
};
let canStartImageRead = function(img) {
    let flag = img.getAttribute('image-reader');
    if (!flag) {
        return true;
    }
    if (flag === 'in-progress') {
        return false;
    }
    let ts = parseInt(flag, 10);
    if (!Number.isNaN(ts) && (Date.now() - ts) > 15000) {
        return true;
    }
    return false;
};
const ImageReader = {
    getBase64: function(img, callback) {
        let done = false;
        let finish = function(base64) {
            if (done) {
                return;
            }
            done = true;
            callback(base64);
        };
        if (img.src.indexOf("data:image/") == -1) {
            this.getBase64ViaBackgroundFetch(img, finish, () => {
                try {
                    this.getBase64ViaCanvas(img, finish);
                } catch (e) {
                    this.getBase64FromTaintedImage(img, finish);
                }
            });
        } else {
            this.getBase64FromSrc(img, finish);
        }
    },
    getBase64FromSrc: function(img, callback) {
        let imgBase64 = decodeURI(img.src).replace(/\s+/g, "");
        callback(this.removeDataPrefix(imgBase64));
    },
    getBase64ViaBackgroundFetch: function(img, callback, onError) {
        try {
            chrome.runtime.sendMessage({
                command: "fetchImageAsBase64",
                img_src: img.src
            }, function(response) {
                if (response && response.base64) {
                    callback(response.base64);
                } else if (onError) {
                    onError(response && response.error ? response.error : "no_response");
                }
            });
        } catch (e) {
            if (onError) {
                onError(e);
            }
        }
    },
    getBase64ViaCanvas: function(img, callback) {
        let canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        let context = canvas.getContext('2d');
        context.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight);
        let imgBase64 = canvas.toDataURL("image/png")
        callback(this.removeDataPrefix(imgBase64));
    },
    getBase64FromTaintedImage: function(img, callback) {
        chrome.runtime.sendMessage({
            command: "loadTaintedImageInBackgroundFrame",
            img_src: img.src
        }, function(response) {
            if (response === undefined) {
                let iframe = document.createElement("iframe");
                iframe.src = img.src;
                iframe.width = "1px";
                iframe.height = "1px";
                iframe.name = img.src;
                document.body.appendChild(iframe);
            }
        });
        let interval = setInterval(function() {
            chrome.storage.local.get('taintedImageBase64', function(storage) {
                if (storage.taintedImageBase64) {
                    callback(storage.taintedImageBase64);
                    clearInterval(interval);
                    chrome.storage.local.remove('taintedImageBase64');
                }
            });
        }, 200);
    },
    removeDataPrefix: function(base64image) {
        return base64image.replace(/^data:image\/(png|jpg|jpeg|pjpeg|gif|bmp|pict|tiff);base64,/i, "");
    },
};
$(document).ready(function() {
    if (window.top != window.self && document.body && document.body.children.length == 1 && document.getElementsByTagName("img").length == 1) {
        let img = document.getElementsByTagName("img")[0];
        if (img.src != window.location.href) {
            return;
        }
        let onloadCallback = function() {
            ImageReader.getBase64(this, imgBase64 => {
                chrome.storage.local.set({
                    taintedImageBase64: imgBase64
                });
            });
        }
        if (img.complete) {
            onloadCallback.call(img);
        } else {
            img.onload = onloadCallback;
        }
    }
});