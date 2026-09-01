cc.Class({
    extends: cc.Component,

    properties: {
        recordItem: cc.Prefab,
        listContent: cc.Node,
        emptyNode: cc.Node,
        // ========== 同步 Client 今日修复 (战绩顶栏房号显示) ==========
        roomIDLabel: cc.Label
    },

    // 顶栏房号写入 — 同步 Client: 首次列表返回后若有房号数据 (战绩列表 roomID 字段) 统一写 roomIDLabel
    _writeRoomID: function (recordArr) {
        if (!this.roomIDLabel) { return; }
        var roomID = null;
        try {
            if (Array.isArray(recordArr) && recordArr.length > 0) {
                var first = recordArr[0];
                roomID = first.roomID || first.roomId || first.room_id || first.RoomID || null;
            }
        } catch (_) { roomID = null; }
        this.roomIDLabel.string = '房号：' + (roomID ? roomID : '-');
    },

    // LIFE-CYCLE CALLBACKS:

    onLoad () {
        this.startIndex = 0;
        this.perCount = 5;
        this.maxCount = 10;

        this.unionID = (this.dialogParameters && this.dialogParameters.unionID) || null;
        this.type = (this.dialogParameters && this.dialogParameters.type) || null;

        // 先把顶栏房号置为空占位 (只有接口返回后才写真实房号)
        try { if (this.roomIDLabel) { this.roomIDLabel.string = '房号：-'; } } catch (_) {}
        this.updateList();
    },

    onScrollEvent: function (target, eventType) {
        switch (eventType) {
            case cc.ScrollView.EventType.SCROLL_TO_BOTTOM:
                this.updateList();
                break;
        }
    },

    updateList () {
        if (this.startIndex >= this.maxCount) return;
        let page = Math.floor(this.startIndex / this.perCount) + 1;
        let size = this.perCount;
        let uid = (Global && Global.UserModel) ? Global.UserModel.uid : null;
        
        if (!uid) {
            cc.warn('[GameRecordDialog] uid is empty, cannot query records');
            this.emptyNode.active = true;
            return;
        }
        
        Global.DialogManager.addLoadingCircle();
        Global.API.hall.getGameRecordRequest(uid, page, size, function (data) {
            Global.DialogManager.removeLoadingCircle();
            let recordArr = (data && data.msg && (data.msg.list || data.msg.recordArr)) || [];
            this.maxCount = (data && data.msg && (data.msg.total || data.msg.totalCount)) || 0;
            this.emptyNode.active = (this.maxCount === 0);
            // ========== 同步 Client 今日修复: 写顶栏房号 ==========
            this._writeRoomID(recordArr);
            for (let i = 0; i < recordArr.length; i ++) {
                let record = recordArr[i];
                let item = cc.instantiate(this.recordItem);
                item.parent = this.listContent;
                let ctrl = item.getComponent("GameRecordItemWidgetCtrl");
                if (ctrl) {
                    ctrl.initWidget(record, this.type);
                }
            }
            if (recordArr.length > 0) {
                this.startIndex += recordArr.length;
            }
        }.bind(this), function(err) {
            Global.DialogManager.removeLoadingCircle();
            cc.warn('[GameRecordDialog] getGameRecordRequest failed:', err);
            this.emptyNode.active = true;
        }.bind(this));
    },

    onBtnClick: function (event, param) {
        Global.AudioManager.playCommonSoundClickButton();
        switch (param) {
            case 'close':
                Global.DialogManager.destroyDialog(this);
                break;
        }
    }
});
