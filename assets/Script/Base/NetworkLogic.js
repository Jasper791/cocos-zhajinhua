let messageCallback = require('./MessageCallback');
let dialogManager = require('./DialogManager');
let constant = require('../Constant/Constant');
let utils = require('../Utils/utils');
let code = require('../Constant/code');

let NetworkLogic = module.exports;

NetworkLogic.isManualCloseServerConnection = false;

NetworkLogic.init = function (){
    NetworkLogic.isManualCloseServerConnection = false;

    /// 添加事件监听
    messageCallback.addListener('ServerDisconnection', this);
    messageCallback.addListener('ServerMessagePush', this);
    messageCallback.addListener('PopDialogContentPush', this);

    Global.NetworkManager.removeAllListeners();
    /// 服务器推送消息监听
    // 监听断开信息
    Global.NetworkManager.addReceiveListen('close', 'ServerDisconnection');
    // 推送消息
    Global.NetworkManager.addReceiveListen('ServerMessagePush', 'ServerMessagePush');
};

NetworkLogic.deInit = function () {
    /// 添加事件监听
    messageCallback.removeListener('ServerDisconnection', this);
    messageCallback.removeListener('ServerMessagePush', this);
    messageCallback.removeListener('PopDialogContentPush', this);
};

// 连接服务器的超时时间(毫秒), 可在 Constant 中配置 connectTimeout 覆盖
const DEFAULT_CONNECT_TIMEOUT = 10000;

/**
 * 连接服务器
 * @param cb      连接成功回调
 * @param cbFail  (可选) 连接超时回调; 不传时超时后仅断开连接, 不再无限等待
 */
NetworkLogic.connectToServer = function (host, port, cb, cbFail){
    // 如果 Constant.js 中配置了 useConstantWS=true，则覆盖服务端返回的 host/port
    let ssl = false;
    if (Global.Constant && Global.Constant.useConstantWS && Global.Constant.wsServerAddress) {
        let wsUrl = Global.Constant.wsServerAddress;
        // 解析 ws://host:port 或 wss://host:port
        let match = wsUrl.match(/^(wss?):\/\/([^:\/]+)(?::(\d+))?/);
        if (match) {
            ssl = (match[1] === 'wss');
            host = match[2];
            // 配置未写端口时使用协议默认端口(wss=443/ws=80)，
            // 不能沿用服务端返回的端口(pre环境WS主机仅开放80/443，服务端返回的12000公网不可达)
            port = match[3] ? parseInt(match[3]) : (ssl ? 443 : 80);
            console.log('[NetworkLogic] useConstantWS=true, 覆盖WS地址为: ' + match[1] + '://' + host + ':' + port + ' ssl=' + ssl);
        }
    }
    console.log('[NetworkLogic] connect ' + host + ':' + port + ' ssl=' + ssl);

    let done = false;
    let connectStart = Date.now();
    let timeout = (Global.Constant && Global.Constant.connectTimeout) || DEFAULT_CONNECT_TIMEOUT;
    let timer = setTimeout(function () {
        if (done) return;
        done = true;
        console.warn('[NetworkLogic] 连接服务器超时(' + timeout + 'ms): ' + host + ':' + port);
        // 手动断开, 避免触发断线重连/重启游戏
        NetworkLogic.disconnect(false);
        // 若底层没有产生 close 事件, 标志位不会被复位, 这里延迟复位一次
        setTimeout(function () {
            NetworkLogic.isManualCloseServerConnection = false;
        }, 3000);
        utils.invokeCallback(cbFail, code.FAIL);
    }, timeout);

    Global.NetworkManager.init({
        host: host,
        port: port,
        ssl: ssl
    }, function () {
        if (done) return;
        done = true;
        clearTimeout(timer);
        console.log('[NetworkLogic] 连接成功, 耗时 ' + (Date.now() - connectStart) + 'ms');
        utils.invokeCallback(cb);
    });
};

NetworkLogic.disconnect = function (autoReconnect){
    NetworkLogic.isManualCloseServerConnection = !autoReconnect;
    Global.NetworkManager.disconnect();
};

NetworkLogic.reconnection = function (cb) {
    let token = cc.sys.localStorage.getItem('token');
    if (!token){
        Global.DialogManager.removeLoadingCircle();
        Global.DialogManager.addPopDialog("与服务器断开连接，请重新登录", function(){
            cc.game.restart();
        });
    }else{
        Global.LoginHelper.reconnection(token, function (data) {
            Global.Utils.invokeCallback(cb, data);
        }, function () {
            Global.Utils.invokeCallback(cb, {code: 1});
            Global.DialogManager.removeLoadingCircle();
        });
    }
};

NetworkLogic.messageCallbackHandler = function (router, data) {
    if (router === 'PopDialogContentPush') {
        if (!!Global.Code[data.code]) {
            Global.DialogManager.addPopDialog(Global.Code[data.code]);
        } else if (!!data.content){
            Global.DialogManager.addPopDialog(data.content);
        } else{
            Global.DialogManager.addPopDialog('游戏错误，错误码：' + data.code);
        }
    } else if (router === 'ServerMessagePush'){
        if (!data.pushRouter){
            console.error('ServerMessagePush push router is invalid', data);
            return;
        }
        messageCallback.emitMessage(data.pushRouter, data);
    } else if (router === 'ServerDisconnection'){
        // 检测是否是系统主动断开连接
        if(data.code === 1000 && !NetworkLogic.isManualCloseServerConnection){
            Global.DialogManager.removeLoadingCircle();
            dialogManager.addPopDialog("服务器主动断开连接，请稍后登录", function(){
                cc.sys.localStorage.setItem("token", "");
                cc.game.restart();
            });
            return;
        }
        // 如果不是手动断开则执行断线重连
        if (!NetworkLogic.isManualCloseServerConnection){
            Global.DialogManager.addLoadingCircle();
            setTimeout(function () {
				Global.DialogManager.removeLoadingCircle();
                NetworkLogic.reconnection(function (data) {
                    if (!data || data.code !== 0){
                        dialogManager.addPopDialog("与服务器断开连接，请重新登录", function(){
                            cc.sys.localStorage.setItem("token", "");
                            cc.game.restart();
                        });
                    }else{
                        NetworkLogic.isManualCloseServerConnection = false;
                    }
                });
            }, 2000);
        }else{
            NetworkLogic.isManualCloseServerConnection = false;
        }
    }
};

NetworkLogic.gameServerHttpRequest = function (route, method, data, cbSuccess, cbFail) {
    let gateAddress = (Global && Global.Constant && Global.Constant.gateServerAddress) ? Global.Constant.gateServerAddress : constant.gateServerAddress;
    let url = gateAddress + route;
    console.log('[NetworkLogic] gameServerHttpRequest url:' + url);
    let params = {
        url: url,
        method: method,
        data: data,
        cb: function (err, response) {
            if (!!err){
                if (!!cbFail){
                    utils.invokeCallback(cbFail, err);
                }else{
                    Global.DialogManager.removeLoadingCircle();
                    Global.DialogManager.addTipDialog("网络异常，请检查网络连接");
                }
            }else{
                if (response.code !== 0){
                    if (!!cbFail){
                        utils.invokeCallback(cbFail, response.code);
                    }else{
                        Global.DialogManager.removeLoadingCircle();
                        Global.DialogManager.addTipDialog(code[response.code] + "");
                    }
                }else{
                    utils.invokeCallback(cbSuccess, response);
                }
            }
        }
    };
    Global.CCHelper.httpRequest(params);
};
