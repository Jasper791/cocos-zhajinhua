cc.Class({
    extends: cc.Component,

    properties: {
    },

    onLoad: function () {
        // 初始设置
        cc.debug.setDisplayStats(false);
        // 如果是网页版本，则降低帧率
        if (cc.sys.isBrowser) cc.game.setFrameRate(30);
        // 初始化全局变量
        this.initGlobal();
        // 启动耗时: 页面打开(引擎/脚本下载)到 MainScene.onLoad 的时间
        console.log('[BOOT] MainScene.onLoad 开始, 页面已过 ' +
            ((typeof performance !== 'undefined' && performance.now) ? Math.round(performance.now()) : '?') + 'ms');
        // 提高资源下载并发, 减少大量小资源的排队时间
        this.tuneDownloader();
        // 屏幕预初始化（全屏拦截、viewport、body样式等），需在引擎就绪后调用
        Global.ScreenAdapter.preInit();
        // 适配处理：使用新的 ScreenAdapter（含 浏览器适配 / WebView 横屏适配 / 尺寸监测 / resize 回调）
        Global.ScreenAdapter.getInstance().init();

        // 初始化界面管理器
        Global.DialogManager.init(this.node);

        //音乐音效初始化
        Global.AudioManager.init();

        // 初始化网络
        Global.NetworkLogic.init();

        this._onEventHide = this.onEventHide.bind(this);
        this._onEventShow = this.onEventShow.bind(this);
        cc.game.on(cc.game.EVENT_HIDE, this._onEventHide);
        cc.game.on(cc.game.EVENT_SHOW, this._onEventShow);

        let serverIndex = cc.sys.localStorage.getItem("SERVER_INDEX");
        if (!serverIndex){
            serverIndex = Global.Constant.debug?1:2;
        } else{
            serverIndex = parseInt(serverIndex);
        }
        this.updateServer(serverIndex);

        if (Global.Constant.isCheckUpdate) {
            Global.DialogManager.createDialog('UI/Update/UpdateDialog', {cb: function () {
                this.enterGame();
            }.bind(this)});
        } else {
            this.enterGame();
        }
    },

    onDestroy: function () {
        cc.game.off(cc.game.EVENT_HIDE, this._onEventHide);
        cc.game.off(cc.game.EVENT_SHOW, this._onEventShow);

        Global.NetworkLogic.deInit();
    },

    /**
     * 提高资源下载并发。默认值偏保守, 启动时要下载上千个小资源会大量排队。
     * 数值可在真机上按网络情况调整(过大在低端机上可能卡顿)。
     */
    tuneDownloader: function () {
        try {
            let downloader = cc.assetManager && cc.assetManager.downloader;
            if (!downloader) return;
            downloader.maxConcurrency = 12;
            downloader.maxRequestsPerFrame = 8;
        } catch (e) {
            console.warn('[MainScene.tuneDownloader] skipped: ' + (e && e.message));
        }
    },

    initGlobal: function(){
        Global.Constant = require('../Constant/Constant');
        Global.Enum = require('../Constant/enumeration');
        Global.Code = require('../Constant/code');

        Global.MessageCallback = require('./MessageCallback');
        Global.DialogManager = require('./DialogManager');
        Global.AudioManager = require('./AudioManager');
        Global.NetworkManager = require('./NetworkManager');
        Global.NetworkLogic = require('./NetworkLogic');

        Global.CCHelper = require('../Utils/CCHelper');
        Global.ScreenAdapter = require('../Utils/ScreenAdapter');
        Global.Utils = require('../Utils/utils');
        Global.LoginHelper = require('../Utils/LoginHelper');
        Global.GameHelper = require('../Utils/GameHelper');
        Global.PlatformHelper = require('../Utils/PlatformHelper');
        Global.LogHelper = require('../Utils/LogHelper');
        Global.LogHelper.replaceConsole();

        Global.API = require('../API/Api');

        Global.UserModel = require('../Models/UserModel');
        Global.GameModel = require('../Models/GameModel');
        Global.ConfigModel = require('../Models/ConfigModel');

        // 消除 cc.loader 弃用警告：静默重定向到 cc.assetManager
        this._setupSilentLoader();
    },

    /**
     * Cocos Creator 2.4 中 cc.loader 底层已代理到 cc.assetManager，
     * 但每次调用都会打印弃用警告。
     * 注意: 构建产物中 cc.loader 是只读 getter(严格模式下整体替换会抛
     * "Cannot set property loader of #<Object> which has only a getter" 并中断 onLoad)。
     * 因此这里只做方法级 monkey-patch(对象内部可写), 不替换 cc.loader 引用本身。
     */
    _setupSilentLoader: function () {
        try {
            if (!cc || !cc.assetManager || !cc.loader) return;
            var loader = cc.loader;
            if (loader.__silentWrapped) return;

            var am = cc.assetManager;
            // 将 loader[name] 重定向到 assetManager 对应方法; assetManager 缺该方法时回退原实现
            function redirect(name, amName) {
                if (typeof loader[name] !== 'function') return;
                var orig = loader[name];
                loader[name] = function () {
                    var fn = am[amName];
                    if (typeof fn === 'function') {
                        return fn.apply(am, arguments);
                    }
                    return orig.apply(loader, arguments);
                };
            }
            redirect('loadRes', 'loadRes');
            redirect('loadResDir', 'loadResDir');
            redirect('loadResArray', 'loadResArray');
            redirect('releaseRes', 'releaseRes');
            redirect('releaseResDir', 'releaseResDir');
            redirect('releaseAll', 'releaseAll');
            // cc.loader.load 与 assetManager.loadRemote 签名/语义存在差异, 保持原实现避免加载行为变化
            loader.__silentWrapped = true;
        } catch (e) {
            // 静默失败: 该功能仅用于消除弃用警告, 任何异常都不允许阻断启动链
            try { console.warn('[MainScene._setupSilentLoader] skipped:', e && e.message); } catch (_) {}
        }
    },

    onEventHide: function () {
        Global.MessageCallback.emitMessage("GAME_EVENT", cc.game.EVENT_HIDE);
    },

    onEventShow: function () {
        Global.MessageCallback.emitMessage("GAME_EVENT", cc.game.EVENT_SHOW);
    },

    enterGame: function () {
        let loadDirArr = [
            "Common", "UI","Game/Common"
        ];
        Global.DialogManager.createDialog("UI/Loading/LoadingDialog", {loadDirArr: loadDirArr, cb: function () {
            if (Global.Constant.isAutoLogin){
                Global.DialogManager.addLoadingCircle();
                Global.LoginHelper.quickLogin(null, false, function (err) {
                    if (!!err){
                        Global.DialogManager.createDialog("UI/Login/LoginDialog", null, function () {
                            Global.DialogManager.destroyDialog("UI/Loading/LoadingDialog");
                            Global.DialogManager.removeLoadingCircle();
                        });
                    }else{
                        Global.DialogManager.createDialog("UI/Hall/HallDialog", {lastDialog: "login"}, function () {
                            Global.DialogManager.destroyDialog("UI/Loading/LoadingDialog");
                            Global.DialogManager.removeLoadingCircle();
                        });
                    }
                });
            }else{
                Global.DialogManager.createDialog("UI/Login/LoginDialog", null, function () {
                    Global.DialogManager.destroyDialog("UI/Loading/LoadingDialog");
                    Global.DialogManager.removeLoadingCircle();
                });
            }
        }.bind(this)});
    },

    updateServer: function (serverIndex) {
        this.serverIndex = serverIndex % Global.Constant.serverAddressArr.length;
        let serverInfo = Global.Constant.serverAddressArr[this.serverIndex];
        if (!serverInfo){
            console.warn("not find server index:", this.serverIndex);
            return;
        }
        cc.sys.localStorage.setItem("SERVER_INDEX", this.serverIndex.toString());
        //this.serverName.string = serverInfo.name;
        Global.Constant.gateServerAddress = serverInfo.gateServerAddress;
        // 同步更新 WS 地址配置
        if (serverInfo.wsServerAddress) {
            Global.Constant.wsServerAddress = serverInfo.wsServerAddress;
        }
        if (serverInfo.useConstantWS !== undefined) {
            Global.Constant.useConstantWS = serverInfo.useConstantWS;
        }
    }
});
