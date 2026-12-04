let lastContextMenuByTab = {};

function imageContextMenuAttachSourceHandler(info, tab){
    chrome.storage.local.get('imageManualShown', function(result){
        let frameId = typeof info.frameId === "number" ? info.frameId : 0;
        let cachedByTab = lastContextMenuByTab[tab.id] || {};
        let cached = cachedByTab[frameId] || null;
        let host = "";
        try {
            host = new URL(info.frameUrl || cached?.frameUrl || info.pageUrl).host;
        } catch (e) {
            host = new URL(info.pageUrl).host;
        }
        if (cached && cached.xpath) {
            saveElementPath(
                host,
                info.editable ? 'input' : 'image',
                cached.xpath
            );
            return;
        }
        chrome.tabs.sendMessage(tab.id, {
            command: "getContextMenuEl",
            showManual: result.imageManualShown ? false : true,
            element: info.editable ? 'input' : 'image',
        }, {frameId: frameId}, data => {
            if (!data || !data.xpath) { return; }
            saveElementPath(
                host,
                info.editable ? 'input' : 'image',
                data.xpath
            );
        });
    });
}
chrome.contextMenus.removeAll(function(){
    chrome.contextMenus.create({
        id: "markAsCaptchaSource",
        title: chrome.i18n.getMessage("markAsCaptchaSource") || "Mark As Captcha Source",
        contexts: ["image"],
    });
    chrome.contextMenus.create({
        id: "putCaptchaAnswerHere",
        title: chrome.i18n.getMessage("putCaptchaAnswerHere") || "Put Captcha Answer Here",
        contexts: ["editable"],
    });
});
chrome.contextMenus.onClicked.addListener(imageContextMenuAttachSourceHandler);
function saveElementPath(host, type, path){
    Config.get('normalSources').then(normalSources => {
        let source = null;
        normalSources.forEach(function(s){
            if (s.host == host) source = s;
        });
        if(!source){
            source = {host, image: '', input: ''};
            normalSources.push(source);
        }
        source[type] = path;
        Config.set({normalSources});
    });
}
function arrayBufferToBase64(buffer){
    let bytes = new Uint8Array(buffer);
    let chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
        let chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
}
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.command === 'storeContextMenuXpath' && sender.tab) {
        let tabId = sender.tab.id;
        let frameId = typeof sender.frameId === "number" ? sender.frameId : 0;
        if (!lastContextMenuByTab[tabId]) {
            lastContextMenuByTab[tabId] = {};
        }
        lastContextMenuByTab[tabId][frameId] = {
            xpath: message.xpath || "",
            frameUrl: message.frameUrl || sender.url || "",
            ts: Date.now(),
        };
        sendResponse({});
    }
    else if (message.command === 'fetchImageAsBase64' && message.img_src) {
        (async () => {
            try {
                let response = await fetch(message.img_src);
                if (!response.ok) {
                    throw new Error(`fetch failed: ${response.status}`);
                }
                let buffer = await response.arrayBuffer();
                let base64 = arrayBufferToBase64(buffer);
                sendResponse({ base64 });
            } catch (e) {
                sendResponse({ error: e && e.message ? e.message : String(e) });
            }
        })();
        return true;
    }
	else if(message.command === 'loadTaintedImageInBackgroundFrame'){
		if(typeof document !== 'undefined'){
			let iframe = document.createElement("iframe");
			iframe.src = message.img_src;
			iframe.width = "1px";
			iframe.height = "1px";
			iframe.name = message.img_src;
			document.body.appendChild(iframe);
			sendResponse({});
		}
	} 
	else{
		sendResponse(undefined);
	}
});