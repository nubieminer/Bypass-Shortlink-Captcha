CaptchaProcessors.register({
    captchaType: "upside",
    canBeProcessed: function(widget, config){
        if(!config.solveUpside){return false;}
        if(!$(`#${widget.containerId}`).length){return false;}
        return true;
    },
    attachButton: function(widget, config, button) {
        let container = $(`#${widget.containerId}`);
        button.css({
            width: container.find('iframe').outerWidth() + "px"
        });
		container.append(button);
    },
    getParams: function(widget, config){
        // Sesuai API:
        // key        = API key (otomatis dari config)
        // body       = gambar captcha
        // method     = "upside"
        return {
            body: widget.body,
            method: "upside"
        };
    },
    onSolved: function(widget, answer){
		function getOffset(el) {
			const rect = el.getBoundingClientRect();
			return {
				left: rect.left,
				top: rect.top
			};
		}
		function _Event(type, clientX, clientY){
			let evt = new MouseEvent(type, {
				isTrusted: true,
				clientX: clientX,
				clientY: clientY,
				bubbles: true,
				cancelable: true,
				view: window

			});
			return evt;
		}
		function _Pointer(type, clientX, clientY){
			let evt = new PointerEvent(type, {
				isTrusted: true,
				clientX: clientX,
				clientY: clientY,
				bubbles: true,
				cancelable: true,
				view: window

			});
			return evt;
		}

		// Response format dari solver: x=123,y=456
		let x = 0, y = 0;
		const match = answer.match(/x\s*=\s*(\d+)\s*,\s*y\s*=\s*(\d+)/i);
		if (match) {
			x = Number(match[1]);
			y = Number(match[2]);
		} else {
			// fallback kalau masih format lama "x:y" atau "x,y"
			const parts = answer.split(/[:,]/);
			x = Number(parts[0]) || 0;
			y = Number(parts[1]) || 0;
		}

		var canvas_icons = document.querySelector('canvas') || document.querySelector('img.captcha-image') || document.querySelector('.captcha-show img') || document.querySelector('#rscaptcha_img');
		var offset = getOffset(canvas_icons);
		canvas_icons.focus();
		x = x + offset.left;
		y = y + offset.top;
		canvas_icons.dispatchEvent(_Event("mousedown", x, y));
		canvas_icons.dispatchEvent(_Event("mouseup", x, y));
		canvas_icons.dispatchEvent(_Pointer("click", x, y));
    },
    getForm: function(widget){
        return false;
    },
    getCallback: function(widget){
        return null;
    },
});