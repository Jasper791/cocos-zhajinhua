/**
 * 屏幕/浏览器/WebView 横屏适配管理器
 *
 * 方案（参考 cocos-mahjong 成功实现）:
 *   - 始终使用 1920x1080 设计分辨率
 *   - WebView: FIXED_HEIGHT 策略 + setOrientation(LANDSCAPE)
 *   - 浏览器: FIXED_WIDTH 策略
 *   - Widget 组件自动适配不同可见区域
 *   - 通过 setFrameSize() 设置物理尺寸为 WebView 物理尺寸
 *   - 不修改设计分辨率，所有预制体基于 1920x1080 坐标系统
 */

let ScreenAdapter = cc.Class({
    name: 'ScreenAdapter',

    ctor() {
        this._bInited = false;
    },

    statics: {
        _oInstance: null,
        _bPreInited: false,
        _bAudioResumed: false,
        _bIsInWebView: false,
        _nWebViewCheckTimer: 0,
        _nWebViewCheckCount: 0,
        _nLastWidth: 0,
        _nLastHeight: 0,
        _bSizeMonitorStopped: false,

        _nStandardScreenWidth: 1920,
        _nStandardScreenHeight: 1080,

        getInstance() {
            if (!ScreenAdapter._oInstance) {
                ScreenAdapter._oInstance = new ScreenAdapter();
            }
            return ScreenAdapter._oInstance;
        },

        preInit() {
            if (ScreenAdapter._bPreInited) return;
            ScreenAdapter._bPreInited = true;

            // 拦截全屏请求
            ScreenAdapter._blockFullscreenRequests();

            if (!cc.sys.isBrowser) return;

            try { cc.view.enableAutoFullScreen(false); } catch (e) {}

            ScreenAdapter._setupViewportMeta();
            ScreenAdapter._setupBrowserEnv();
            ScreenAdapter._setupAudioResumeOnInteraction();

            // WebView 下预设置 Canvas CSS 尺寸
            if (ScreenAdapter._detectWebView()) {
                ScreenAdapter._preSetupWebViewCanvas();
            }
        },

        stopSizeMonitor() {
            if (ScreenAdapter._bSizeMonitorStopped) return;
            ScreenAdapter._bSizeMonitorStopped = true;

            if (ScreenAdapter._nWebViewCheckTimer > 0) {
                clearInterval(ScreenAdapter._nWebViewCheckTimer);
                ScreenAdapter._nWebViewCheckTimer = 0;
                cc.log('[ScreenAdapter] WebView 尺寸监测定时器已停止');
            }

            cc.log('[ScreenAdapter] 尺寸监测已停止 (resize回调保留)');
        },

        isSizeMonitorStopped() {
            return ScreenAdapter._bSizeMonitorStopped;
        },

        _detectWebView() {
            if (ScreenAdapter._bIsInWebView) return true;
            if (typeof navigator === 'undefined' || !navigator.userAgent) return false;

            let ua = navigator.userAgent.toLowerCase();
            if (ua.indexOf('wv') !== -1 ||
                ua.indexOf('webview') !== -1 ||
                (ua.indexOf('android') !== -1 && ua.indexOf('browser') === -1) ||
                (ua.indexOf('iphone') !== -1 && ua.indexOf('safari') === -1)) {
                ScreenAdapter._bIsInWebView = true;
                return true;
            }
            return false;
        },

        _blockFullscreenRequests() {
            if (typeof document === 'undefined' || typeof HTMLElement === 'undefined') return;
            let oProto = HTMLElement.prototype;

            let _origRF = oProto.requestFullscreen;
            if (_origRF) {
                oProto.requestFullscreen = function () {
                    cc.log('[ScreenAdapter] 已拦截 requestFullscreen');
                    return Promise.reject(new Error('Fullscreen disabled'));
                };
            }
            let _origWRF = oProto.webkitRequestFullscreen;
            if (_origWRF) {
                oProto.webkitRequestFullscreen = function () {
                    cc.log('[ScreenAdapter] 已拦截 webkitRequestFullscreen');
                };
            }
            let _origMSRF = oProto.msRequestFullscreen;
            if (_origMSRF) {
                oProto.msRequestFullscreen = function () {
                    cc.log('[ScreenAdapter] 已拦截 msRequestFullscreen');
                };
            }

            let _origExit = document.exitFullscreen;
            if (_origExit) {
                document.exitFullscreen = function () {
                    cc.log('[ScreenAdapter] 已拦截 exitFullscreen');
                    return Promise.reject(new Error('Fullscreen disabled'));
                };
            }
            cc.log('[ScreenAdapter] 全屏请求拦截已启用');
        },

        _preSetupWebViewCanvas() {
            let fnSetup = function () {
                let canvas = document.getElementById('GameCanvas');
                if (!canvas) canvas = document.querySelector('canvas');
                if (canvas) {
                    canvas.style.display = 'block';
                    canvas.style.position = 'absolute';
                    canvas.style.left = '0';
                    canvas.style.top = '0';
                    canvas.style.backgroundColor = '#000';
                }
            };
            fnSetup();
            setTimeout(fnSetup, 100);
            setTimeout(fnSetup, 300);
        },

        _setupAudioResumeOnInteraction() {
            if (ScreenAdapter._bAudioResumed) return;
            let resume = function () {
                if (ScreenAdapter._bAudioResumed) return;
                ScreenAdapter._bAudioResumed = true;
                cc.audioEngine.resumeAll();
                if (cc.sys.isBrowser) {
                    let actx = cc.audioEngine._audioContext;
                    if (actx && actx.state === 'suspended') {
                        actx.resume().catch(function () {});
                    }
                }
                document.removeEventListener('click', resume);
                document.removeEventListener('touchstart', resume);
            };
            document.addEventListener('click', resume);
            document.addEventListener('touchstart', resume);
        },

        _setupViewportMeta() {
            let meta = document.querySelector('meta[name="viewport"]');
            if (!meta) {
                meta = document.createElement('meta');
                meta.name = 'viewport';
                document.head.appendChild(meta);
            }
            meta.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, minimum-scale=1.0, user-scalable=no, viewport-fit=cover';
        },

        _setupBrowserEnv() {
            if (document.body) {
                document.body.style.margin = '0';
                document.body.style.padding = '0';
                document.body.style.overflow = 'hidden';
                document.body.style.width = '100%';
                document.body.style.height = '100%';
                document.body.style.backgroundColor = '#000';
                document.body.style.position = 'fixed';
                document.body.style.left = '0';
                document.body.style.top = '0';
            }
            let html = document.documentElement;
            if (html) {
                html.style.margin = '0';
                html.style.padding = '0';
                html.style.overflow = 'hidden';
                html.style.width = '100%';
                html.style.height = '100%';
                html.style.backgroundColor = '#000';
            }
        },

        _getPhysicalSize() {
            let w = window.innerWidth;
            let h = window.innerHeight;
            if (w <= 0 || h <= 0) {
                w = document.documentElement.clientWidth || screen.width;
                h = document.documentElement.clientHeight || screen.height;
            }
            return { width: w, height: h };
        },

        _forceSetWebViewFrameSize() {
            if (ScreenAdapter._bSizeMonitorStopped) return;
            if (!ScreenAdapter._detectWebView()) return;

            let size = ScreenAdapter._getPhysicalSize();
            if (size.width <= 0 || size.height <= 0) return;

            cc.view.setFrameSize(size.width, size.height);
            ScreenAdapter._updateCanvasCSSSize(size.width, size.height);
        },

        _updateCanvasCSSSize(w, h) {
            let canvas = document.getElementById('GameCanvas');
            if (!canvas) canvas = document.querySelector('canvas');
            if (!canvas) return;

            canvas.style.width = w + 'px';
            canvas.style.height = h + 'px';
            canvas.style.display = 'block';
            canvas.style.position = 'absolute';
            canvas.style.left = '0';
            canvas.style.top = '0';
        },

        _startWebViewSizeMonitor() {
            if (ScreenAdapter._bSizeMonitorStopped) return;
            if (ScreenAdapter._nWebViewCheckTimer > 0) return;

            ScreenAdapter._nWebViewCheckCount = 0;
            ScreenAdapter._nLastWidth = 0;
            ScreenAdapter._nLastHeight = 0;

            ScreenAdapter._nWebViewCheckTimer = setInterval(function () {
                ScreenAdapter._nWebViewCheckCount++;

                let size = ScreenAdapter._getPhysicalSize();
                if (size.width > 0 && size.height > 0) {
                    if (size.width !== ScreenAdapter._nLastWidth || size.height !== ScreenAdapter._nLastHeight) {
                        cc.log('[ScreenAdapter] WebView 尺寸监测: ' + size.width + 'x' + size.height + ' (第 ' + ScreenAdapter._nWebViewCheckCount + ' 次)');
                        ScreenAdapter._forceSetWebViewFrameSize();
                        ScreenAdapter._adjustCanvas();
                        ScreenAdapter._nLastWidth = size.width;
                        ScreenAdapter._nLastHeight = size.height;
                    }
                }

                // 5 秒后停止（25 次 × 200ms）
                if (ScreenAdapter._nWebViewCheckCount >= 25) {
                    clearInterval(ScreenAdapter._nWebViewCheckTimer);
                    ScreenAdapter._nWebViewCheckTimer = 0;
                    cc.log('[ScreenAdapter] WebView 尺寸监测完成');
                }
            }, 200);
        },

        _adjustCanvas() {
            if (ScreenAdapter._bSizeMonitorStopped) return;

            let canvas = document.getElementById('GameCanvas');
            if (!canvas) canvas = document.querySelector('canvas');
            if (!canvas) return;

            let parent = canvas.parentElement;
            if (parent) {
                parent.style.position = 'fixed';
                parent.style.left = '0';
                parent.style.top = '0';
                parent.style.width = '100%';
                parent.style.height = '100%';
                parent.style.overflow = 'hidden';
                parent.style.backgroundColor = '#000';
                parent.style.margin = '0';
                parent.style.padding = '0';
            }

            let size = ScreenAdapter._getPhysicalSize();

            canvas.style.display = 'block';
            canvas.style.backgroundColor = '#000';
            canvas.style.zIndex = '1';
            canvas.style.margin = '0';
            canvas.style.padding = '0';
            canvas.style.transform = '';
            canvas.style.transformOrigin = '';
            canvas.style.position = 'absolute';
            canvas.style.left = '0';
            canvas.style.top = '0';

            if (size.width > 0 && size.height > 0) {
                canvas.style.width = size.width + 'px';
                canvas.style.height = size.height + 'px';
            }
        },
    },

    /**
     * 场景 onLoad 阶段调用
     *
     * WebView: FIXED_HEIGHT + 1920x1080 + setOrientation(LANDSCAPE)
     * 浏览器: FIXED_WIDTH + 1920x1080
     * 原生: 不处理
     */
    init() {
        if (this._bInited) {
            if (cc.sys.isBrowser) {
                ScreenAdapter._adjustCanvas();
            }
            return;
        }
        this._bInited = true;

        let isWebView = ScreenAdapter._detectWebView();

        // 选择适配策略
        // WebView: FIXED_HEIGHT（保持高度 1080，按高度缩放）
        // 浏览器: FIXED_WIDTH（保持宽度 1920，按宽度缩放）
        let policy = isWebView
            ? cc.ResolutionPolicy.FIXED_HEIGHT
            : cc.ResolutionPolicy.FIXED_WIDTH;

        cc.view.setDesignResolutionSize(
            ScreenAdapter._nStandardScreenWidth,
            ScreenAdapter._nStandardScreenHeight,
            policy
        );

        if (cc.sys.isBrowser) {
            ScreenAdapter._adjustCanvas();

            if (isWebView) {
                // WebView: 设置横屏方向 + 启用 resizeWithBrowserSize
                cc.view.resizeWithBrowserSize(true);
                cc.view.setOrientation(cc.macro.ORIENTATION_LANDSCAPE);

                // 通过引擎 API 设置物理帧尺寸
                ScreenAdapter._forceSetWebViewFrameSize();

                // 启动 WebView 尺寸监测循环
                ScreenAdapter._startWebViewSizeMonitor();

                cc.log('[ScreenAdapter] WebView 模式: FIXED_HEIGHT + 1920x1080, frame=' +
                    ScreenAdapter._getPhysicalSize().width + 'x' + ScreenAdapter._getPhysicalSize().height);
            } else {
                // 普通浏览器: 直接使用窗口尺寸
                let size = ScreenAdapter._getPhysicalSize();
                cc.view.setFrameSize(size.width, size.height);

                cc.log('[ScreenAdapter] 浏览器模式: FIXED_WIDTH + 1920x1080, frame=' + size.width + 'x' + size.height);
            }

            // 统一的 resize 回调
            cc.view.setResizeCallback(function () {
                ScreenAdapter._adjustCanvas();
                if (ScreenAdapter._detectWebView()) {
                    ScreenAdapter._forceSetWebViewFrameSize();
                }
            });

            cc.game.on(cc.game.EVENT_SHOW, function () {
                if (ScreenAdapter._bSizeMonitorStopped) return;
                if (ScreenAdapter._detectWebView()) {
                    cc.view.resizeWithBrowserSize(true);
                    cc.view.setOrientation(cc.macro.ORIENTATION_LANDSCAPE);
                    ScreenAdapter._adjustCanvas();
                    ScreenAdapter._forceSetWebViewFrameSize();
                }
            });

            cc.director.on(cc.Director.EVENT_AFTER_SCENE_LAUNCH, function () {
                if (ScreenAdapter._bSizeMonitorStopped) return;
                if (ScreenAdapter._detectWebView()) {
                    cc.view.setOrientation(cc.macro.ORIENTATION_LANDSCAPE);
                    ScreenAdapter._adjustCanvas();
                    ScreenAdapter._forceSetWebViewFrameSize();
                } else {
                    ScreenAdapter._adjustCanvas();
                }
            });
        }
    },
});

module.exports = ScreenAdapter;
