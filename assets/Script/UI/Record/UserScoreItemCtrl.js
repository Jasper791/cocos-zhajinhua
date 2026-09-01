// Learn cc.Class:
//  - [Chinese] https://docs.cocos.com/creator/manual/zh/scripting/class.html
//  - [English] http://docs.cocos2d-x.org/creator/manual/en/scripting/class.html
// Learn Attribute:
//  - [Chinese] https://docs.cocos.com/creator/manual/zh/scripting/reference/attributes.html
//  - [English] http://docs.cocos2d-x.org/creator/manual/en/scripting/reference/attributes.html
// Learn life-cycle callbacks:
//  - [Chinese] https://docs.cocos.com/creator/manual/zh/scripting/life-cycle-callbacks.html
//  - [English] https://www.cocos2d-x.org/docs/creator/manual/en/scripting/life-cycle-callbacks.html

cc.Class({
    extends: cc.Component,

    properties: {
        uid: cc.Label,
        nickname: cc.Label,
        score: cc.Label,
        avatar: cc.Sprite,
        bigWinNode: cc.Node
    },

    // LIFE-CYCLE CALLBACKS:

    // onLoad () {},

    start () {

    },

    initWidget(userInfo, bigWinList){
        // ========== 空值/判空增强: 防止预制体属性没有绑定 (this.uid === null) 时 throw ==========
        if (!userInfo){
            try {
                if (this.uid && this.uid.node) this.uid.node.active = false;
                if (this.nickname && this.nickname.node) this.nickname.node.active = false;
                if (this.score && this.score.node) this.score.node.active = false;
                if (this.avatar && this.avatar.node) this.avatar.node.active = false;
                if (this.bigWinNode) this.bigWinNode.active = false;
            } catch(_) {}
        }else{
            var uid = (userInfo.uid != null) ? userInfo.uid : '';
            var nickname = (userInfo.nickname != null) ? String(userInfo.nickname) : '';
            var scoreVal = 0;
            if (typeof userInfo.score === 'number') { scoreVal = userInfo.score; }
            else if (typeof userInfo.score === 'string' && userInfo.score !== '') {
                scoreVal = parseInt(userInfo.score, 10);
                if (isNaN(scoreVal)) scoreVal = 0;
            }
            if (this.uid)      this.uid.string      = "ID:" + uid;
            if (this.nickname) this.nickname.string = nickname;
            if (this.score)    this.score.string    = scoreVal;
            // 头像: 只有 userInfo.avatar 非空才尝试加载 (CCHelper.updateSpriteFrame 内也已加了空值保护, 这里双重保险)
            if (this.avatar && userInfo.avatar && typeof userInfo.avatar === 'string' && userInfo.avatar.length > 0) {
                try { Global.CCHelper.updateSpriteFrame(userInfo.avatar, this.avatar); }
                catch (e) { cc.warn('[UserScoreItemCtrl] avatar load fail:', e, userInfo.avatar); }
            }
            if (this.bigWinNode) {
                var isBig = false;
                if (Array.isArray(bigWinList) && scoreVal > 0) {
                    var uidStr = String(uid);
                    for (var i = 0; i < bigWinList.length; i++) {
                        if (String(bigWinList[i]) === uidStr) { isBig = true; break; }
                    }
                }
                this.bigWinNode.active = isBig;
            }
        }
    }
});
