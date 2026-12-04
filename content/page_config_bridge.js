(function(){
    "use strict";
    if(window.__mbConfigBridgeInstalled){return;}
    window.__mbConfigBridgeInstalled = true;

    const SOURCE = "tertuyulExt";
    const TARGET = "tertuyulPage";
    let suppressChanges = false;
    let configTarget = null;
    let configProxy = null;
    let configName = "tertuyulConfig";

    function createProxy(target){
        configTarget = target;
        configProxy = new Proxy(target, {
            set(obj, prop, value){
                if(prop === "captchaState"){
                    obj[prop] = value;
                    return true;
                }
                obj[prop] = value;
                if(!suppressChanges){
                    window.postMessage({
                        source: TARGET,
                        type: "mbConfigSet",
                        key: prop,
                        value: value
                    }, "*");
                }
                return true;
            }
        });
        return configProxy;
    }

    function applyUpdate(payload){
        if(!payload){return;}
        const nextName = (payload.globalVariable || configName || "").trim();
        if(nextName){
            if(configName && configName !== nextName){
                try{ delete window[configName]; }catch(e){}
            }
            configName = nextName;
        }
        if(!configTarget){
            createProxy({ ...payload });
        }else{
            suppressChanges = true;
            Object.keys(payload).forEach(function(key){
                configTarget[key] = payload[key];
            });
            suppressChanges = false;
        }
        if(configName){
            window[configName] = configProxy;
        }
    }

    function updateCaptchaState(payload){
        if(!configName){return;}
        if(!configTarget){
            createProxy({});
        }
        if(!configTarget.captchaState){
            configTarget.captchaState = [];
        }
        const entry = {
            type: payload.captchaType,
            widgetId: payload.widgetId,
            state: payload.state,
            message: payload.message,
            frameUrl: payload.frameUrl || "",
            updatedAt: Date.now()
        };
        const list = Array.isArray(configTarget.captchaState)
            ? configTarget.captchaState
            : [];
        const idx = list.findIndex(item =>
            item && item.type === entry.type && item.widgetId === entry.widgetId
        );
        if(idx >= 0){
            list[idx] = entry;
        }else{
            list.push(entry);
        }
        configTarget.captchaState = list;
        window[configName] = configProxy;
        try{
            const evt = new CustomEvent("mbCaptchaState", { detail: entry });
            window.dispatchEvent(evt);
        }catch(e){}
    }

    function relayCaptchaState(payload){
        if(window.top && window.top !== window){
            window.top.postMessage({ source: SOURCE, type: "mbCaptchaState", payload }, "*");
            return;
        }
        updateCaptchaState(payload);
    }

    function removeConfig(payload){
        const name = (payload && payload.globalVariable) ? payload.globalVariable : configName;
        if(name){
            try{ delete window[name]; }catch(e){}
        }
        configTarget = null;
        configProxy = null;
    }

    window.addEventListener("message", function(event){
        const data = event.data || {};
        if(data.source !== SOURCE){return;}
        if(data.type === "mbConfigInit" || data.type === "mbConfigUpdate"){
            applyUpdate(data.payload || {});
        }
        if(data.type === "mbConfigRemove"){
            removeConfig(data.payload || {});
        }
        if(data.type === "mbCaptchaState"){
            relayCaptchaState(data.payload || {});
        }
    });
})();
