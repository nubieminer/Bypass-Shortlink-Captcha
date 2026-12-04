function parseEnterpriseDomainList(value){
    if(!value){return [];}
    return value
        .split(/[\n,]/)
        .map(item => item.trim().toLowerCase())
        .filter(Boolean);
}

function shouldUseEnterpriseHCaptcha(config, url){
    const list = parseEnterpriseDomainList(config.hcaptchaEnterpriseDomains);
    if(!list.length){return false;}
    const pageUrl = (url || "").toLowerCase();
    let host = "";
    try{
        host = new URL(url).hostname.toLowerCase();
    }catch(e){}
    return list.some(item => host === item || host.endsWith(`.${item}`) || pageUrl.includes(item));
}

CaptchaProcessors.register({
    captchaType: "hcaptcha",
    canBeProcessed: function(widget, config){
        if(!config.solveHCaptcha){return false;}
        if(!$(`#${widget.containerId}`).length){return false;}
        if(!widget.sitekey){return false;}
        return true;
    },
    attachButton: function(widget, config, button){
        let container = $(`#${widget.containerId}`);
        button.css({
            width: container.find('iframe').outerWidth() + "px"
        });
        container.append(button);
    },
    getParams: function(widget, config){
        let params = {
            url: location.href,
            sitekey: widget.sitekey,
        };
        if(shouldUseEnterpriseHCaptcha(config, location.href)){
            params.enterprise = "1";
            
            // Пытаемся получить rqdata из перехватчика
            try {
                if (typeof window._mbGetRqdata === 'function') {
                    const rqdata = window._mbGetRqdata();
                    if (rqdata !== null && rqdata !== undefined) {
                        params.data = rqdata;
                    }
                }
            } catch (e) {
                console.debug('[mb] hcaptcha processor: error getting rqdata', e);
            }
        }
        return params;
    },
    onSolved: function(widget, answer){
        let container = $(`#${widget.containerId}`);
        container.find("textarea").val(answer);
        container.find("iframe").attr("data-hcaptcha-response", answer);
    },
    getToken: function(widget){
        let val = $(`#${widget.containerId}`).find("textarea").val();
        return val || null;
    },
    getForm: function(widget){
        return $(`#${widget.containerId}`).closest("form");
    },
    getCallback: function(widget){
        return widget.callback;
    },
});