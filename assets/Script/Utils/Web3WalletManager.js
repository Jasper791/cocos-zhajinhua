/**
 * Web3WalletManager - 钱包连接与签名工具（JS 版本，兼容 Cocos Creator 2.x）
 * 支持 MetaMask / TrustWallet / TokenPocket / Coinbase / Binance / OKX / MathWallet / Bitget / App 注入钱包
 * -------------------------------------------------------
 * 调用链路：
 *   connectWallet()      : eth_requestAccounts 获取用户地址
 *   signChallenge(msg)   : personal_sign 对消息签名
 *   accountsChanged 事件 : 监听用户钱包地址切换
 */
(function () {
    const WalletProviderType = cc.Enum({
        NONE: 'none',
        TOKENPOCKET: 'tokenpocket',
        TRUST_WALLET: 'trust_wallet',
        COINBASE: 'coinbase',
        BINANCE: 'binance',
        OKX: 'okx',
        METAMASK: 'metamask',
        MATH_WALLET: 'math_wallet',
        BITGET: 'bitget',
        APP_INJECTED: 'app_injected',
        UNKNOWN: 'unknown'
    });

    const STORAGE_KEY = 'mahjong_wallet_address';

    function Web3WalletManager() {
        this._isConnected = false;
        this._walletAddress = '';
        this._currentNonce = '';
        this._currentChallenge = '';
        this._providerType = WalletProviderType.NONE;
        this._bAccountsListenerSetup = false;

        this._loadWalletFromStorage();
        this._setupAccountsChangedListener();
    }

    let _instance = null;
    Web3WalletManager.getInstance = function () {
        if (_instance === null) {
            _instance = new Web3WalletManager();
        }
        return _instance;
    };

    // ======================================================================
    //                           工具方法
    // ======================================================================
    Web3WalletManager.prototype._isBrowserEnv = function () {
        return typeof window !== 'undefined';
    };

    Web3WalletManager.prototype._hasAppWallet = function () {
        return this._isBrowserEnv() && typeof window.richmanWallet !== 'undefined';
    };

    Web3WalletManager.prototype._getAppWallet = function () {
        return window.richmanWallet;
    };

    Web3WalletManager.prototype._stringToHex = function (str) {
        let hex = '';
        for (let i = 0; i < str.length; i++) {
            hex += str.charCodeAt(i).toString(16).padStart(2, '0');
        }
        return '0x' + hex;
    };

    Web3WalletManager.prototype._loadWalletFromStorage = function () {
        try {
            if (typeof cc === 'object' && cc.sys && cc.sys.localStorage) {
                const saved = cc.sys.localStorage.getItem(STORAGE_KEY);
                if (saved && (typeof saved === 'string') && saved.indexOf('0x') === 0) {
                    this._walletAddress = saved;
                    this._isConnected = false;
                }
                return;
            }
            if (typeof localStorage !== 'undefined') {
                const saved = localStorage.getItem(STORAGE_KEY);
                if (saved && saved.indexOf('0x') === 0) {
                    this._walletAddress = saved;
                    this._isConnected = false;
                }
            }
        } catch (e) {
            cc.log('[Web3WalletManager] 读取钱包地址失败:', e);
        }
    };

    Web3WalletManager.prototype._saveWalletToStorage = function (address) {
        try {
            if (typeof cc === 'object' && cc.sys && cc.sys.localStorage) {
                cc.sys.localStorage.setItem(STORAGE_KEY, address);
                return;
            }
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(STORAGE_KEY, address);
            }
        } catch (e) {
            cc.log('[Web3WalletManager] 保存钱包地址失败:', e);
        }
    };

    Web3WalletManager.prototype._removeWalletFromStorage = function () {
        try {
            if (typeof cc === 'object' && cc.sys && cc.sys.localStorage) {
                cc.sys.localStorage.removeItem(STORAGE_KEY);
                return;
            }
            if (typeof localStorage !== 'undefined') {
                localStorage.removeItem(STORAGE_KEY);
            }
        } catch (e) {
            cc.log('[Web3WalletManager] 清除钱包地址失败:', e);
        }
    };

    Web3WalletManager.prototype._detectSlowDevice = function () {
        try {
            let score = 0;
            const nav = (typeof navigator !== 'undefined') ? navigator : null;
            if (nav && nav.deviceMemory) {
                if (nav.deviceMemory <= 2) score += 2;
                else if (nav.deviceMemory <= 4) score += 1;
            }
            if (nav && nav.hardwareConcurrency) {
                if (nav.hardwareConcurrency <= 4) score += 2;
                else if (nav.hardwareConcurrency <= 6) score += 1;
            }
            if (nav && nav.userAgent && nav.userAgent.toLowerCase().indexOf('android') >= 0) {
                score += 1;
            }
            if (this._isWebViewEnv()) score += 1;
            return score >= 3;
        } catch (e) {
            return false;
        }
    };

    Web3WalletManager.prototype._isWebViewEnv = function () {
        try {
            if (typeof navigator === 'undefined') return false;
            const ua = navigator.userAgent.toLowerCase();
            const rules = [
                /wv\)/,
                /webview/,
                /version\/[\d.]+ mobile.*safari/,
                /android.*applewebkit(?!.*version\/[\d.]+ mobile.*safari)/
            ];
            for (let i = 0; i < rules.length; i++) {
                if (rules[i].test(ua)) return true;
            }
            if (this._hasAppWallet()) return true;
            return false;
        } catch (e) {
            return false;
        }
    };

    Web3WalletManager.prototype._setupAccountsChangedListener = function () {
        if (this._bAccountsListenerSetup) return;
        this._bAccountsListenerSetup = true;
        try {
            if (!this._isBrowserEnv()) return;
            const ethereum = window.ethereum;
            if (!ethereum || typeof ethereum.on !== 'function') return;
            const self = this;
            ethereum.on('accountsChanged', function (accounts) {
                cc.log('[Web3WalletManager] accountsChanged 事件触发, 新账号列表:', accounts);
                if (!accounts || accounts.length === 0) {
                    cc.log('[Web3WalletManager] 用户已断开钱包连接, 清除缓存');
                    self._isConnected = false;
                    self._walletAddress = '';
                    self._removeWalletFromStorage();
                    return;
                }
                const newAddr = accounts[0];
                if (newAddr && newAddr.toLowerCase() !== (self._walletAddress || '').toLowerCase()) {
                    cc.log('[Web3WalletManager] 钱包账号已切换: ' + self._walletAddress + ' -> ' + newAddr + ', 清除连接缓存');
                    self._isConnected = false;
                    self._walletAddress = '';
                    self._removeWalletFromStorage();
                }
            });
        } catch (e) {
            cc.log('[Web3WalletManager] 注册 accountsChanged 监听失败:', e);
        }
    };

    Web3WalletManager.prototype.getProviderType = function () {
        return this._providerType;
    };

    Web3WalletManager.prototype.detectProvider = function () {
        if (!this._isBrowserEnv()) return WalletProviderType.NONE;
        if (this._hasAppWallet()) return WalletProviderType.APP_INJECTED;
        if (typeof window.ethereum !== 'undefined') {
            const ethereum = window.ethereum;
            if (ethereum.isCoinbaseWallet || window.isCoinbaseBrowser) return WalletProviderType.COINBASE;
            if (ethereum.isBinance || typeof window.BinanceChain !== 'undefined') return WalletProviderType.BINANCE;
            if (typeof window.okxwallet !== 'undefined' || ethereum.isOkxWallet) return WalletProviderType.OKX;
            if (ethereum.isTokenPocket) return WalletProviderType.TOKENPOCKET;
            if (ethereum.isMathWallet) return WalletProviderType.MATH_WALLET;
            if (ethereum.isBitKeep) return WalletProviderType.BITGET;
            if (ethereum.isTrustWallet || ethereum.isTrust) return WalletProviderType.TRUST_WALLET;
            if (ethereum.isMetaMask) return WalletProviderType.METAMASK;
            return WalletProviderType.APP_INJECTED;
        }
        if (typeof window.web3 !== 'undefined') return WalletProviderType.APP_INJECTED;
        return WalletProviderType.NONE;
    };

    Web3WalletManager.prototype.isWalletAvailable = function () {
        return this.detectProvider() !== WalletProviderType.NONE;
    };

    Web3WalletManager.prototype._getCurrentAccount = function () {
        const self = this;
        return new Promise(function (resolve) {
            try {
                if (!self._isBrowserEnv()) return resolve('');
                if (self._hasAppWallet()) {
                    const appWallet = self._getAppWallet();
                    if (typeof appWallet.request === 'function') {
                        appWallet.request({method: 'eth_accounts'}).then(function (accounts) {
                            resolve((accounts && accounts.length > 0) ? accounts[0] : '');
                        }).catch(function () { resolve(''); });
                        return;
                    }
                    return resolve('');
                }
                const ethereum = window.ethereum;
                if (!ethereum || typeof ethereum.request !== 'function') return resolve('');
                ethereum.request({method: 'eth_accounts'}).then(function (accounts) {
                    resolve((accounts && accounts.length > 0) ? accounts[0] : '');
                }).catch(function (e) {
                    cc.log('[Web3WalletManager] _getCurrentAccount 失败:', e && e.message ? e.message : e);
                    resolve('');
                });
            } catch (e) {
                resolve('');
            }
        });
    };

    /**
     * 连接钱包，返回钱包地址
     * 成功 -> resolve(address)
     * 失败 -> reject(err)
     */
    Web3WalletManager.prototype.connectWallet = function () {
        const self = this;
        return new Promise(function (resolve, reject) {
            self._getCurrentAccount().then(function (currentAddr) {
                if (self._isConnected && self._walletAddress) {
                    if (currentAddr && currentAddr.toLowerCase() === self._walletAddress.toLowerCase()) {
                        return resolve(self._walletAddress);
                    }
                    cc.log('[Web3WalletManager] 缓存地址 ' + self._walletAddress + ' 与当前账号 ' + currentAddr + ' 不一致, 重新连接');
                    self._isConnected = false;
                    self._walletAddress = '';
                }

                const providerType = self.detectProvider();
                const mobileWalletTypes = [
                    WalletProviderType.TRUST_WALLET,
                    WalletProviderType.COINBASE,
                    WalletProviderType.BINANCE,
                    WalletProviderType.OKX,
                    WalletProviderType.TOKENPOCKET,
                    WalletProviderType.MATH_WALLET,
                    WalletProviderType.BITGET
                ];
                const mobileWalletMatched = mobileWalletTypes.indexOf(providerType) >= 0;

                function goConnect() {
                    try {
                        let promiseAddress = null;
                        if (providerType === WalletProviderType.APP_INJECTED && self._hasAppWallet()) {
                            const appWallet = self._getAppWallet();
                            if (typeof appWallet.connect === 'function') {
                                promiseAddress = Promise.resolve(appWallet.connect());
                            } else if (typeof appWallet.request === 'function') {
                                promiseAddress = appWallet.request({method: 'eth_requestAccounts'}).then(function (accounts) {
                                    return (accounts && accounts.length > 0) ? accounts[0] : '';
                                });
                            } else {
                                return reject(new Error('App wallet API not supported'));
                            }
                        } else if (providerType === WalletProviderType.METAMASK ||
                                   providerType === WalletProviderType.TRUST_WALLET ||
                                   providerType === WalletProviderType.COINBASE ||
                                   providerType === WalletProviderType.BINANCE ||
                                   providerType === WalletProviderType.OKX ||
                                   providerType === WalletProviderType.TOKENPOCKET ||
                                   providerType === WalletProviderType.MATH_WALLET ||
                                   providerType === WalletProviderType.BITGET ||
                                   typeof window.ethereum !== 'undefined') {
                            const ethereum = window.ethereum;
                            if (!ethereum || typeof ethereum.request !== 'function') {
                                return reject(new Error('未检测到可用的钱包提供者'));
                            }
                            cc.log('[Web3WalletManager] 使用标准 Ethereum API (window.ethereum)');
                            const bSlowDevice = self._detectSlowDevice();
                            const maxRetries = bSlowDevice ? 5 : 3;
                            const baseDelay = bSlowDevice ? 2000 : 1000;
                            promiseAddress = self._retryWithBackoff(function () {
                                return ethereum.request({method: 'eth_requestAccounts'}).then(function (result) {
                                    if (!result || result.length === 0) throw new Error('未获取到账户列表');
                                    return result;
                                });
                            }, maxRetries, baseDelay).then(function (accounts) {
                                return (accounts && accounts.length > 0) ? accounts[0] : '';
                            });
                        } else {
                            return reject(new Error('未检测到可用的钱包提供者'));
                        }

                        promiseAddress.then(function (address) {
                            if (!address || typeof address !== 'string' || address.indexOf('0x') !== 0) {
                                return reject(new Error('未获取到有效的钱包地址'));
                            }
                            self._providerType = providerType;
                            self._setConnected(address);
                            cc.log('[Web3WalletManager] 钱包连接成功, 地址:', address);
                            resolve(address);
                        }).catch(function (e) {
                            cc.log('[Web3WalletManager] 连接钱包失败:', e && e.message ? e.message : e);
                            reject(e);
                        });
                    } catch (e) {
                        cc.log('[Web3WalletManager] 连接钱包失败(try/catch):', e && e.message ? e.message : e);
                        reject(e);
                    }
                }

                if (mobileWalletMatched) {
                    const delay = self._detectSlowDevice() ? 1500 : 500;
                    setTimeout(goConnect, delay);
                } else {
                    goConnect();
                }
            }).catch(function (e) { reject(e); });
        });
    };

    Web3WalletManager.prototype.disconnectWallet = function () {
        this._isConnected = false;
        this._walletAddress = '';
        this._currentNonce = '';
        this._currentChallenge = '';
        this._removeWalletFromStorage();
    };

    Web3WalletManager.prototype.getWalletAddress = function () {
        return this._walletAddress;
    };

    Web3WalletManager.prototype.isConnected = function () {
        return this._isConnected;
    };

    /**
     * 签名消息
     * 成功 -> resolve(signature hex string)
     * 失败 -> reject(err)
     */
    Web3WalletManager.prototype.signChallenge = function (challenge) {
        const self = this;
        return new Promise(function (resolve, reject) {
            if (!self._walletAddress) {
                return reject(new Error('钱包未连接'));
            }
            try {
                const providerType = self._providerType || self.detectProvider();
                const ethereum = self._isBrowserEnv() ? window.ethereum : null;
                const richmanWallet = self._isBrowserEnv() ? window.richmanWallet : null;
                const hasEthereumProvider = ethereum && typeof ethereum.request === 'function';
                const hasAppWallet = typeof richmanWallet !== 'undefined';

                let signaturePromise = null;
                if (hasAppWallet && (providerType === WalletProviderType.APP_INJECTED || !hasEthereumProvider)) {
                    const bSlowDevice = self._detectSlowDevice();
                    const maxRetries = bSlowDevice ? 5 : 3;
                    const baseDelay = bSlowDevice ? 2000 : 1000;
                    signaturePromise = self._retryWithBackoff(function () {
                        return self._trySignWithAppWallet(richmanWallet, challenge);
                    }, maxRetries, baseDelay);
                } else if (hasEthereumProvider) {
                    const bSlowDevice = self._detectSlowDevice();
                    const maxRetries = bSlowDevice ? 5 : 3;
                    const baseDelay = bSlowDevice ? 2000 : 1000;
                    signaturePromise = self._retryWithBackoff(function () {
                        return self._trySignWithEthereumAPI(challenge);
                    }, maxRetries, baseDelay);
                } else {
                    return reject(new Error('未检测到可用的钱包提供者'));
                }

                signaturePromise.then(function (signature) {
                    if (!signature || signature.length < 66) {
                        return reject(new Error('签名无效'));
                    }
                    cc.log('[Web3WalletManager] 签名成功, 签名长度:', signature.length);
                    resolve(signature);
                }).catch(function (e) {
                    cc.log('[Web3WalletManager] 签名失败:', e && e.message ? e.message : e);
                    reject(e);
                });
            } catch (e) {
                reject(e);
            }
        });
    };

    Web3WalletManager.prototype._setConnected = function (address) {
        this._isConnected = true;
        this._walletAddress = address;
        this._saveWalletToStorage(address);
    };

    Web3WalletManager.prototype._trySignWithAppWallet = function (appWallet, challenge) {
        const self = this;
        const hexMessage = self._stringToHex(challenge);
        const methods = [
            function () {
                if (typeof appWallet.request === 'function') {
                    return Promise.resolve(appWallet.request({
                        method: 'personal_sign',
                        params: [challenge, self._walletAddress]
                    }));
                }
                return Promise.reject(new Error('request personal_sign not available'));
            },
            function () {
                if (typeof appWallet.signMessage === 'function') {
                    return Promise.resolve(appWallet.signMessage(challenge, self._walletAddress));
                }
                return Promise.reject(new Error('signMessage not available'));
            },
            function () {
                if (typeof appWallet.sign === 'function') {
                    return Promise.resolve(appWallet.sign(challenge, self._walletAddress));
                }
                return Promise.reject(new Error('sign not available'));
            },
            function () {
                if (typeof appWallet.request === 'function') {
                    return Promise.resolve(appWallet.request({
                        method: 'eth_sign',
                        params: [self._walletAddress, hexMessage]
                    }));
                }
                return Promise.reject(new Error('request eth_sign not available'));
            }
        ];

        return new Promise(function (resolve, reject) {
            let lastError = null;
            let idx = 0;
            function next() {
                if (idx >= methods.length) {
                    return reject(new Error('所有 App 钱包签名方法均失败: ' + (lastError && lastError.message ? lastError.message : 'Unknown error')));
                }
                const m = methods[idx++];
                m().then(function (result) {
                    if (result && result.length >= 66) return resolve(result);
                    cc.log('[Web3WalletManager](App) 方法 ' + idx + ' 返回无效签名, 长度:', result ? result.length : 0);
                    next();
                }).catch(function (e) {
                    lastError = e;
                    cc.log('[Web3WalletManager](App) 方法 ' + idx + ' 失败:', e && e.message ? e.message : e);
                    next();
                });
            }
            next();
        });
    };

    Web3WalletManager.prototype._trySignWithEthereumAPI = function (challenge) {
        const self = this;
        const ethereum = window.ethereum;
        if (!ethereum || typeof ethereum.request !== 'function') {
            return Promise.reject(new Error('Ethereum provider not available'));
        }
        const hexMessage = self._stringToHex(challenge);
        const methods = [
            function () {
                // personal_sign 标准
                return Promise.resolve(ethereum.request({
                    method: 'personal_sign',
                    params: [challenge, self._walletAddress]
                }));
            },
            function () {
                // eth_signTypedData_v4 结构化签名
                const typedData = {
                    types: {
                        EIP712Domain: [],
                        Message: [{name: 'message', type: 'string'}]
                    },
                    domain: {},
                    primaryType: 'Message',
                    message: {message: challenge}
                };
                return Promise.resolve(ethereum.request({
                    method: 'eth_signTypedData_v4',
                    params: [self._walletAddress, JSON.stringify(typedData)]
                }));
            },
            function () {
                // eth_sign fallback
                return Promise.resolve(ethereum.request({
                    method: 'eth_sign',
                    params: [self._walletAddress, hexMessage]
                }));
            }
        ];

        return new Promise(function (resolve, reject) {
            let lastError = null;
            let idx = 0;
            function next() {
                if (idx >= methods.length) {
                    return reject(new Error('所有签名方法均失败: ' + (lastError && lastError.message ? lastError.message : 'Unknown error')));
                }
                const m = methods[idx++];
                m().then(function (result) {
                    if (result && result.length >= 66) return resolve(result);
                    cc.log('[Web3WalletManager](Eth) 方法 ' + idx + ' 返回无效签名, 长度:', result ? result.length : 0);
                    next();
                }).catch(function (e) {
                    lastError = e;
                    cc.log('[Web3WalletManager](Eth) 方法 ' + idx + ' 失败: ' + (e && e.message ? e.message : e) + ', code=' + (e && e.code ? e.code : 'N/A'));
                    next();
                });
            }
            next();
        });
    };

    Web3WalletManager.prototype._retryWithBackoff = function (fn, maxRetries, baseDelay) {
        const self = this;
        maxRetries = maxRetries || 3;
        baseDelay = baseDelay || 1000;
        return new Promise(function (resolve, reject) {
            let lastError = null;
            let attempt = 1;
            function doAttempt() {
                Promise.resolve().then(function () {
                    return fn();
                }).then(function (result) {
                    resolve(result);
                }).catch(function (error) {
                    lastError = error;
                    const errorCode = (error && error.code) ||
                                      (error && error.data && error.data.code) ||
                                      null;
                    const msg = error && error.message ? error.message : '';
                    const shouldRetry = errorCode === 4100 ||
                                        errorCode === -32603 ||
                                        (typeof msg === 'string' &&
                                            (msg.indexOf('No active wallet') >= 0 ||
                                             msg.indexOf('wallet not found') >= 0 ||
                                             msg.indexOf('not connected') >= 0));
                    if (!shouldRetry) return reject(error);
                    if (attempt >= maxRetries) return reject(lastError || new Error('重试失败'));
                    attempt++;
                    const delay = baseDelay * (attempt - 1);
                    cc.log('[Web3WalletManager] 可重试错误 code=' + errorCode + ', ' + delay + 'ms 后重试');
                    setTimeout(doAttempt, delay);
                });
            }
            doAttempt();
        });
    };

    // 挂到全局，这样 Cocos require 可以拿到
    module.exports = {
        Web3WalletManager: Web3WalletManager,
        WalletProviderType: WalletProviderType
    };
})();
