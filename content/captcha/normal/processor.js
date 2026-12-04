let smartcaptchaType = function(input, value, done){
    if (!input) {
        if (done) { done(); }
        return;
    }
    input.focus();
    let nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        "value"
    )?.set;
    let current = "";
    let i = 0;
    let typeNext = function(){
        if (i >= value.length) {
            input.dispatchEvent(new Event('change', { bubbles: true }));
            input.dispatchEvent(new Event('blur', { bubbles: true }));
            if (done) { setTimeout(done, 800); }
            return;
        }
        let ch = value[i++];
        current += ch;
        if (nativeSetter) {
            nativeSetter.call(input, current);
        } else {
            input.value = current;
        }
        input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ch }));
        input.dispatchEvent(new InputEvent('input', {
            bubbles: true,
            data: ch,
            inputType: 'insertText'
        }));
        input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: ch }));
        setTimeout(typeNext, 80);
    };
    typeNext();
};
let smartcaptchaSubmit = function(){
    let submitButton = document.querySelector('[data-testid="submit"].CaptchaButton');
    if (!submitButton || submitButton.getAttribute("aria-busy") === "true") { return; }
    submitButton.focus();
    let rect = submitButton.getBoundingClientRect();
    let clientX = rect.left + rect.width / 2;
    let clientY = rect.top + rect.height / 2;
    let _Event = (type) => new MouseEvent(type, {
        clientX,
        clientY,
        bubbles: true,
        cancelable: true,
        view: window
    });
    let _Pointer = (type) => new PointerEvent(type, {
        clientX,
        clientY,
        bubbles: true,
        cancelable: true,
        view: window
    });
    submitButton.dispatchEvent(_Pointer("pointerdown"));
    submitButton.dispatchEvent(_Event("mousedown"));
    setTimeout(() => {
        submitButton.dispatchEvent(_Pointer("pointerup"));
        submitButton.dispatchEvent(_Event("mouseup"));
        submitButton.dispatchEvent(_Event("click"));
    }, 60);
};

CaptchaProcessors.register({
    captchaType: "normal",
    canBeProcessed: function(widget, config){
        if(!(config.solveNormal || config.solveSmartCaptcha)){return false;}
        return true;
    },
    attachButton: function(widget, config, button){
        $(`#${widget.inputId}`).after(button);
    },
    getParams: function(widget, config){
        return {
            body: widget.base64,
        };
    },
    onSolved: function(widget, answer){
        let input = document.getElementById(widget.inputId);
        if (location.host === "smartcaptcha.cloud.yandex.ru") {
            smartcaptchaType(input, answer, smartcaptchaSubmit);
            return;
        }
        input.value = answer;
        input.dispatchEvent(new Event('input', {
            bubbles: true,
            data: answer,
        }));
    },
    getForm: function(widget){
        return $(`#${widget.inputId}`).closest("form");
    },
    getCallback: function(widget){
        return null;
    },
});