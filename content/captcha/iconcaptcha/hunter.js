function scrollIntoViewIfNeeded(el) {
    if (!el || typeof el.scrollIntoView !== 'function') return;
    const rect = el.getBoundingClientRect();
    const inView = rect.top >= 0 && rect.left >= 0 &&
        rect.bottom <= window.innerHeight && rect.right <= window.innerWidth;
    if (!inView) {
        el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
    }
}

function isVisible(selector) {
    const el = document.querySelector(selector);
    if (!el) return false;

    const style = getComputedStyle(el);
    if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        style.opacity === '0'
    ) {
        return false;
    }

    const rect = el.getBoundingClientRect();
    if (
        rect.width === 0 ||
        rect.height === 0 ||
        rect.bottom <= 0 ||
        rect.right <= 0 ||
        rect.top >= window.innerHeight ||
        rect.left >= window.innerWidth
    ) {
        return false;
    }

    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const topEl = document.elementFromPoint(x, y);

    return el === topEl || el.contains(topEl);
}

function isCanvasReady(canvas) {
    try {
        var context = canvas.getContext('2d', { willReadFrequently: true });
        var pixelBuffer = new Uint32Array(
            context.getImageData(0, 0, canvas.width, canvas.height).data.buffer
        );
        return pixelBuffer.some(color => color !== 0);
    } catch (e) {
        return false;
    }
}

// Ambil gambar original (tanpa force background putih)
function captureCanvasOriginal(canvas) {
    try {
        return canvas.toDataURL('image/png');
    } catch (e) {
        // fallback kalau gagal
        const tempCanvas = document.createElement('canvas');
        tempCanvas.width = canvas.width;
        tempCanvas.height = canvas.height;
        const tempContext = tempCanvas.getContext('2d');
        tempContext.drawImage(canvas, 0, 0);
        return tempCanvas.toDataURL('image/png');
    }
}

function getRegisteredWidget(captchaType, widgetId){
    return document.querySelector(`head > captcha-widgets > captcha-widget[data-captcha-type="${captchaType}"][data-widget-id="${widgetId}"]`);
}
function updateRegisteredWidget(widgetEl, widgetInfo){
    const prevAttempts = parseInt(widgetEl.dataset.attempts || '0', 10);
    const nextAttempts = Number.isNaN(prevAttempts) ? 1 : prevAttempts + 1;
    const wasExhausted = widgetEl.dataset.exhausted === "true";
    for(let k in widgetInfo){
        widgetEl.dataset[k] = widgetInfo[k];
    }
    widgetEl.dataset.attempts = nextAttempts;
    if (wasExhausted) {
        widgetEl.dataset.exhausted = "true";
    }
    widgetEl.dataset.reset = true;
    widgetEl.removeAttribute("data-loaded");
}
function registerOrUpdateWidget(widgetInfo){
    const existing = getRegisteredWidget(widgetInfo.captchaType, widgetInfo.widgetId);
    if(existing){
        if(existing.dataset.imageKey === widgetInfo.imageKey){return;}
        updateRegisteredWidget(existing, widgetInfo);
        return;
    }
    _mbRegisterCaptchaWidget(widgetInfo);
}
function hashString(value){
    if(!value){return "";}
    let hash = 0;
    for(let i = 0; i < value.length; i++){
        hash = ((hash << 5) - hash) + value.charCodeAt(i);
        hash |= 0;
    }
    return hash.toString(16);
}




(() => {
    timer = setInterval(async function () {
        if (window._mbRegisterCaptchaWidget) {
            var body = false;
            const modalBody = document.querySelector('.iconcaptcha-modal__body');
            if (modalBody) {
                scrollIntoViewIfNeeded(modalBody);
                if (isVisible('.iconcaptcha-modal__body')) {
                const widget = document.querySelector(".iconcaptcha-widget");
                if (widget) {
                    widget.classList.replace("iconcaptcha-theme-dark", "iconcaptcha-theme-light");
                    if (widget.dataset.theme === "dark") {
                        widget.dataset.theme = "light";
                    }
                }
                modalBody.click();
                }
            }
            if (isVisible('.iconcaptcha-modal__body')) {
                const canvas = document.querySelector(".iconcaptcha-modal__body canvas");
                if (isCanvasReady(canvas)) {
                    // Ambil gambar ORIGINAL (tidak force putih)
                    body = captureCanvasOriginal(canvas);
                }
            }
            if (body) {
                var container = document.querySelector(".iconcaptcha-widget").parentNode;
                if (container) scrollIntoViewIfNeeded(container);
                if (!container.id) {
                    container.id = "iconcaptcha-container-" + Date.now();
                }
                const imageKey = hashString(body);
                registerOrUpdateWidget({
                    captchaType: "iconcaptcha",
                    widgetId: 0,
                    body: body,
                    containerId: container.id,
                    callback: null,
                    imageKey: imageKey,
                    attempts: 0,
                    exhausted: false
                });
            }
        }
    }, 5000);
})();