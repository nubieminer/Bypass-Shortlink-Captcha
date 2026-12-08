var Config = {
    default: {
        configVersion: 18,
        isPluginEnabled: true,
        apiKey: null,
        email: null,
        autoSubmitForms: false,
        submitFormsDelay: 3,
        afterDecisionAntibot: true,
        refreshPage: true,
        deleteCoockie: false,
        oneCaptchaPerPage: false,
        solverPanelPinned: false,
		interceptorRecaptcha: true,
        solveNormal: true,
        solveRecaptchaV2: true,
        solveRecaptchaV3: true,
        solveHCaptcha: true,
        solveAntiBot: true,
        solveFaucetPay: true,
        solveUpside: true,
        solveTurnstile: true,
        solveCaptchaFox: true,
        solvepCaptcha: true,
        solveIconCaptcha: true,
        solveMcaptcha: true,
        solveNeCaptchav2: true,
        solveAdslab: true,
        solveSlider: true,
        solveGeetest: true,
        solveSmartCaptcha: true,
        solveAmazon: true,
        solveTencent: true,
        solveYidun: true,
        solveShortlink: true,
        shortlinkHosts: "",
        shortlinkDefaultHosts: "srnky.com, exe.io, oii.io, exeygo.com, cuty.io, fc-lc.xyz, ez4short.com, shrinkme.click, lnbzi.com, xut.io, ouo.io, aii.sh, shortox.com, clksz.com, link.adlink.click, adurl.io, linkforearn.com, ouo.press, mitly.us, tm-earn.com, droplink.co, horrorpay.online, bicolink.com, adrev.link, gplinks.co, shrinki.cc, xixwall.fun, cuttty.com",
        shortlinkRedirectDelay: 60,
        blackListUrls: "b.stripecdn.com",
        hcaptchaEnterpriseDomains: "discord.com,steampowered.com,riotgames.com,elevenlabs.io,fazenda.gov.br,api.stripe.com",
        proxy: "",
        windowConfigName: "TertuyulConfig",
        normalSources: [
			{
			  "host": "smartcaptcha.cloud.yandex.ru",
			  "image": "//div[contains(@class,'AdvancedCaptcha-View')]//img",
			  "input": "//div[contains(@class,'AdvancedCaptcha-FormField')]//input"
			},
			{
				"host": "free-litecoin.com",
				"image": "/HTML[1]/BODY[1]/DIV[2]/DIV[1]/DIV[1]/DIV[3]/FORM[1]/DIV[5]/IMG[1]",
				"input": "/HTML[1]/BODY[1]/DIV[2]/DIV[1]/DIV[1]/DIV[3]/FORM[1]/DIV[5]/INPUT[1]"
			}
		],
        autoSubmitRules: [],
        defaultTimeoutToken: 300,
		defaultTimeout: 30,
        attemptsLimit: 5,
        siteRules: [],
        siteScriptRules: []
    },

    _cache: null,
    _cacheValid: false,

    get: async function(key) {
        const config = await this.getAll();
        return config[key];
    },

    getAll: function() {
        if (this._cacheValid && this._cache !== null) {
            return Promise.resolve(this._cache);
        }

        return new Promise((resolve, reject) => {
            chrome.storage.local.get('config', (result) => {
                const mergedConfig = this.joinObjects(this.default, result.config || {});
                const normalizedConfig = this.normalizeConfig(mergedConfig);
                const storedVersion = (result.config && result.config.configVersion) || 0;
                if (storedVersion !== this.default.configVersion) {
                    chrome.storage.local.set({ config: normalizedConfig }, () => {
                        this._cache = normalizedConfig;
                        this._cacheValid = true;
                        resolve(normalizedConfig);
                    });
                    return;
                }
                this._cache = normalizedConfig;
                this._cacheValid = true;
                resolve(normalizedConfig);
            });
        });
    },

    set: function(newData) {
        return new Promise((resolve, reject) => {
            this.getAll()
                .then(data => {
                    const updatedConfig = this.normalizeConfig(this.joinObjects(data, newData));
                    chrome.storage.local.set({ config: updatedConfig }, () => {
                        this._cache = updatedConfig;
                        this._cacheValid = true;
                        resolve(updatedConfig);
                    });
                });
        });
    },
    reset: function(preserveKeys) {
        return new Promise((resolve) => {
            this.getAll().then(current => {
                const fresh = this.normalizeConfig(this.default);
                const keys = Array.isArray(preserveKeys) ? preserveKeys : [];
                keys.forEach(key => {
                    if (Object.prototype.hasOwnProperty.call(current, key)) {
                        fresh[key] = current[key];
                    }
                });
                chrome.storage.local.set({ config: fresh }, () => {
                    this._cache = fresh;
                    this._cacheValid = true;
                    resolve(fresh);
                });
            });
        });
    },

    joinObjects: function(obj1, obj2) {
        return { ...obj1, ...obj2 };
    },
    normalizeConfig: function(config) {
        const normalized = {};
        Object.keys(this.default).forEach(key => {
            const value = config && Object.prototype.hasOwnProperty.call(config, key)
                ? config[key]
                : this.default[key];
            if (key === 'windowConfigName' && (!value || !String(value).trim())) {
                normalized[key] = this.default[key];
                return;
            }
            normalized[key] = value;
        });
        normalized.configVersion = this.default.configVersion;
        normalized.shortlinkDefaultHosts = this.mergeShortlinkDefaults(normalized.shortlinkDefaultHosts);
        return normalized;
    },
    mergeShortlinkDefaults: function(value) {
        const merged = [];
        const push = function(v) {
            String(v || '').split(/[\s,]+/).forEach(function(h) {
                h = h.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
                if (h && merged.indexOf(h) < 0) { merged.push(h); }
            });
        };
        push(this.default.shortlinkDefaultHosts);
        push(value);
        return merged.join(', ');
    },

    invalidateCache: function() {
        this._cacheValid = false;
        this._cache = null;
    }
};

