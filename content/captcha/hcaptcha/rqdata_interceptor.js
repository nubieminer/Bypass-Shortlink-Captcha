(function() {
    'use strict';
    
    if (typeof window === 'undefined') {
        return;
    }
    
    const INIT_FLAG = '__mb_rqdata_interceptor_init__';
    if (window[INIT_FLAG]) {
        return;
    }
    window[INIT_FLAG] = true;
    
    const rqdataStorage = new Map();
    
    let cachedEnterpriseDomains = [];
    
    function initEnterpriseDomains() {
        try {
            const scripts = document.getElementsByTagName('script');
            for (let i = 0; i < scripts.length; i++) {
                const script = scripts[i];
                if (script.src && script.src.includes('rqdata_interceptor.js')) {
                    const domainsAttr = script.getAttribute('data-enterprise-domains');
                    if (domainsAttr) {
                        cachedEnterpriseDomains = parseEnterpriseDomainList(domainsAttr);
                        return;
                    }
                }
            }
        } catch (e) {}
        
        try {
            if (window._mbEnterpriseDomains) {
                cachedEnterpriseDomains = parseEnterpriseDomainList(window._mbEnterpriseDomains);
                return;
            }
        } catch (e) {}
        
        try {
            if (typeof Config !== 'undefined' && typeof Config.getAll === 'function') {
                Config.getAll().then(config => {
                    cachedEnterpriseDomains = parseEnterpriseDomainList(config.hcaptchaEnterpriseDomains || '');
                }).catch(() => {});
            }
        } catch (e) {}
    }
    
    initEnterpriseDomains();
    
    function getEnterpriseDomains() {
        return Promise.resolve(cachedEnterpriseDomains);
    }
    
    function parseEnterpriseDomainList(value) {
        if (!value) return [];
        return value
            .split(/[\n,]/)
            .map(item => item.trim().toLowerCase())
            .filter(Boolean);
    }
    
    function isCurrentPageEnterprise() {
        try {
            const currentHost = window.location.hostname.toLowerCase();
            const domains = cachedEnterpriseDomains;
            
            if (domains.length === 0) {
                initEnterpriseDomains();
                if (cachedEnterpriseDomains.length === 0) {
                    return false;
                }
            }
            
            return domains.some(domain => {
                return currentHost === domain || 
                       currentHost.endsWith('.' + domain) ||
                       window.location.href.toLowerCase().includes(domain);
            });
        } catch (e) {
            return false;
        }
    }
    
    async function isEnterpriseDomain(url) {
        try {
            if (isCurrentPageEnterprise()) {
                return true;
            }
            
            const urlObj = new URL(url, window.location.href);
            const hostname = urlObj.hostname.toLowerCase();
            const domains = await getEnterpriseDomains();
            
            return domains.some(domain => {
                return hostname === domain || 
                       hostname.endsWith('.' + domain) ||
                       url.toLowerCase().includes(domain);
            });
        } catch (e) {
            return false;
        }
    }
    
    function extractRqdata(data, url) {
        if (!data || typeof data !== 'object') {
            return null;
        }
        
        if (data.rqdata !== undefined && data.rqdata !== null && data.rqdata !== '') {
            return data.rqdata;
        }
        
        if (data.h_captcha && data.h_captcha.data !== undefined && data.h_captcha.data !== null && data.h_captcha.data !== '') {
            return data.h_captcha.data;
        }
        
        if (data.captcha && data.captcha.hcaptcha && data.captcha.hcaptcha.data !== undefined && data.captcha.hcaptcha.data !== null && data.captcha.hcaptcha.data !== '') {
            return data.captcha.hcaptcha.data;
        }
        
        for (let key in data) {
            if (key.toLowerCase().includes('rqdata')) {
                const value = data[key];
                if (value !== undefined && value !== null && value !== '') {
                    return value;
                }
            }
        }
        
        for (let key in data) {
            if (data[key] && typeof data[key] === 'object' && !Array.isArray(data[key])) {
                const nested = extractRqdata(data[key], url);
                if (nested !== null) {
                    return nested;
                }
            }
        }
        
        return null;
    }
    
    function saveRqdata(url, rqdata) {
        try {
            const urlObj = new URL(url, window.location.href);
            const hostname = urlObj.hostname.toLowerCase();
            
            if (rqdata !== null && rqdata !== undefined) {
                rqdataStorage.set(hostname, {
                    value: rqdata,
                    timestamp: Date.now(),
                    url: url
                });
                
                const maxAge = 5 * 60 * 1000;
                for (let [domain, data] of rqdataStorage.entries()) {
                    if (Date.now() - data.timestamp > maxAge) {
                        rqdataStorage.delete(domain);
                    }
                }
            }
        } catch (e) {}
    }
    
    function getRqdata() {
        try {
            const hostname = window.location.hostname.toLowerCase();
            const stored = rqdataStorage.get(hostname);
            
            if (stored && Date.now() - stored.timestamp < 5 * 60 * 1000) {
                return stored.value;
            }
            
            return null;
        } catch (e) {
            return null;
        }
    }
    
    window._mbGetRqdata = getRqdata;
    
    function updateRqdataStorage() {
        try {
            if (typeof sessionStorage === 'undefined' || sessionStorage === null) {
                return;
            }
            
            const rqdata = getRqdata();
            if (rqdata !== null && rqdata !== undefined) {
                sessionStorage.setItem('_mb_rqdata', JSON.stringify({
                    value: rqdata,
                    timestamp: Date.now()
                }));
            }
        } catch (e) {
        }
    }
    
    const originalSaveRqdata = saveRqdata;
    saveRqdata = function(url, rqdata) {
        originalSaveRqdata(url, rqdata);
        updateRqdataStorage();
    };
    
    setInterval(updateRqdataStorage, 2000);
    
    window.addEventListener('message', function(event) {
        if (event.data && event.data.source === 'tertuyulContentScript' && event.data.type === 'getRqdata') {
            const rqdata = getRqdata();
            window.postMessage({
                source: 'tertuyulPageScript',
                type: 'rqdataResponse',
                rqdata: rqdata
            }, '*');
        }
    });
    
    
    if (typeof fetch !== 'undefined') {
        const originalFetch = window.fetch;
        window.fetch = async function(...args) {
            const response = await originalFetch.apply(this, args);
            
            const clonedResponse = response.clone();
            
            const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
            
            const shouldIntercept = url ? await isEnterpriseDomain(url) : isCurrentPageEnterprise();
            
            if (shouldIntercept && url) {
                const contentType = response.headers.get('content-type') || '';
                const isJson = contentType.includes('application/json') || contentType.includes('text/json');
                
                if (isJson) {
                    clonedResponse.json().then(data => {
                        const rqdata = extractRqdata(data, url);
                        if (rqdata !== null) {
                            saveRqdata(url, rqdata);
                        }
                    }).catch(e => {
                        clonedResponse.text().then(text => {
                            try {
                                const data = JSON.parse(text);
                                const rqdata = extractRqdata(data, url);
                                if (rqdata !== null) {
                                    saveRqdata(url, rqdata);
                                }
                            } catch (parseError) {
                            }
                        }).catch(() => {});
                    });
                } else {
                    clonedResponse.text().then(text => {
                        if (text && text.trim().startsWith('{')) {
                            try {
                                const data = JSON.parse(text);
                                const rqdata = extractRqdata(data, url);
                                if (rqdata !== null) {
                                    saveRqdata(url, rqdata);
                                }
                            } catch (e) {}
                        }
                    }).catch(() => {});
                }
            }
            
            return response;
        };
    }
    
    if (typeof XMLHttpRequest !== 'undefined') {
        const originalOpen = XMLHttpRequest.prototype.open;
        const originalSend = XMLHttpRequest.prototype.send;
        
        XMLHttpRequest.prototype.open = function(method, url, ...rest) {
            this._mbXhrUrl = url;
            this._mbXhrMethod = method;
            return originalOpen.apply(this, [method, url, ...rest]);
        };
        
        XMLHttpRequest.prototype.send = function(...args) {
            const xhr = this;
            const url = xhr._mbXhrUrl || '';
            
            if (url) {
                xhr.addEventListener('loadend', function() {
                    if (xhr.readyState === 4) {
                        isEnterpriseDomain(url).then(shouldIntercept => {
                            if (!shouldIntercept) {
                                return;
                            }
                            try {
                                const responseText = xhr.responseText;
                                if (responseText && responseText.trim()) {
                                    const data = JSON.parse(responseText);
                                    const rqdata = extractRqdata(data, url);
                                    if (rqdata !== null) {
                                        saveRqdata(url, rqdata);
                                    }
                                }
                            } catch (e) {
                            }
                        }).catch(() => {});
                    }
                });
            }
            
            return originalSend.apply(this, args);
        };
    }
})();
