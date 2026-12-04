function scrollIntoViewIfNeeded(el) {
	if (!el || typeof el.scrollIntoView !== 'function') return;
	const rect = el.getBoundingClientRect();
	const inView = rect.top >= 0 && rect.left >= 0 &&
		rect.bottom <= window.innerHeight && rect.right <= window.innerWidth;
	if (!inView) {
		el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
	}
}

function isVisible(sel){
	var e = document.querySelector(sel);
	return !! e && ( e.offsetWidth || e.offsetHeight || e.getClientRects().length );
}
(() => {
    setInterval(async function(){
        if (window._mbRegisterCaptchaWidget){
            if(_mbIsCaptchaWidgetRegistered("upside", 0)) {return;}
			const checkBoxEl = document.querySelector('.check-box');
			if(checkBoxEl){
				scrollIntoViewIfNeeded(checkBoxEl);
				if(isVisible('.check-box')){
					checkBoxEl.click();
				}
			}
			const checkbox = document.getElementById('captcha-checkbox');
			if (checkbox && !checkbox.checked) {
				scrollIntoViewIfNeeded(checkbox);
				checkbox.click();
			}
			
			const captchaImage = document.querySelector('img#captchaImage') || 
								document.querySelector('img.captcha-image') || 
								document.querySelector('.captcha-show img') ||
								document.querySelector('#rscaptcha_img');
			
			const body = captchaImage?.src;
			if(body){
				const container = captchaImage.parentNode?.parentNode || captchaImage.parentNode;
				if (container) scrollIntoViewIfNeeded(container);
				if(!container.id){
					container.id = "upside-container-" + Date.now();
				}
                _mbRegisterCaptchaWidget({
					captchaType: "upside",
					widgetId: 0,
					body: body,
					containerId: container.id,
					callback: null,
				});
			}
        }
    }, 2000);
})()