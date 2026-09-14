cc.Class({
    extends: cc.Component,

    properties: {
        gameTimeLabel: cc.Label,
        gameName: cc.Label,
        roomID: cc.Label,
        avatar: cc.Sprite,
        winScore: cc.Label,
    },

    start () {

    },

    initWidget(gameRecord, type){
        // ========== 防御 gameRecord 空值 / 字段缺失 ==========
        if (!gameRecord) {
            cc.warn('[GameRecordItemWidgetCtrl] initWidget called with null/undefined gameRecord');
            this.gameRecord = null;
            this.bigWinUidArr = [];
            this.type = type || null;
            return;
        }

        if (gameRecord.address || gameRecord.txHash || gameRecord.transactionHash || gameRecord.status !== undefined) {
            this.gameRecord = gameRecord;
            if (this.gameName) this.gameName.string = gameRecord.symbol || gameRecord.tokenSymbol || '兑换房卡';
            if (this.roomID) this.roomID.string = '数量:' + (gameRecord.amount || gameRecord.roomCards || gameRecord.cardCount || '—');
            if (this.winScore) this.winScore.string = gameRecord.statusText || String(gameRecord.status || '处理中');
            if (this.gameTimeLabel) {
                var exchangeTime = gameRecord.createTime || gameRecord.createdAt || gameRecord.timestamp;
                this.gameTimeLabel.string = '时间：' + (exchangeTime ? new Date(exchangeTime).toLocaleString() : '—');
            }
            this.bigWinUidArr = [];
            this.type = type || null;
            return;
        }

        if (gameRecord.gameType === Global.Enum.gameType.NN){
            this.gameName.string = "牛牛";
        } else if (gameRecord.gameType === Global.Enum.gameType.SZ){
            this.gameName.string = "赢三张";
        } else if (gameRecord.gameType === Global.Enum.gameType.PDK){
            this.gameName.string = "跑得快";
        } else if (gameRecord.gameType === Global.Enum.gameType.SG){
            this.gameName.string = "三公";
        } else if (gameRecord.gameType === Global.Enum.gameType.ZNMJ){
            this.gameName.string = "红中麻将";
        } else if (gameRecord.gameType === Global.Enum.gameType.DGN){
            this.gameName.string = "斗公牛";
        }

        // ===== createTime 容错: Date.format 扩展可能缺失 =====
        try {
            if (gameRecord.createTime != null && gameRecord.createTime !== '') {
                var d = new Date(gameRecord.createTime);
                if (this.gameTimeLabel) {
                    if (d && typeof d.format === 'function') {
                        this.gameTimeLabel.string = "时间：" + d.format("yy-MM-dd hh:mm:ss");
                    } else {
                        function pad(n){return n<10 ? '0'+n : ''+n;}
                        var yy = String(d.getFullYear()).slice(-2);
                        this.gameTimeLabel.string = '时间：' + yy + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate())
                            + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
                    }
                }
            } else if (this.gameTimeLabel) {
                this.gameTimeLabel.string = '时间：—';
            }
        } catch (e) {
            cc.warn('[GameRecordItemWidgetCtrl] format createTime fail:', e, 'raw=', gameRecord.createTime);
            if (this.gameTimeLabel) this.gameTimeLabel.string = '时间：—';
        }
        if (this.roomID) {
            this.roomID.string = "房号:" + (gameRecord.roomID != null ? gameRecord.roomID : '');
        }

        let bigWinScore = 0;
        let userList = Array.isArray(gameRecord.userList) ? gameRecord.userList : [];
        for (let i = 0; i < userList.length; ++i){
            let user_i = userList[i];
            if (!user_i) continue;
            let s = (typeof user_i.score === 'number') ? user_i.score :
                ((typeof user_i.score === 'string' && user_i.score !== '') ? parseInt(user_i.score,10) : 0);
            if (s > bigWinScore) bigWinScore = s;
        }
        let bigWinUidArr = [];
        let bigWinUser = null;
        for (let i = 0; i < userList.length; ++i){
            let user_i = userList[i];
            if (!user_i) continue;
            let s = (typeof user_i.score === 'number') ? user_i.score :
                ((typeof user_i.score === 'string' && user_i.score !== '') ? parseInt(user_i.score,10) : 0);
            if (s === bigWinScore){
                bigWinUidArr.push(user_i.uid);
                if (!bigWinUser) bigWinUser = user_i;
            }
        }
        // 头像: 空值保护, 防止 console.error("load local img fail", undefined)
        if (bigWinUser) {
            var hasValidAvatar = !!(bigWinUser.avatar && typeof bigWinUser.avatar === 'string' && bigWinUser.avatar.length > 0);
            if (this.avatar && hasValidAvatar) {
                try { Global.CCHelper.updateSpriteFrame(bigWinUser.avatar, this.avatar); }
                catch (e) { cc.warn('[GameRecordItemWidgetCtrl] win avatar load fail:', e); }            }
            if (this.winScore) {
                var s2 = (typeof bigWinUser.score === 'number') ? bigWinUser.score :
                    ((typeof bigWinUser.score === 'string' && bigWinUser.score !== '') ? parseInt(bigWinUser.score,10) : 0);
                if (isNaN(s2)) s2 = 0;
                this.winScore.string = String(s2);
            }
        } else if (this.winScore) {
            this.winScore.string = '—';
        }

        this.gameRecord = gameRecord;
        this.bigWinUidArr = bigWinUidArr;
        this.type = type;
    },

    onBtnClick(){
        if (!this.gameRecord) {
            cc.warn('[GameRecordItemWidgetCtrl] onBtnClick but gameRecord is null, skip open detail');
            return;
        }
        Global.DialogManager.createDialog("UI/Record/GameRecordDetailDialog", {
            gameRecord: this.gameRecord,
            bigWinUidArr: this.bigWinUidArr
        });
    }
});
