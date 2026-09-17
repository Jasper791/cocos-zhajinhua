let SZProto     = require('../../Game/Sanzhang/SZProto');
let enumeration = require('../../Constant/enumeration');

cc.Class({
    extends: cc.Component,

    properties: {
        szRuleNode: cc.Node,
        szFangFeiNode: cc.Node,

        addRuleBtnNode: cc.Node,
        addRuleTitleNode: cc.Node,

        createRoomTitleNode: cc.Node,
        diamondCount: cc.Label,

        leftPszToggle: cc.Toggle,
    },

    start () {
        this._isInitializing = true;
        this.gameType = Global.Enum.gameType.SZ; /* 炸金花独立端: 默认选中三张(与prefab默认勾选的SZ Tab一致, 原为null会被"请先选择游戏分类"误拦) */

        this.isAddGameRule = !!this.dialogParameters && !!this.dialogParameters.isAddGameRule;

        // 炸金花默认规则
        this.szGameRule = {
            bureau:         6,
            minPlayerCount: 2,
            maxPlayerCount: 6,
            gameType:       Global.Enum.gameType.SZ,
            gameFrameType:  SZProto.gameType.NONE,
            roundType:      SZProto.roundType.ROUND10,
            fangzuobi:      false,
            addScores:      [1],
            maxScore:       20,
            canTrust:       false,
            canEnter:       false,
            cuopai:         false,
            canWatch:       false,
            yuyin:          false,
            isChat:         true,  /* 聊天对话开关 */
            isReview:       true,  /* 牌局回放开关 */
            baseScore:      1,
        };

        if (!!this.isAddGameRule){
            this.addGameRuleCallback = this.dialogParameters.cb;

            if (this.szFangFeiNode) this.szFangFeiNode.active = false;

            if (this.addRuleBtnNode) this.addRuleBtnNode.active = true;
            if (this.addRuleTitleNode) this.addRuleTitleNode.active = true;
            if (this.createRoomTitleNode) this.createRoomTitleNode.active = false;

            let gameRule = this.dialogParameters.gameRule;
            if (!!gameRule){
                this.setGameRule(gameRule);
            } else {
                //this._hideAllRulePanels();
                this._uncheckAllLeftToggles();
                this._updateCreateButtonState(false);
                if (this.diamondCount) this.diamondCount.string = '请先选择游戏';
            }
        } else {
            //this._hideAllRulePanels();
            this._uncheckAllLeftToggles();
            this._updateCreateButtonState(false);
            if (this.diamondCount) this.diamondCount.string = '请先选择游戏';
        }
        this._isInitializing = false;
    },

    _hideAllRulePanels: function () {
        try {
            if (this.szRuleNode) this.szRuleNode.active = false;
        } catch(e) { cc.warn('[CreateRoomDialog] _hideAllRulePanels err:', e); }
    },

    _uncheckAllLeftToggles: function () {
        try {
            if (this.leftPszToggle) this.leftPszToggle.isChecked = false;
        } catch(e) { cc.warn('[CreateRoomDialog] _uncheckAllLeftToggles err:', e); }
    },

    _updateCreateButtonState: function (enabled) {
        try {
            var createBtnNode = null;
            var rightNode = cc.find('bg/frameBg/right', this.node);
            if (rightNode && rightNode.children && rightNode.children.length > 0) {
                var oranges = [];
                for (var ci = 0; ci < rightNode.children.length; ci++) {
                    var ch = rightNode.children[ci];
                    if (ch && ch.name === 'btn_common_orange') oranges.push(ch);
                }
                if (oranges.length === 1) {
                    createBtnNode = oranges[0];
                } else if (oranges.length > 1) {
                    oranges.sort(function (a, b) { return (b.y || 0) - (a.y || 0); });
                    createBtnNode = oranges[0];
                }
            }
            this._createBtnNode = createBtnNode || this._createBtnNode;
            var btnComp = null;
            if (this._createBtnNode) {
                btnComp = this._createBtnNode.getComponent(cc.Button);
                if (btnComp) btnComp.interactable = !!enabled;
                this._createBtnNode.opacity = enabled ? 255 : 140;
            }
            if (this.isAddGameRule && this.addRuleBtnNode) {
                var addBtnComp = this.addRuleBtnNode.getComponent(cc.Button);
                if (!addBtnComp) {
                    var innerBtn = this.addRuleBtnNode.getComponentInChildren ?
                        this.addRuleBtnNode.getComponentInChildren(cc.Button) : null;
                    if (innerBtn) addBtnComp = innerBtn;
                }
                if (addBtnComp) addBtnComp.interactable = !!enabled;
            }
        } catch(e) { cc.warn('[CreateRoomDialog] _updateCreateButtonState err:', e); }
    },

    setGameRule: function (gameRule) {
        var wasInit = !!this._isInitializing;
        this._isInitializing = true;
        this.gameType = gameRule.gameType;

        if (this.gameType == Global.Enum.gameType.SZ) {
            if (this.szRuleNode) this.szRuleNode.active = true;
            this.setSZGameRule(gameRule);
            if (this.leftPszToggle) this.leftPszToggle.isChecked = true;
        }

        if (!wasInit) this._isInitializing = false;
        try { this.updateDiamondCount(this.gameType); } catch(_) {}
        this._updateCreateButtonState(true);
    },

    // onGameTypeClick: function (event, param) {
    //     if (this._isInitializing) { return; }
    //     if (param == 'SZ') {
    //         this.gameType = Global.Enum.gameType.SZ;
    //         if (this.szRuleNode) this.szRuleNode.active = true;
    //     } else {
    //         cc.warn('[CreateRoomDialog] onGameTypeClick unknown param:', param);
    //         return;
    //     }
    //     this._updateCreateButtonState(true);
    //     this.updateDiamondCount(this.gameType);
    // },

    onBtnClk: function (event, param) {
        Global.AudioManager.playCommonSoundClickButton();
        switch (param) {
            case 'close':
                Global.DialogManager.destroyDialog(this);
                break;
            case 'createRoom':
                if (this.gameType == null || this.gameType === undefined) {
                    Global.DialogManager.addTipDialog("请先选择游戏分类");
                    return;
                }
                let gameRule = {};
                if (this.gameType == Global.Enum.gameType.SZ) {
                    gameRule = this.szGameRule;
                } else {
                    Global.DialogManager.addTipDialog("请先选择正确的游戏分类");
                    return;
                }
                if (!!this.isAddGameRule){
                    this.addGameRuleCallback(this.gameType, gameRule);
                    Global.DialogManager.destroyDialog(this);
                } else{
                    Global.DialogManager.addLoadingCircle();
                    gameRule.roomType = this.gameType;
                    if (!gameRule.payType) gameRule.payType = Global.Enum.roomPayType.AAZHIFU;
                    Global.API.hall.createRoomRequest(gameRule, null, 1);
                }
                break;
        }
    },

    /*
     * 炸金花规则按钮
     */
    onSZRuleButtonClick: function (event, param) {
        console.log('onSZRuleButtonClick', param);
        if (param.indexOf('bureau') != -1) {
            this.szGameRule.bureau = parseInt(param.split('_')[1]);
            this.updateDiamondCount(Global.Enum.gameType.SZ);
        }
        else if(param.indexOf('member') != -1) {
            this.szGameRule.maxPlayerCount = parseInt(param.slice(6));
            this.updateDiamondCount(Global.Enum.gameType.SZ);
        }
        else if (param.indexOf('ROUND') != -1) {
            this.szGameRule.roundType = SZProto.roundType[param];
        }
        else if(['1-4', '3-12', '5-20'].indexOf(param) != -1) {
            let array = param.split('-');
            for (let i = 0; i < array.length; ++i) {
                array[i] = parseInt(array[i]);
            }
            this.szGameRule.maxScore = array.pop();
            this.szGameRule.addScores = array;
        }
        else if(param == 'jinren') {
            this.szGameRule.canEnter = event.isChecked;
        }
        else if(param == 'guanzhan') {
            this.szGameRule.canWatch = event.isChecked;
        }
        else if(param == 'cuopai') {
            this.szGameRule.cuopai = event.isChecked;
        }
        else if(param == 'tuoguan') {
            this.szGameRule.canTrust = event.isChecked;
        }
        else if(['NONE', 'MEN1', 'MEN2', 'MEN3'].indexOf(param) != -1) {
            this.szGameRule.gameFrameType = SZProto.gameType[param];
        }
        else if(param == 'yuyin') {
            this.szGameRule.yuyin = event.isChecked;
        }
        else if(param == 'chat') {
            this.szGameRule.isChat = event.isChecked;
        }
        else if(param == 'huifang') {
            this.szGameRule.isReview = event.isChecked;
        }
        else if(param == 'fangzuobi') {
            this.szGameRule.fangzuobi = event.isChecked;
        }
        console.log('this.szGameRule', this.szGameRule);
    },

    updateDiamondCount: function (gameType) {
        if (gameType === Global.Enum.gameType.SZ){
            let gameRule = this.szGameRule;
            let maxPlayerCount = gameRule.maxPlayerCount;
            let bureau = gameRule.bureau;
            let diamondCount = 0;
            if (bureau === 6){
                diamondCount = maxPlayerCount;
            } else if (bureau === 10){
                diamondCount = maxPlayerCount * 2;
            } else if (bureau === 15){
                diamondCount = maxPlayerCount * 3;
            } else if (bureau === 20){
                diamondCount = maxPlayerCount * 4;
            }
            gameRule.payDiamond = diamondCount;
            if (this.diamondCount) this.diamondCount.string = diamondCount;
        }
    },

    setSZGameRule: function (gameRule) {
        this.szGameRule = gameRule;
        if (!this.szRuleNode) return;

        /* 局数 */
        let toggle = cc.find('bureauNumber/ToggleContainer/toggle1', this.szRuleNode);
        if (this.szGameRule.bureau == 10) {
            toggle = cc.find('bureauNumber/ToggleContainer/toggle2', this.szRuleNode);
        }
        else if (this.szGameRule.bureau == 15) {
            toggle = cc.find('bureauNumber/ToggleContainer/toggle3', this.szRuleNode);
        }
        else if (this.szGameRule.bureau == 20) {
            toggle = cc.find('bureauNumber/ToggleContainer/toggle4', this.szRuleNode);
        }
        if (toggle) toggle.getComponent(cc.Toggle).isChecked = true;

        /* 人数 */
        toggle = cc.find('renshu/ToggleContainer/toggle1', this.szRuleNode);
        if (this.szGameRule.maxPlayerCount == 8) {
            toggle = cc.find('renshu/ToggleContainer/toggle2', this.szRuleNode);
        }
        else if (this.szGameRule.maxPlayerCount == 10) {
            toggle = cc.find('renshu/ToggleContainer/toggle3', this.szRuleNode);
        }
        if (toggle) toggle.getComponent(cc.Toggle).isChecked = true;

        /* 下注分 */
        toggle = cc.find('difen/ToggleContainer/toggle1', this.szRuleNode);
        if (this.szGameRule.maxScore == 12) {
            toggle = cc.find('difen/ToggleContainer/toggle2', this.szRuleNode);
        }
        else if (this.szGameRule.maxScore == 20) {
            toggle = cc.find('difen/ToggleContainer/toggle3', this.szRuleNode);
        }
        if (toggle) toggle.getComponent(cc.Toggle).isChecked = true;

        /* 轮数 */
        toggle = cc.find('lunshu/ToggleContainer/toggle1', this.szRuleNode);
        if (this.szGameRule.roundType == SZProto.roundType.ROUND15) {
            toggle = cc.find('lunshu/ToggleContainer/toggle2', this.szRuleNode);
        }
        else if (this.szGameRule.roundType == SZProto.roundType.ROUND20) {
            toggle = cc.find('lunshu/ToggleContainer/toggle3', this.szRuleNode);
        }
        if (toggle) toggle.getComponent(cc.Toggle).isChecked = true;

        /* 玩法 */
        toggle = cc.find('wanfa/ToggleContainer/toggle0', this.szRuleNode);
        if (this.szGameRule.gameFrameType == SZProto.gameType.MEN1) {
            toggle = cc.find('wanfa/ToggleContainer/toggle1', this.szRuleNode);
        }
        else if (this.szGameRule.gameFrameType == SZProto.gameType.MEN2) {
            toggle = cc.find('wanfa/ToggleContainer/toggle2', this.szRuleNode);
        }
        else if (this.szGameRule.gameFrameType == SZProto.gameType.MEN3) {
            toggle = cc.find('wanfa/ToggleContainer/toggle3', this.szRuleNode);
        }
        if (toggle) toggle.getComponent(cc.Toggle).isChecked = true;

        /* 高级 */
        let cuopaiNode = cc.find('gaoji/cuopai', this.szRuleNode);
        if (cuopaiNode) cuopaiNode.getComponent(cc.Toggle).isChecked = this.szGameRule.cuopai;
        let tuoguanNode = cc.find('gaoji/tuoguan', this.szRuleNode);
        if (tuoguanNode) tuoguanNode.getComponent(cc.Toggle).isChecked = this.szGameRule.canTrust;
        let jinrenNode = cc.find('gaoji/jinren', this.szRuleNode);
        if (jinrenNode) jinrenNode.getComponent(cc.Toggle).isChecked = this.szGameRule.canEnter;
        let guanzhanNode = cc.find('gaoji/guanzhan', this.szRuleNode);
        if (guanzhanNode) guanzhanNode.getComponent(cc.Toggle).isChecked = this.szGameRule.canWatch;
        let yuyinNode = cc.find('gaoji/yuyin', this.szRuleNode);
        if (yuyinNode) yuyinNode.getComponent(cc.Toggle).isChecked = this.szGameRule.yuyin;
        let chatNode = cc.find('gaoji/chat', this.szRuleNode);
        if (chatNode) chatNode.getComponent(cc.Toggle).isChecked = (this.szGameRule.isChat !== false);
        let huifangNode = cc.find('gaoji/huifang', this.szRuleNode);
        if (huifangNode) huifangNode.getComponent(cc.Toggle).isChecked = (this.szGameRule.isReview !== false);
        let fangzuobiNode = cc.find('gaoji/fangzuobi', this.szRuleNode);
        if (fangzuobiNode) fangzuobiNode.getComponent(cc.Toggle).isChecked = this.szGameRule.fangzuobi;
    },
});
