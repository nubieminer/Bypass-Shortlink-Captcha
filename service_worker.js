try {
    importScripts(
        '/common/config.js',
        '/common/api.js',
        '/background/background.js',
        '/content/captcha/normal/background.js'
    );
} catch (error) {
    console.error('Service Worker script loading failed:', error);
}

// ---- declarativeNetRequest: intercept shortlink requests before the server
// can reply with a 302 redirect. We redirect the main_frame request to our
// extension "gate" page which solves the shortlink via the API and then goes
// to the final URL. This is the only way to stop server-side redirects.
const SL_GATE_PATH = '/content/shortlink_gate.html';
const SL_RULE_BASE_ID = 9000;

function slParseHosts(value){
    if(!value){ return []; }
    return String(value).split(/[\s,]+/).map(function(h){
        return h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    }).filter(Boolean);
}

function slBuildRules(config){
    const extId = chrome.runtime.id;
    const hosts = [];
    slParseHosts(config.shortlinkDefaultHosts).forEach(function(h){ if(hosts.indexOf(h)<0) hosts.push(h); });
    slParseHosts(config.shortlinkHosts).forEach(function(h){ if(hosts.indexOf(h)<0) hosts.push(h); });
    const enabled = !!(config && config.isPluginEnabled && config.solveShortlink && config.apiKey);
    const rules = [];
    if(enabled){
        hosts.forEach(function(host, idx){
            const escaped = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            rules.push({
                id: SL_RULE_BASE_ID + idx,
                priority: 1,
                action: {
                    type: 'redirect',
                    // \1 = entire original URL; gate page reads it back
                    redirect: {
                        regexSubstitution: 'chrome-extension://' + extId + SL_GATE_PATH + '?orig=\\1'
                    }
                },
                condition: {
                    // shortlink URLs: scheme + host(+optional www)/path ; capture whole
                    regexFilter: '^(https?://(?:[^/]+\\.)?' + escaped + '/.+)$',
                    resourceTypes: ['main_frame']
                }
            });
        });
    }
    return rules;
}

let slDnrLock = false;
let slDnrPending = false;
function slUpdateRules(){
    if(!chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateDynamicRules){ return; }
    if(slDnrLock){ slDnrPending = true; return; }
    slDnrLock = true;
    slDnrPending = false;
    function done(){
        slDnrLock = false;
        if(slDnrPending){ slUpdateRules(); }
    }
    try{
        chrome.storage.local.get('config', function(result){
            const config = (result && result.config) || {};
            const addRules = slBuildRules(config);
            const idsToRemove = [];
            // remove our previous rules (ids >= base)
            chrome.declarativeNetRequest.getDynamicRules(function(existing){
                (existing || []).forEach(function(r){
                    if(r.id >= SL_RULE_BASE_ID){ idsToRemove.push(r.id); }
                });
                chrome.declarativeNetRequest.updateDynamicRules({
                    removeRuleIds: idsToRemove,
                    addRules: addRules
                }, function(){
                    if(chrome.runtime.lastError){
                        console.warn('[sl] dnr update error', chrome.runtime.lastError.message);
                    }
                    done();
                });
            });
        });
    }catch(e){
        done();
    }
}
slUpdateRules();
chrome.runtime.onInstalled.addListener(slUpdateRules);
chrome.runtime.onStartup && chrome.runtime.onStartup.addListener(slUpdateRules);
chrome.storage.onChanged.addListener(function(changes, area){
    if(area === 'local' && changes.config){ slUpdateRules(); }
});


setInterval(() => { 
    self.serviceWorker?.postMessage?.({ type: 'keepAlive' }); 
}, 20000);

const storageListener = (changes, area) => {
    if (area === 'local' && changes.config && Config?.invalidateCache) {
        Config.invalidateCache();
        const nextConfig = changes.config.newValue || {};
        const prevConfig = changes.config.oldValue || {};
        const nextRules = Array.isArray(nextConfig.siteScriptRules) ? nextConfig.siteScriptRules : [];
        const prevRules = Array.isArray(prevConfig.siteScriptRules) ? prevConfig.siteScriptRules : [];
        if (JSON.stringify(nextRules) !== JSON.stringify(prevRules)) {
            registerStoredScripts();
        }
    }
};
chrome.storage.onChanged.addListener(storageListener);

const SITE_SCRIPTS_DB = 'tertuyul_site_scripts';
const SITE_SCRIPTS_STORE = 'scripts';
let siteScriptsDbPromise = null;
const SITE_SCRIPT_PREFIX = 'mb-site-script-';

function openSiteScriptsDb() {
    if (!('indexedDB' in self)) {
        return Promise.reject(new Error('indexeddb_unavailable'));
    }
    if (siteScriptsDbPromise) {
        return siteScriptsDbPromise;
    }
    siteScriptsDbPromise = new Promise((resolve, reject) => {
        console.debug('[mb] openSiteScriptsDb');
        const request = indexedDB.open(SITE_SCRIPTS_DB, 1);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(SITE_SCRIPTS_STORE)) {
                db.createObjectStore(SITE_SCRIPTS_STORE, { keyPath: 'id' });
            }
        };
        request.onsuccess = () => {
            console.debug('[mb] openSiteScriptsDb success');
            resolve(request.result);
        };
        request.onerror = () => {
            console.warn('[mb] openSiteScriptsDb error', request.error);
            reject(request.error);
        };
    });
    return siteScriptsDbPromise;
}

function saveSiteScript(id, code, urls) {
    return openSiteScriptsDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(SITE_SCRIPTS_STORE, 'readwrite');
        const store = tx.objectStore(SITE_SCRIPTS_STORE);
        store.put({ id, code, urls, updatedAt: Date.now() });
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    }));
}

function getSiteScript(id) {
    return openSiteScriptsDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(SITE_SCRIPTS_STORE, 'readonly');
        const store = tx.objectStore(SITE_SCRIPTS_STORE);
        const req = store.get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
    }));
}

function deleteSiteScript(id) {
    return openSiteScriptsDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(SITE_SCRIPTS_STORE, 'readwrite');
        const store = tx.objectStore(SITE_SCRIPTS_STORE);
        store.delete(id);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
    }));
}
function listSiteScripts() {
    return openSiteScriptsDb().then(db => new Promise((resolve, reject) => {
        const tx = db.transaction(SITE_SCRIPTS_STORE, 'readonly');
        const store = tx.objectStore(SITE_SCRIPTS_STORE);
        const req = store.getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    }));
}
function normalizeUrlList(value) {
    if (Array.isArray(value)) { return value.filter(Boolean); }
    if (typeof value === 'string' && value.trim()) { return [value.trim()]; }
    return [];
}
function buildUserScriptCode(urls, code) {
    const urlList = normalizeUrlList(urls);
    const safeUrls = JSON.stringify(urlList);
    return `(function(){\n  try {\n    var __mbUrls = ${safeUrls};\n    if (__mbUrls.length && !__mbUrls.some(function(u){ return location.href.includes(u); })) { return; }\n${code}\n  } catch (e) {\n    console.warn('[mb] user script error', e);\n  }\n})();`;
}
function registerUserScriptPayload(payload) {
    return new Promise((resolve, reject) => {
        chrome.userScripts.register([payload], () => {
            const err = chrome.runtime.lastError;
            if (err) {
                reject(new Error(err.message || 'register_failed'));
            } else {
                resolve(true);
            }
        });
    });
}
function isDuplicateScriptError(error) {
    const msg = error && error.message ? error.message : String(error || '');
    return /duplicate script id/i.test(msg);
}
const registerLocks = new Map();
function registerUserScript(id, urls, code) {
    if (!chrome.userScripts || !chrome.userScripts.register) {
        return Promise.reject(new Error('userScripts_unavailable'));
    }
    const scriptId = `${SITE_SCRIPT_PREFIX}${id}`;
    if (registerLocks.has(scriptId)) {
        return registerLocks.get(scriptId);
    }
    const basePayload = {
        id: scriptId,
        matches: ['<all_urls>'],
        js: [{ code: buildUserScriptCode(urls, code) }],
        runAt: 'document_start'
    };
    const task = new Promise((resolve, reject) => {
        chrome.userScripts.unregister({ ids: [scriptId] }, () => {
            const preferred = { ...basePayload, world: 'MAIN' };
            registerUserScriptPayload(preferred)
                .then(() => resolve(true))
                .catch(error => {
                    if (isDuplicateScriptError(error)) {
                        return resolve(true);
                    }
                    console.warn('[mb] registerUserScript MAIN failed, retrying', error);
                    registerUserScriptPayload(basePayload)
                        .then(() => resolve(true))
                        .catch(err => {
                            if (isDuplicateScriptError(err)) {
                                return resolve(true);
                            }
                            reject(err);
                        });
                });
        });
    }).finally(() => {
        registerLocks.delete(scriptId);
    });
    registerLocks.set(scriptId, task);
    return task;
}
function unregisterUserScript(id) {
    if (!chrome.userScripts || !chrome.userScripts.unregister) {
        return Promise.resolve(true);
    }
    const scriptId = `${SITE_SCRIPT_PREFIX}${id}`;
    return new Promise(resolve => {
        chrome.userScripts.unregister({ ids: [scriptId] }, () => resolve(true));
    });
}
function registerStoredScripts() {
    if (!chrome.userScripts || !chrome.userScripts.register) {
        console.warn('[mb] userScripts API unavailable');
        return;
    }
    chrome.storage.local.get('config', result => {
        const rules = result && result.config && Array.isArray(result.config.siteScriptRules)
            ? result.config.siteScriptRules
            : [];
        const ruleIds = new Set(rules.map(rule => rule && rule.id).filter(Boolean));
        const cleanupRegisteredScripts = () => {
            if (!chrome.userScripts || !chrome.userScripts.getScripts) { return; }
            chrome.userScripts.getScripts({}, scripts => {
                const list = Array.isArray(scripts) ? scripts : [];
                const orphanIds = list
                    .map(s => s && s.id)
                    .filter(id => id && id.startsWith(SITE_SCRIPT_PREFIX))
                    .filter(id => !ruleIds.has(id.replace(SITE_SCRIPT_PREFIX, '')));
                if (!orphanIds.length) { return; }
                chrome.userScripts.unregister({ ids: orphanIds }, () => {
                    const err = chrome.runtime.lastError;
                    if (err) {
                        console.warn('[mb] cleanup registered scripts error', err.message || err);
                        return;
                    }
                    orphanIds.forEach(id => {
                        console.info('[mb] cleanup registered script removed', id);
                    });
                });
            });
        };
        const cleanupOrphanScripts = () => {
            listSiteScripts()
                .then(records => {
                    records.forEach(record => {
                        if (!record || !record.id) { return; }
                        if (!ruleIds.has(record.id)) {
                            unregisterUserScript(record.id)
                                .then(() => deleteSiteScript(record.id))
                                .then(() => {
                                    console.info('[mb] cleanup orphan script removed', record.id);
                                })
                                .catch(error => {
                                    console.warn('[mb] cleanup orphan script error', record.id, error);
                                });
                        }
                    });
                })
                .catch(error => {
                    console.warn('[mb] cleanup orphan scripts db error', error);
                });
        };
        const registerFromRecord = (record, fallbackUrls) => {
            if (!record || !record.id || !record.code) { return Promise.resolve(false); }
            const urls = normalizeUrlList(record.urls || record.url || fallbackUrls || []);
            if (!urls.length) { return Promise.resolve(false); }
            return registerUserScript(record.id, urls, record.code);
        };
        cleanupRegisteredScripts();
        cleanupOrphanScripts();
        if (rules.length) {
            rules.forEach(rule => {
                if (!rule || !rule.id) { return; }
                getSiteScript(rule.id)
                    .then(record => registerFromRecord(record, rule.urls || rule.url || []))
                    .then(ok => {
                        if (!ok) {
                            console.warn('[mb] registerStoredScripts skipped', rule.id);
                        }
                    })
                    .catch(error => {
                        console.warn('[mb] registerStoredScripts error', rule.id, error);
                    });
            });
            return;
        }
        // If no rules in config, remove all stored scripts.
        return;
    });
}
registerStoredScripts();
chrome.runtime.onInstalled.addListener(registerStoredScripts);
chrome.runtime.onStartup?.addListener?.(registerStoredScripts);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.action) {
        return;
    }
    try {
        if (message.action === 'siteScript.save') {
            saveSiteScript(message.id, message.code, message.urls)
                .then(() => registerUserScript(message.id, message.urls, message.code))
                .then(() => {
                    sendResponse({ ok: true });
                })
                .catch(error => {
                    sendResponse({ ok: false, error: error ? error.toString() : 'save_failed' });
                });
            return true;
        }
        if (message.action === 'siteScript.update') {
            getSiteScript(message.id)
                .then(record => {
                    if (!record || !record.code) {
                        throw new Error('script_missing');
                    }
                    return saveSiteScript(message.id, record.code, message.urls)
                        .then(() => registerUserScript(message.id, message.urls, record.code));
                })
                .then(() => {
                    sendResponse({ ok: true });
                })
                .catch(error => {
                    sendResponse({ ok: false, error: error ? error.toString() : 'update_failed' });
                });
            return true;
        }
        if (message.action === 'siteScript.delete') {
            unregisterUserScript(message.id)
                .then(() => deleteSiteScript(message.id))
                .then(() => {
                    sendResponse({ ok: true });
                })
                .catch(error => {
                    sendResponse({ ok: false, error: error ? error.toString() : 'delete_failed' });
                });
            return true;
        }
        if (message.action === 'siteScript.get') {
            getSiteScript(message.id)
                .then(record => {
                    if (!record) {
                        sendResponse({ ok: false, error: 'script_missing' });
                        return;
                    }
                    sendResponse({ ok: true, record });
                })
                .catch(error => {
                    sendResponse({ ok: false, error: error ? error.toString() : 'get_failed' });
                });
            return true;
        }
    } catch (error) {
        sendResponse({ ok: false, error: error ? error.toString() : 'unexpected_error' });
        return true;
    }
});