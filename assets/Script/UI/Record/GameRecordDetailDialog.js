let HallAPI = require('../../API/HallAPI');

cc.Class({
    extends: cc.Component,

    properties: {
        roomID: cc.Label,
        timeLabel: cc.Label,
        recordItem: cc.Prefab,
        listContent: cc.Node,
        gameName: cc.Label,
		btnVideo: cc.Node,
    },

    // LIFE-CYCLE CALLBACKS:

    onLoad () {
        // ========== 修复"查看战绩打开预制体直接崩溃/循环 create-destroy" ==========
        // 根因:
        //   1) GameRecordDetailItem.prefab 根节点上挂载的 UserScoreItemCtrl 组件, 其 __type__ UUID
        //      与当前 UserScoreItemCtrl.js.meta uuid 不一致(脚本重命名/git回滚后meta重新生成),
        //      导致 getComponent("UserScoreItemCtrl") 返回 null → ctrl.initWidget(...) 直接 throw TypeError.
        //   2) gameRecord 或 userList 缺失时没有任何保护 → for(i<10) gameRecord.userList[i] 读 undefined.
        //   3) createTime 可能为 null 或 Date.format 不存在 (某些浏览器/微信环境未加载扩展) → throw.
        // 这里: 参数全量判空 + getComponent 为空时 cc.find 手动渲染兜底, 保证预制体"即使脚本挂载丢了也能显示".
        try {
            if (!this.dialogParameters || !this.dialogParameters.gameRecord) {
                cc.warn('[GameRecordDetailDialog] dialogParameters.gameRecord missing');
                this.gameRecord = {};
            } else {
                this.gameRecord = this.dialogParameters.gameRecord;
            }
            let gameRecord = this.gameRecord;
            let bigWinUidArr = (this.dialogParameters && this.dialogParameters.bigWinUidArr) || [];

            if (!this.recordItem || !this.recordItem instanceof cc.Prefab) {
                cc.warn('[GameRecordDetailDialog] recordItem prefab ref is null/not Prefab in inspector');
            }
            if (!this.listContent) {
                cc.warn('[GameRecordDetailDialog] listContent node ref is null in inspector');
            }

            let userList = (gameRecord && Array.isArray(gameRecord.userList)) ? gameRecord.userList : [];
            let maxRow = 10;
            let rowCount = Math.min(maxRow, Math.max(userList.length, maxRow));
            for (let i = 0; i < rowCount; ++i) {
                let node = null;
                try { node = this.recordItem ? cc.instantiate(this.recordItem) : null; }
                catch (instantiateErr) {
                    cc.error('[GameRecordDetailDialog] instantiate recordItem fail:', instantiateErr);
                    node = null;
                }
                if (!node) { continue; }
                let userInfo = (i < userList.length) ? userList[i] : null;
                let ctrl = null;
                try { ctrl = node.getComponent("UserScoreItemCtrl"); }
                catch (getCompErr) { ctrl = null; }
                if (ctrl && typeof ctrl.initWidget === 'function') {
                    // 正常路径: prefab 挂载的组件能工作
                    try { ctrl.initWidget(userInfo, bigWinUidArr); }
                    catch (e) { cc.error('[GameRecordDetailDialog] ctrl.initWidget throw:', e); }
                } else {
                    // ========== 兜底路径 (Ctrl 挂载缺失或为空): 手动按 cc.find 路径写值 ==========
                    //   GameRecordDetailItem.prefab 节点名: avatar / img_big_win / nickname / uid / score
                    try { this._renderItemManually(node, userInfo, bigWinUidArr); }
                    catch (e2) { cc.error('[GameRecordDetailDialog] manual render fail:', e2); }
                }
                if (this.listContent) {
                    node.parent = this.listContent;
                }
            }

            // ===== 游戏类型名称 / 按钮显示 =====
            let gameTypeLabel = '';
            if (gameRecord.gameType === Global.Enum.gameType.NN){
                gameTypeLabel = "牛牛";
            } else if (gameRecord.gameType === Global.Enum.gameType.DGN){
                gameTypeLabel = "斗公牛";
            } else if (gameRecord.gameType === Global.Enum.gameType.SZ){
                gameTypeLabel = "赢三张";
            } else if (gameRecord.gameType === Global.Enum.gameType.PDK){
                gameTypeLabel = "跑得快";
            } else if (gameRecord.gameType === Global.Enum.gameType.SG){
                gameTypeLabel = "三公";
            } else if (gameRecord.gameType === Global.Enum.gameType.ZNMJ){
                gameTypeLabel = "红中麻将";
                if (this.btnVideo) { this.btnVideo.active = true; }
            }
            if (this.gameName) { this.gameName.string = gameTypeLabel; }

            // ===== 时间: try/catch 处理 Date.format 扩展缺失 / createTime null =====
            let timeLabelStr = '时间：—';
            try {
                if (gameRecord.createTime != null && gameRecord.createTime !== '') {
                    var d = new Date(gameRecord.createTime);
                    // 优先用扩展的 format(), 没有就手动拼
                    if (d && typeof d.format === 'function') {
                        timeLabelStr = '时间：' + d.format("yy-MM-dd hh:mm:ss");
                    } else {
                        function pad(n){return n<10 ? '0'+n : ''+n;}
                        var yy = String(d.getFullYear()).slice(-2);
                        timeLabelStr = '时间：' + yy + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate())
                            + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
                    }
                }
            } catch (e) { cc.warn('[GameRecordDetailDialog] format createTime fail:', e, 'raw=', gameRecord.createTime); }
            if (this.timeLabel) { this.timeLabel.string = timeLabelStr; }

            const _gameId = gameRecord.roomID || gameRecord.roomId || ''
            if (this.roomID) {
                this.roomID.string = "房号:" + (_gameId);
            }
        } catch (onLoadOuterErr) {
            // 最后一层兜底: onLoad 任何未捕获异常都不让它 throw 到 DialogManager 里 destroy dialog
            cc.error('[GameRecordDetailDialog] onLoad uncaught error:', onLoadOuterErr);
        }
    },

    // 当 GameRecordDetailItem 预制体上的 UserScoreItemCtrl 组件因为 UUID 不一致而 getComponent 返回 null 时,
    // 走这个手动渲染函数, 直接按节点路径赋值. 节点名与预制体严格对应:
    //   - avatar    (cc.Sprite)
    //   - img_big_win (cc.Node, bigWinNode)
    //   - nickname  (cc.Label, 子节点 label)
    //   - uid       (cc.Label, 子节点 label)
    //   - score     (cc.Label, 子节点 label)
    _renderItemManually: function(node, userInfo, bigWinList) {
        if (!node) return;
        var avatarEl   = cc.find('avatar', node);
        var bigWinEl   = cc.find('img_big_win', node);
        var nicknameEl = cc.find('nickname', node);
        var uidEl      = cc.find('uid', node);
        var scoreEl    = cc.find('score', node);
        // userInfo 为空: 全部隐藏占位 (与 UserScoreItemCtrl.initWidget else 分支一致)
        if (!userInfo) {
            [uidEl, nicknameEl, scoreEl, avatarEl, bigWinEl].forEach(function(el){
                if (el) { el.active = false; }
            });
            return;
        }
        var scoreVal = 0;
        if (typeof userInfo.score === 'number') { scoreVal = userInfo.score; }
        else if (typeof userInfo.score === 'string' && userInfo.score !== '') {
            scoreVal = parseInt(userInfo.score, 10);
            if (isNaN(scoreVal)) scoreVal = 0;
        }
        // uid
        if (uidEl) {
            var uidLbl = uidEl.getComponent(cc.Label);
            if (uidLbl) { uidLbl.string = 'ID:' + (userInfo.uid != null ? String(userInfo.uid) : ''); }
            uidEl.active = true;
        }
        // nickname
        if (nicknameEl) {
            var nickLbl = nicknameEl.getComponent(cc.Label);
            if (nickLbl) { nickLbl.string = (userInfo.nickname != null) ? String(userInfo.nickname) : ''; }
            nicknameEl.active = true;
        }
        // score: 正数显示为"1000"(原逻辑直接写数字, 不强制 +; 赢三张/SZ 用户一般期望 +, 但原脚本没加, 保持一致)
        if (scoreEl) {
            var scoreLbl = scoreEl.getComponent(cc.Label);
            if (scoreLbl) { scoreLbl.string = String(scoreVal); }
            scoreEl.active = true;
        }
        // avatar
        if (avatarEl) {
            var avatarSprite = avatarEl.getComponent(cc.Sprite);
            if (avatarSprite && userInfo.avatar) {
                Global.CCHelper.updateSpriteFrame(userInfo.avatar, avatarSprite);
            }
            avatarEl.active = true;
        }
        // bigWin: 在 bigWinList 中且 score>0 才显示大赢家图标
        if (bigWinEl) {
            var isBigWin = false;
            if (Array.isArray(bigWinList) && bigWinList.length > 0 && scoreVal > 0) {
                var uidStr = String(userInfo.uid);
                for (var k = 0; k < bigWinList.length; k++) {
                    if (String(bigWinList[k]) === uidStr) { isBigWin = true; break; }
                }
            }
            bigWinEl.active = isBigWin;
        }
    },

    onBtnClick: function (event, param) {
        Global.AudioManager.playCommonSoundClickButton();
        switch (param) {
            case 'close':
                Global.DialogManager.destroyDialog(this);
                break;
            case 'review':
                if (this.gameRecord.gameType === Global.Enum.gameType.SZ){
                    Global.DialogManager.createDialog('Game/Sanzhang/SZReview', {list: JSON.parse(this.gameRecord.detail)});
                }else if (this.gameRecord.gameType === Global.Enum.gameType.NN){
                    Global.DialogManager.addTipDialog('牛牛游戏已下线');
                }else if (this.gameRecord.gameType === Global.Enum.gameType.DGN){
                    Global.DialogManager.addTipDialog('斗牛游戏已下线');
                }else if (this.gameRecord.gameType === Global.Enum.gameType.SG){
                    Global.DialogManager.addTipDialog('三公游戏已下线');
                }else if (this.gameRecord.gameType === Global.Enum.gameType.PDK){
                    Global.DialogManager.addTipDialog('跑得快游戏已下线');
                }else if (this.gameRecord.gameType === Global.Enum.gameType.ZNMJ){
                    Global.DialogManager.addTipDialog('麻将游戏已下线');
                } else {
                    Global.DialogManager.addTipDialog('游戏已下线');
                }
                break;
			case 'video':
                // 仅炸金花(SZ)精简版，无视频回放功能
                Global.DialogManager.addTipDialog('暂不支持视频回放');
				break;
		}
	}
});
