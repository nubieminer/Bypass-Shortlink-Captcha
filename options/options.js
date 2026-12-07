Config.getAll().then(config => {
    var form = $("#config-form");
    form.find("input[name=api_key]").val(config.api_key);
    for(let key in config){
        let el = $("[name=" + key + "]");
        let val = config[key];
        if(!el.length){continue;}
        if(el.is("[type=text]") || el.is("textarea")){
            el.val(val);
        }
        if(el.is("select")){
            el.val(val);
        }
        if(el.is("[type=checkbox]")){
            el.prop("checked", val);
        }
        el.closest(".custom-select").find(".custom-select-value").text(val);
    }
    // Capture the real API key, then show a masked value in the field.
    realApiKey = config.apiKey || "";
    apiKeyEdited = false;
    apiKeyRevealed = false;
    renderApiKeyField();
    $('[name="blackListUrls"]').attr('placeholder', chrome.i18n.getMessage('blackListDomain'));
    $('[name="hcaptchaEnterpriseDomains"]').attr('placeholder', chrome.i18n.getMessage('hcaptchaEnterpriseDomainsPlaceholder'));
    $('[name="windowConfigName"]').attr('placeholder', chrome.i18n.getMessage('windowConfigNamePlaceholder'));
    // Render fixed shortlink default hosts (read-only, cannot be removed)
    (function(){
        var fixed = (Config.default && Config.default.shortlinkDefaultHosts) || "";
        var hosts = String(fixed).split(/[\s,]+/).map(function(h){return h.trim();}).filter(Boolean);
        var html = hosts.map(function(h){ return '<span class="shortlink-host-chip">'+h+'</span>'; }).join('');
        $('[data-shortlink-default-hosts]').html(html || '-');
    })();
    const proxyFields = parseProxy(config.proxy);
    $('[name="proxyType"]').val(proxyFields.type);
    $('[name="proxyHost"]').val(proxyFields.host);
    $('[name="proxyPort"]').val(proxyFields.port);
    $('[name="proxyLogin"]').val(proxyFields.login);
    $('[name="proxyPassword"]').val(proxyFields.password);
    
    $(".container").attr("style", "");
});

$("#config-form").on("keyup change", "input,select,textarea", function(){
    if($(this).data("proxyField")) {
        updateProxyConfig();
        return;
    }
    let key = $(this).attr("name");
    let value = $(this).val();
    if($(this).is("[type=checkbox]")){
        value = $(this).is(":checked");
    }
    let dataType = $(this).attr("data-type");
    if(dataType == 'int'){
        value = parseInt(value) || 0;
    }
    if(dataType == 'float'){
        value = parseFloat(value) || 0.0;
    }
    
    let config = {};
    config[key] = value;
    Config.set(config);
});
function parseProxy(proxy){
    if(!proxy){return {type: "http", host: "", port: "", login: "", password: ""};}
    const match = proxy.match(/^(https?|socks4|socks5):\/\/(?:(.*?):(.*?)@)?([^:/]+):(\d+)$/i);
    if(!match){
        return {type: "http", host: "", port: "", login: "", password: ""};
    }
    return {
        type: match[1].toLowerCase(),
        login: match[2] || "",
        password: match[3] || "",
        host: match[4] || "",
        port: match[5] || "",
    };
}
function buildProxy(){
    const type = $('[name="proxyType"]').val() || "http";
    const host = ($('[name="proxyHost"]').val() || "").trim();
    const port = ($('[name="proxyPort"]').val() || "").trim();
    const login = ($('[name="proxyLogin"]').val() || "").trim();
    const password = ($('[name="proxyPassword"]').val() || "").trim();
    if(!host || !port){return "";}
    const auth = (login || password) ? `${login}:${password}@` : "";
    return `${type}://${auth}${host}:${port}`;
}
function updateProxyConfig(){
    const proxy = buildProxy();
    Config.set({ proxy });
}

var connectBtn = $("#connect");

// ---- API key masking (so it isn't exposed in screenshots/recordings) ----
var realApiKey = "";
var apiKeyRevealed = false;
var apiKeyEdited = false;
function maskKey(key){
    if(!key){ return ""; }
    key = String(key);
    if(key.length <= 8){ return "•".repeat(key.length); }
    var head = key.slice(0, 4);
    var tail = key.slice(-4);
    return head + "•".repeat(Math.max(4, key.length - 8)) + tail;
}
function renderApiKeyField(){
    var el = $("input[name=apiKey]");
    if(!el.length){ return; }
    if(apiKeyRevealed || apiKeyEdited){
        el.val(realApiKey);
        el.attr("type", "text");
    }else{
        el.val(maskKey(realApiKey));
        el.attr("type", "text");
    }
    el.attr("data-masked", (!apiKeyRevealed && !apiKeyEdited) ? "1" : "0");
}
$(document).on("click", "#apikey-eye", function(e){
    e.preventDefault();
    apiKeyRevealed = !apiKeyRevealed;
    if(apiKeyRevealed){ apiKeyEdited = false; }
    renderApiKeyField();
    $(this).toggleClass("active", apiKeyRevealed);
});
$(document).on("click", "#apikey-copy", function(e){
    e.preventDefault();
    var val = apiKeyEdited ? $("input[name=apiKey]").val() : realApiKey;
    if(!val){ return; }
    try{ navigator.clipboard.writeText(val); }catch(err){}
    $(this).addClass("copied");
    setTimeout(function(){ $("#apikey-copy").removeClass("copied"); }, 1200);
});
// when the user types, treat the typed value as the real key (unmasked editing)
$(document).on("input", "input[name=apiKey]", function(){
    apiKeyEdited = true;
    apiKeyRevealed = true;
    realApiKey = $(this).val();
    $(this).attr("data-masked", "0");
});

connectBtn.click(function(e){
    e.preventDefault();
    connectBtn.attr("data-text", connectBtn.text());
    connectBtn.html(`<img src="/assets/images/loader.gif">`);
    var fieldVal = $("input[name=apiKey]").val();
    // use the real key, not the masked display
    var apiKey = (apiKeyEdited || apiKeyRevealed) ? fieldVal : (realApiKey || fieldVal);
    background.postMessage({action: "login", apiKey});
});
var background = chrome.runtime.connect({name: "popup"});
background.onMessage.addListener(function(msg){
    if(msg.action == "login"){
        if(msg.error === undefined){
            alert(chrome.i18n.getMessage("accountSuccessfullyConnected"));
        } 
        else{
            alert(msg.error);
        }
        connectBtn.text(connectBtn.attr("data-text"));
    }
});
$(".custom-select-label").click(function(e){
    let p = $(this).parent();
    $(".custom-select").not($(this).parent()[0]).removeClass("open");
    p.toggleClass("open");
});
$(".custom-select-dropdown-field button").click(function(e){
    e.preventDefault();
    let p = $(this).closest(".custom-select");
    let v = $(this).parent().find("input").val();
    p.find(".custom-select-value").text(v);
    p.removeClass("open");
});
$(".custom-select-dropdown-value").click(function(){
    $(this).parent().find("input").val($(this).attr("data-value")).change();
    $(this).parent().find("button").click();
});
$(".reset-settings").click(function(e){
    e.preventDefault();
    if(!confirm(chrome.i18n.getMessage('resetSettingsConfirm'))){return;}
    Config.reset(['apiKey', 'email']).then(() => {
        alert(chrome.i18n.getMessage('resetSettingsDone'));
        location.reload();
    });
});
const SITE_RULE_METHODS = [
    { key: "solveHCaptcha", label: "hCaptcha" },
    { key: "solveRecaptchaV2", label: "reCaptcha V2" },
    { key: "solveRecaptchaV3", label: "reCaptcha V3" },
    { key: "solveTurnstile", label: "Turnstile" },
    { key: "solveGeetest", label: "Geetest v3/v4" },
    { key: "solveSmartCaptcha", label: "SmartCaptcha" },
    { key: "solveAmazon", label: "Amazon" },
    { key: "solveTencent", label: "Tencent" },
    { key: "solveYidun", label: "Yidun" },
    { key: "solveCaptchaFox", label: "CaptchaFox" },
    { key: "solveAntiBot", label: "AntiBot" },
    { key: "solveIconCaptcha", label: "IconCaptcha" },
    { key: "solveMcaptcha", label: "Mcaptchav7" },
    { key: "solveNeCaptchav2", label: "NeCaptchaV2" },
    { key: "solveAdslab", label: "AdsLab Image" },
    { key: "solveSlider", label: "Slider" },
    { key: "solvepCaptcha", label: "pCaptcha" },
    { key: "solveNormal", label: chrome.i18n.getMessage("images") || "Images" },
    { key: "solveFaucetPay", label: "FaucetPay" },
    { key: "solveUpside", label: "Upside-Down" },
];
function parseUrlList(value){
    if(!value){return [];}
    return value
        .split(',')
        .map(item => item.trim())
        .filter(Boolean);
}
function formatUrlList(list){
    if(!Array.isArray(list)){return '';}
    return list.filter(Boolean).join(', ');
}
function displaySiteRules(){
    Config.get('siteRules').then(rules => {
        let rows = '';
        rules = Array.isArray(rules) ? rules : [];
        rules.forEach(function(rule, i){
            const methods = Array.isArray(rule.methods) ? rule.methods : [];
            const urls = Array.isArray(rule.urls)
                ? rule.urls
                : (rule.url ? [rule.url] : []);
            const methodLabels = methods
                .map(m => SITE_RULE_METHODS.find(x => x.key === m)?.label || m)
                .join(', ');
            rows += `
                <tr data-index="${i}">
                    <td style="text-align: left">${formatUrlList(urls)}</td>
                    <td style="text-align: left">${methodLabels || "-"}</td>
                    <td>
                        <button class="edit-site-rule">${chrome.i18n.getMessage('edit')}</button>
                        <button class="delete-site-rule">${chrome.i18n.getMessage('delete')}</button>
                    </td>
                </tr>
            `;
        });
        $('#site-rules .content').html(`
            <table class="config">
                <tbody>
                    ${rows}
                    <tr${rules.length ? ' class="d-none"' : ''}>
                        <td colspan="3">${chrome.i18n.getMessage('autoSubmitNoRules')}</td>
                    </tr>
                </tbody>
            </table>
        `);
    });
}
displaySiteRules();
$('#site-rules').on('click', '.new-site-rule', function(e){
    e.preventDefault();
    if($('#site-rules .rule-form').length){
        return alert(chrome.i18n.getMessage('siteRulesAlertFormOpened'));
    }
    $('#site-rules .content table tbody tr.d-none').addClass('d-none');
    const methods = SITE_RULE_METHODS.map(m => m.key);
    $('#site-rules .content table tbody').prepend(renderSiteRuleForm({
        index: -1,
        urls: [],
        methods
    }));
});
function renderSiteRuleForm(rule){
    const methods = Array.isArray(rule.methods) ? rule.methods : [];
    const urls = Array.isArray(rule.urls)
        ? rule.urls
        : (rule.url ? [rule.url] : []);
    const chips = methods.map(m => {
        const label = SITE_RULE_METHODS.find(x => x.key === m)?.label || m;
        return `
            <span class="method-chip" data-method="${m}">
                ${label}
                <button type="button" class="remove-method" title="remove">Ã—</button>
            </span>
        `;
    }).join('');
    return `
        <tr class="rule-form">
            <td colspan="3" class="site-rule-form">
                <input type="hidden" name="index" value="${rule.index}">
                <input type="hidden" name="methods" value="${methods.join(',')}">
                <input type="text" name="url" placeholder="${chrome.i18n.getMessage('siteRulesUrlPlaceholder')}" value="${formatUrlList(urls)}">
                <div class="method-chips">
                    ${chips}
                </div>
                <div class="site-rules-actions">
                    <button class="default-btn save-site-rule">${chrome.i18n.getMessage('save')}</button>
                    <button class="default-btn cancel-site-rule">${chrome.i18n.getMessage('cancel')}</button>
                </div>
            </td>
        </tr>
    `;
}
function parseMethodsValue(value){
    if(!value){return [];}
    return value.split(',').map(v => v.trim()).filter(Boolean);
}
$('#site-rules').on('click', '.remove-method', function(e){
    e.preventDefault();
    const chip = $(this).closest('.method-chip');
    const method = chip.attr('data-method');
    const form = chip.closest('.rule-form');
    chip.remove();
    const current = parseMethodsValue(form.find('input[name="methods"]').val());
    const next = current.filter(m => m !== method);
    form.find('input[name="methods"]').val(next.join(','));
});
$('#site-rules').on('click', '.save-site-rule', function(e){
    e.preventDefault();
    const form = $(this).closest('.rule-form');
    const index = parseInt(form.find('input[name="index"]').val(), 10);
    const urls = parseUrlList(form.find('input[name="url"]').val());
    const methods = parseMethodsValue(form.find('input[name="methods"]').val());
    if(!urls.length){
        return alert(chrome.i18n.getMessage('siteRulesAlertUrlRequired'));
    }
    if(!methods.length){
        return alert(chrome.i18n.getMessage('siteRulesAlertMethodsRequired'));
    }
    Config.get('siteRules').then(rules => {
        rules = Array.isArray(rules) ? rules : [];
        const rule = { urls, methods };
        if(index === -1){
            rules.unshift(rule);
        }else{
            rules[index] = rule;
        }
        Config.set({siteRules: rules}).then(displaySiteRules);
    });
});
$('#site-rules').on('click', '.cancel-site-rule', function(e){
    e.preventDefault();
    displaySiteRules();
});
$('#site-rules').on('click', '.edit-site-rule', function(e){
    e.preventDefault();
    const index = parseInt($(this).closest('tr').attr('data-index'), 10);
    const row = $(this).closest('tr');
    if($('#site-rules .rule-form').length){
        return alert(chrome.i18n.getMessage('siteRulesAlertFormOpened'));
    }
    Config.get('siteRules').then(rules => {
        rules = Array.isArray(rules) ? rules : [];
        const rule = rules[index];
        if(!rule){return;}
        row.replaceWith(renderSiteRuleForm({
            index,
            urls: Array.isArray(rule.urls) ? rule.urls : (rule.url ? [rule.url] : []),
            methods: Array.isArray(rule.methods) ? rule.methods : []
        }));
    });
});
$('#site-rules').on('click', '.delete-site-rule', function(e){
    e.preventDefault();
    const index = parseInt($(this).closest('tr').attr('data-index'), 10);
    const urlText = $(this).closest('tr').children().first().text();
    if(!confirm(chrome.i18n.getMessage('siteRulesConfirmDelete') + ' "' + urlText + '"?')){return;}
    Config.get('siteRules').then(rules => {
        rules = Array.isArray(rules) ? rules : [];
        const next = rules.filter((_, i) => i !== index);
        Config.set({siteRules: next}).then(displaySiteRules);
    });
});
function createScriptRuleId(){
    if (crypto && crypto.randomUUID) {
        return crypto.randomUUID();
    }
    return `rule-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function sendSiteScriptMessage(action, payload, callback){
    chrome.runtime.sendMessage({action, ...payload}, response => {
        const lastError = chrome.runtime.lastError;
        if (lastError) {
            if (callback) {
                callback({ ok: false, error: lastError.message || 'message_failed' });
            }
            return;
        }
        if (callback) {
            callback(response);
        }
    });
}
function isUserScriptsAvailable(){
    return !!(chrome.userScripts && (chrome.userScripts.register || chrome.userScripts.getScripts));
}
function shouldAlertUserScriptsUnavailable(response){
    if (!response || response.ok) { return false; }
    const error = (response.error || '').toString().toLowerCase();
    return /user.?scripts|allow user scripts|not allowed|permission/.test(error);
}
function displayScriptRules(){
    Config.get('siteScriptRules').then(rules => {
        let rows = '';
        rules = Array.isArray(rules) ? rules : [];
        rules.forEach(function(rule, i){
            const urls = Array.isArray(rule.urls)
                ? rule.urls
                : (rule.url ? [rule.url] : []);
            rows += `
                <tr data-index="${i}">
                    <td style="text-align: left">${formatUrlList(urls)}</td>
                    <td style="text-align: left">${rule.filename || '-'}</td>
                    <td>
                        <button class="edit-script-rule">${chrome.i18n.getMessage('edit')}</button>
                        <button class="edit-script-code">${chrome.i18n.getMessage('scriptRulesEditCode')}</button>
                        <button class="delete-script-rule">${chrome.i18n.getMessage('delete')}</button>
                    </td>
                </tr>
            `;
        });
        $('#script-rules .content').html(`
            <table class="config">
                <tbody>
                    ${rows}
                    <tr${rules.length ? ' class="d-none"' : ''}>
                        <td colspan="3">${chrome.i18n.getMessage('autoSubmitNoRules')}</td>
                    </tr>
                </tbody>
            </table>
        `);
    });
}
displayScriptRules();
const scriptEditor = {
    id: null,
    urls: [],
    filename: '',
    editor: null
};
function ensureCodeMirror(){
    if(scriptEditor.editor || !window.CodeMirror){return;}
    const textarea = document.querySelector('.script-editor-textarea');
    if(!textarea){return;}
    scriptEditor.editor = CodeMirror.fromTextArea(textarea, {
        lineNumbers: true,
        mode: 'javascript',
        theme: 'eclipse',
        indentUnit: 2,
        tabSize: 2,
        lineWrapping: true,
        matchBrackets: true,
        autoCloseBrackets: true,
        smartIndent: true
    });
}
function getEditorValue(){
    if(scriptEditor.editor){return scriptEditor.editor.getValue();}
    return $('#script-editor-modal').find('.script-editor-textarea').val() || '';
}
function setEditorValue(value){
    if(scriptEditor.editor){
        scriptEditor.editor.setValue(value || '');
        scriptEditor.editor.refresh();
        return;
    }
    $('#script-editor-modal').find('.script-editor-textarea').val(value || '');
}
function getSiteScriptFromDb(id){
    return new Promise(resolve => {
        if (!('indexedDB' in window)) {
            resolve(null);
            return;
        }
        const request = indexedDB.open('tertuyul_site_scripts', 1);
        request.onerror = () => resolve(null);
        request.onupgradeneeded = () => resolve(null);
        request.onsuccess = () => {
            const db = request.result;
            const tx = db.transaction('scripts', 'readonly');
            const store = tx.objectStore('scripts');
            const getReq = store.get(id);
            getReq.onsuccess = () => resolve(getReq.result || null);
            getReq.onerror = () => resolve(null);
        };
    });
}
function verifySiteScriptSaved(id, code){
    return getSiteScriptFromDb(id).then(record => {
        if (!record || typeof record.code !== 'string') { return false; }
        return record.code === code;
    });
}
function basicSyntaxCheck(code){
    const stack = [];
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;
    let inLineComment = false;
    let inBlockComment = false;
    for(let i = 0; i < code.length; i++){
        const ch = code[i];
        const next = code[i + 1];
        if(inLineComment){
            if(ch === '\n'){ inLineComment = false; }
            continue;
        }
        if(inBlockComment){
            if(ch === '*' && next === '/'){ inBlockComment = false; i++; }
            continue;
        }
        if(!inSingle && !inDouble && !inBacktick){
            if(ch === '/' && next === '/'){ inLineComment = true; i++; continue; }
            if(ch === '/' && next === '*'){ inBlockComment = true; i++; continue; }
        }
        if(!inDouble && !inBacktick && ch === "'" && code[i - 1] !== '\\'){
            inSingle = !inSingle;
            continue;
        }
        if(!inSingle && !inBacktick && ch === '"' && code[i - 1] !== '\\'){
            inDouble = !inDouble;
            continue;
        }
        if(!inSingle && !inDouble && ch === '`' && code[i - 1] !== '\\'){
            inBacktick = !inBacktick;
            continue;
        }
        if(inSingle || inDouble || inBacktick){ continue; }
        if(ch === '(' || ch === '{' || ch === '['){
            stack.push(ch);
        }else if(ch === ')' || ch === '}' || ch === ']'){
            const last = stack.pop();
            if(!last){ return { ok: false, error: chrome.i18n.getMessage('scriptEditorValidateFail') }; }
            if((last === '(' && ch !== ')') || (last === '{' && ch !== '}') || (last === '[' && ch !== ']')){
                return { ok: false, error: chrome.i18n.getMessage('scriptEditorValidateFail') };
            }
        }
    }
    if(inSingle || inDouble || inBacktick || inBlockComment){
        return { ok: false, error: chrome.i18n.getMessage('scriptEditorValidateFail') };
    }
    if(stack.length){ return { ok: false, error: chrome.i18n.getMessage('scriptEditorValidateFail') }; }
    return { ok: true };
}
function openScriptEditor(rule, code, errorText){
    scriptEditor.id = rule.id;
    scriptEditor.urls = Array.isArray(rule.urls) ? rule.urls : (rule.url ? [rule.url] : []);
    scriptEditor.filename = rule.filename || '';
    const modal = $('#script-editor-modal');
    modal.find('.script-editor-urls').text(formatUrlList(scriptEditor.urls) || '-');
    modal.find('.script-editor-file').text(scriptEditor.filename || '-');
    const errorEl = modal.find('.script-editor-error');
    errorEl.removeClass('ok').text(errorText || '');
    modal.addClass('open');
    ensureCodeMirror();
    setEditorValue(code || '');
    if(scriptEditor.editor){
        setTimeout(() => scriptEditor.editor.refresh(), 0);
    }
}
function closeScriptEditor(){
    const modal = $('#script-editor-modal');
    modal.removeClass('open');
    scriptEditor.id = null;
    scriptEditor.urls = [];
    scriptEditor.filename = '';
}
$('#script-editor-modal').on('click', '.modal-close, .script-editor-cancel', function(){
    closeScriptEditor();
});
$('#script-editor-modal').on('click', function(e){
    if($(e.target).is('#script-editor-modal')){
        closeScriptEditor();
    }
});
$('#script-editor-modal').on('keydown', '.script-editor-textarea', function(e){
    if(!scriptEditor.editor && e.key === 'Tab'){
        e.preventDefault();
        const el = e.target;
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const value = el.value;
        el.value = value.substring(0, start) + '  ' + value.substring(end);
        el.selectionStart = el.selectionEnd = start + 2;
    }
});
$('#script-editor-modal').on('click', '.script-editor-validate', function(){
    const modal = $('#script-editor-modal');
    const code = getEditorValue();
    const errorEl = modal.find('.script-editor-error');
    const result = basicSyntaxCheck(code);
    if(result.ok){
        errorEl.addClass('ok').text(chrome.i18n.getMessage('scriptEditorValidateOk'));
        return;
    }
    errorEl.removeClass('ok').text(chrome.i18n.getMessage('scriptEditorValidateFail'));
});
$('#script-editor-modal').on('click', '.script-editor-save', function(){
    if(!scriptEditor.id){return;}
    const modal = $('#script-editor-modal');
    const code = getEditorValue();
    const errorEl = modal.find('.script-editor-error');
    errorEl.removeClass('ok').text('');
    sendSiteScriptMessage('siteScript.save', { id: scriptEditor.id, code, urls: scriptEditor.urls }, response => {
        if (response && response.ok){
            errorEl.addClass('ok').text(chrome.i18n.getMessage('scriptEditorSaved'));
            return;
        }
        if (!response) {
            verifySiteScriptSaved(scriptEditor.id, code).then(saved => {
                if (saved) {
                    errorEl.addClass('ok').text(chrome.i18n.getMessage('scriptEditorSaved'));
                } else {
                    errorEl.removeClass('ok').text(chrome.i18n.getMessage('scriptEditorSaveError'));
                }
            });
            return;
        }
        errorEl.removeClass('ok').text(chrome.i18n.getMessage('scriptEditorSaveError'));
    });
});
$('#script-rules').on('click', '.new-script-rule', function(e){
    e.preventDefault();
    if($('#script-rules .rule-form').length){
        return alert(chrome.i18n.getMessage('scriptRulesAlertFormOpened'));
    }
    const tbody = $('#script-rules .content table tbody');
    tbody.find('tr.d-none').addClass('d-none');
    tbody.prepend(renderScriptRuleForm({
        index: -1,
        id: '',
        urls: [],
        filename: '',
        size: 0
    }));
});
function renderScriptRuleForm(rule){
    const urls = Array.isArray(rule.urls)
        ? rule.urls
        : (rule.url ? [rule.url] : []);
    const fileHint = rule.filename
        ? `<div class="file-hint">${chrome.i18n.getMessage('scriptRulesFileHint')} ${rule.filename}</div>`
        : '';
    return `
        <tr class="rule-form">
            <td colspan="3" class="site-rule-form">
                <input type="hidden" name="index" value="${rule.index}">
                <input type="hidden" name="id" value="${rule.id}">
                <input type="hidden" name="filename" value="${rule.filename}">
                <input type="hidden" name="size" value="${rule.size}">
                <input type="text" name="url" style="margin-bottom: 8px;" placeholder="${chrome.i18n.getMessage('scriptRulesUrlPlaceholder')}" value="${formatUrlList(urls)}">
                <div class="file-row">
                    <span class="file-label">${chrome.i18n.getMessage('scriptRulesFile')}</span>
                    <input type="file" name="scriptFile" accept=".js">
                </div>
                ${fileHint}
                <div class="site-rules-actions">
                    <button class="default-btn save-script-rule">${chrome.i18n.getMessage('save')}</button>
                    <button class="default-btn cancel-script-rule">${chrome.i18n.getMessage('cancel')}</button>
                </div>
            </td>
        </tr>
    `;
}
$('#script-rules').on('click', '.save-script-rule', function(e){
    e.preventDefault();
    const form = $(this).closest('tr');
    const index = parseInt(form.find('input[name=index]').val(), 10);
    const id = form.find('input[name=id]').val();
    const urls = parseUrlList(form.find('input[name=url]').val());
    const existingFilename = form.find('input[name=filename]').val();
    const existingSize = parseInt(form.find('input[name=size]').val(), 10) || 0;
    const fileInput = form.find('input[name="scriptFile"]')[0];
    const file = fileInput ? fileInput.files[0] : null;
    if(!urls.length){
        return alert(chrome.i18n.getMessage('scriptRulesAlertUrlRequired'));
    }
    if(!file && !id){
        return alert(chrome.i18n.getMessage('scriptRulesAlertFileRequired'));
    }
    let warnedUserScripts = false;
    if(file && !isUserScriptsAvailable()){
        warnedUserScripts = true;
        alert(chrome.i18n.getMessage('scriptRulesAlertUserScripts'));
    }
    const ruleId = id || createScriptRuleId();
    const meta = {
        id: ruleId,
        urls,
        filename: file ? file.name : existingFilename,
        size: file ? file.size : existingSize,
        updatedAt: Date.now()
    };
    const persistMeta = () => {
        Config.get('siteScriptRules').then(rules => {
            rules = Array.isArray(rules) ? rules : [];
            if(index === -1){
                rules.unshift(meta);
            }else{
                rules[index] = meta;
            }
            Config.set({siteScriptRules: rules}).then(displayScriptRules);
        });
    };
    if(file){
        const reader = new FileReader();
        reader.onload = () => {
            const code = reader.result || '';
            persistMeta();
            sendSiteScriptMessage('siteScript.save', { id: ruleId, code, urls }, response => {
                if (response && response.ok) {
                    return;
                }
                if(!warnedUserScripts && shouldAlertUserScriptsUnavailable(response)){
                    warnedUserScripts = true;
                    alert(chrome.i18n.getMessage('scriptRulesAlertUserScripts'));
                }
                const details = response && response.error ? ` (${response.error})` : '';
                console.warn('[mb] scriptRules save failed' + details);
                verifySiteScriptSaved(ruleId, code).then(saved => {
                    if (!saved) {
                        alert(chrome.i18n.getMessage('scriptRulesAlertSaveFailed'));
                    }
                });
            });
        };
        reader.readAsText(file);
    } else {
        persistMeta();
        sendSiteScriptMessage('siteScript.update', { id: ruleId, urls }, response => {
            if (response && response.ok) {
                return;
            }
            if(!warnedUserScripts && shouldAlertUserScriptsUnavailable(response)){
                warnedUserScripts = true;
                alert(chrome.i18n.getMessage('scriptRulesAlertUserScripts'));
            }
            const details = response && response.error ? ` (${response.error})` : '';
            console.warn('[mb] scriptRules update failed' + details);
        });
    }
});
$('#script-rules').on('click', '.cancel-script-rule', function(e){
    e.preventDefault();
    displayScriptRules();
});
$('#script-rules').on('click', '.edit-script-rule', function(e){
    e.preventDefault();
    const index = parseInt($(this).closest('tr').attr('data-index'), 10);
    const row = $(this).closest('tr');
    if($('#script-rules .rule-form').length){
        return alert(chrome.i18n.getMessage('scriptRulesAlertFormOpened'));
    }
    Config.get('siteScriptRules').then(rules => {
        rules = Array.isArray(rules) ? rules : [];
        const rule = rules[index];
        if(!rule){return;}
        row.replaceWith(renderScriptRuleForm({
            index,
            id: rule.id,
            urls: Array.isArray(rule.urls) ? rule.urls : (rule.url ? [rule.url] : []),
            filename: rule.filename || '',
            size: rule.size || 0
        }));
    });
});
$('#script-rules').on('click', '.edit-script-code', function(e){
    e.preventDefault();
    const index = parseInt($(this).closest('tr').attr('data-index'), 10);
    Config.get('siteScriptRules').then(rules => {
        rules = Array.isArray(rules) ? rules : [];
        const rule = rules[index];
        if(!rule || !rule.id){
            return alert(chrome.i18n.getMessage('scriptEditorLoadError'));
        }
        sendSiteScriptMessage('siteScript.get', { id: rule.id }, response => {
            if(response && response.ok && response.record){
                openScriptEditor(rule, response.record.code || '');
                return;
            }
            getSiteScriptFromDb(rule.id).then(record => {
                if(record && record.code){
                    openScriptEditor(rule, record.code || '');
                    return;
                }
                openScriptEditor(rule, '', chrome.i18n.getMessage('scriptEditorLoadError'));
            });
        });
    });
});
$('#script-rules').on('click', '.delete-script-rule', function(e){
    e.preventDefault();
    const index = parseInt($(this).closest('tr').attr('data-index'), 10);
    const urlText = $(this).closest('tr').children().first().text();
    if(!confirm(chrome.i18n.getMessage('scriptRulesConfirmDelete') + ' "' + urlText + '"?')){return;}
    Config.get('siteScriptRules').then(rules => {
        rules = Array.isArray(rules) ? rules : [];
        const rule = rules[index];
        if(rule && rule.id){
            sendSiteScriptMessage('siteScript.delete', { id: rule.id }, () => {
                const next = rules.filter((_, i) => i !== index);
                Config.set({siteScriptRules: next}).then(displayScriptRules);
            });
        } else {
            const next = rules.filter((_, i) => i !== index);
            Config.set({siteScriptRules: next}).then(displayScriptRules);
        }
    });
});
$(document).ready(function() {
    $('#general-settings-section .section-toggle').on('click', function() {
        $('#general-settings-section').toggleClass('collapsed');
    });
    $('#detailed-settings-section .section-toggle').on('click', function() {
        $('#detailed-settings-section').toggleClass('collapsed');
    });
    $('#shortlink-settings-section .section-toggle').on('click', function() {
        $('#shortlink-settings-section').toggleClass('collapsed');
    });
    $('#detailed-settings-section').on('click', '.detail-section', function(e) {
        if ($(e.target).closest('.detail-section-content').length) {
            return;
        }
        $(this).toggleClass('collapsed');
    });
});

