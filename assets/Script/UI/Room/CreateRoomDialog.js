let SZProto = require('../../Game/Sanzhang/SZProto');
let enumeration = require('../../Constant/enumeration');

/*
 * 规则选项配置 —— 局数 / 人数 / 底分 / 轮数 / 玩法 的单选项由这里配置并动态生成
 * (标题 Label 在 prefab 里, 这里只管选项本身)
 * ------------------------------------------------------------
 * 想增删选项、改文字、改默认值, 只改这里即可, 不用再动 prefab:
 *   key             行标识 (唯一)
 *   content         放这一行选项的容器节点, 对应下面 properties 里的属性名
 *   defaultIndex    默认选中的选项下标 (从 0 开始)
 *   affectsDiamond  选中后是否需要刷新 "消耗房卡*N"
 *   options[]       选项列表:
 *       label       显示文字
 *       values      选中该项时写入 szGameRule 的字段 (可同时写多个字段)
 */
const SZ_RULE_CONFIG = [
    {
        key: 'bureau', content: 'bureauToggleContent', defaultIndex: 0, affectsDiamond: true,
        options: [
            { label: '6局', values: { bureau: 6 } },
            { label: '10局', values: { bureau: 10 } },
            { label: '15局', values: { bureau: 15 } },
            { label: '20局', values: { bureau: 20 } },
        ],
    },
    {
        key: 'renshu', content: 'renshuToggleContent', defaultIndex: 0, affectsDiamond: true,
        options: [
            { label: '2-6人', values: { maxPlayerCount: 6 } },
            { label: '2-8人', values: { maxPlayerCount: 8 } },
            { label: '2-10人', values: { maxPlayerCount: 10 } },
        ],
    },
    {
        key: 'difen', content: 'difenToggleContent', defaultIndex: 0,
        options: [
            { label: '1分', values: { addScores: [1], maxScore: 4 } },
            { label: '3分', values: { addScores: [3], maxScore: 12 } },
            { label: '5分', values: { addScores: [5], maxScore: 20 } },
        ],
    },
    {
        key: 'lunshu', content: 'lunshuToggleContent', defaultIndex: 0,
        options: [
            { label: '10手', values: { roundType: SZProto.roundType.ROUND10 } },
            { label: '15手', values: { roundType: SZProto.roundType.ROUND15 } },
            { label: '20手', values: { roundType: SZProto.roundType.ROUND20 } },
        ],
    },
    {
        key: 'wanfa', content: 'wanfaToggleContent', defaultIndex: 0,
        options: [
            { label: '不闷', values: { gameFrameType: SZProto.gameType.NONE } },
            { label: '闷1轮', values: { gameFrameType: SZProto.gameType.MEN1 } },
            { label: '闷2轮', values: { gameFrameType: SZProto.gameType.MEN2 } },
            { label: '闷3轮', values: { gameFrameType: SZProto.gameType.MEN3 } },
        ],
    },
];

/*
 * "高级" 多选项配置 —— 允许搓牌 / 允许托管 / 中途进人 / 允许观战 由这里配置并动态生成
 * (每一项是一个 CustomCheckBox, 文字在 checkbox 自己的 Label 上)
 * ------------------------------------------------------------
 *   field      对应 szGameRule 里的布尔字段
 *   label      显示文字
 *   defaultOn  规则里没有这个字段时按开启处理 (可省略, 省略即关闭)
 *
 * 想增删选项只改这里. 下面几项默认不显示, 需要时取消注释即可:
 *   { field: 'yuyin',     label: '语音' },
 *   { field: 'isChat',    label: '聊天',     defaultOn: true },
 *   { field: 'isReview',  label: '牌局回放', defaultOn: true },
 *   { field: 'fangzuobi', label: '防作弊' },
 */
const SZ_ADVANCED_CONFIG = [
    { field: 'cuopai', label: '允许搓牌' },
    { field: 'canTrust', label: '允许托管' },
    { field: 'canEnter', label: '中途进人' },
    { field: 'canWatch', label: '允许观战' },
    // { field: 'yuyin', label: '语音' },
    { field: 'isChat', label: '聊天', defaultOn: true },
    { field: 'isReview', label: '牌局回放', defaultOn: true },
    // { field: 'fangzuobi', label: '防作弊' },
];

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

        // 单选项 Prefab (根节点挂 CustomToggole, 根节点锚点建议 (0, 0.5))
        toggolePrefab: cc.Prefab,

        // 五行单选项的容器节点: 标题 Label 留在 prefab 里, 这里只放动态生成的 toggle
        bureauToggleContent: cc.Node,   // 局数
        renshuToggleContent: cc.Node,   // 人数
        difenToggleContent: cc.Node,   // 底分
        lunshuToggleContent: cc.Node,   // 轮数
        wanfaToggleContent: cc.Node,   // 玩法

        // "高级" 多选项: checkbox 的 Prefab (根节点挂 CustomCheckBox, 根节点锚点建议 (0, 0.5))
        checkBoxPrefab: cc.Prefab,
        // "高级" 一排的容器节点: 只放动态生成的 checkbox (标题 "高级:" 请放在容器外面)
        gaojiToggleContent: cc.Node,

        optionWidth: {
            default: 0,
            tooltip: '每个选项占的固定宽度, 各行列对齐用; 0 = 按内容自适应宽度'
        },
    },

    start() {
        this._isInitializing = true;
        this._buildRuleToggles();      /* 动态生成 局数/人数/底分/轮数/玩法 的单选项 */
        this._buildAdvancedCheckBoxes();   /* 动态生成 "高级" 多选项 */
        this.gameType = Global.Enum.gameType.SZ; /* 炸金花独立端: 默认选中三张(与prefab默认勾选的SZ Tab一致, 原为null会被"请先选择游戏分类"误拦) */

        this.isAddGameRule = !!this.dialogParameters && !!this.dialogParameters.isAddGameRule;

        // 炸金花默认规则
        this.szGameRule = {
            // bureau / maxPlayerCount / addScores / maxScore / roundType / gameFrameType
            // 这几项的默认值由 SZ_RULE_CONFIG 的 defaultIndex 决定 (见 _applyRuleDefaults)
            minPlayerCount: 2,
            gameType: Global.Enum.gameType.SZ,
            fangzuobi: false,
            canTrust: false,
            canEnter: false,
            cuopai: false,
            canWatch: false,
            yuyin: false,
            isChat: true,  /* 聊天对话开关 */
            isReview: true,  /* 牌局回放开关 */
            baseScore: 1,
        };
        this._applyRuleDefaults();

        if (!!this.isAddGameRule) {
            this.addGameRuleCallback = this.dialogParameters.cb;

            if (this.szFangFeiNode) this.szFangFeiNode.active = false;

            if (this.addRuleBtnNode) this.addRuleBtnNode.active = true;
            if (this.addRuleTitleNode) this.addRuleTitleNode.active = true;
            if (this.createRoomTitleNode) this.createRoomTitleNode.active = false;

            let gameRule = this.dialogParameters.gameRule;
            if (!!gameRule) {
                this.setGameRule(gameRule);
            } else {
                //this._hideAllRulePanels();
                this._uncheckAllLeftToggles();
                this._updateCreateButtonState(false);
                // if (this.diamondCount) this.diamondCount.string = '请先选择游戏';
            }
        } else {
            //this._hideAllRulePanels();
            this._uncheckAllLeftToggles();
            this._updateCreateButtonState(false);
            // if (this.diamondCount) this.diamondCount.string = '请先选择游戏';
        }

        // 没有传入已有规则时: 让单选项显示默认选中态, 并刷新房卡消耗
        // (传入已有规则时, setGameRule 内部已经同步过)
        if (!(this.isAddGameRule && this.dialogParameters && this.dialogParameters.gameRule)) {
            this._syncRuleToggles();
            this._syncAdvancedToggles();
            this.updateDiamondCount(Global.Enum.gameType.SZ);
        }
        this._isInitializing = false;
    },

    _hideAllRulePanels: function () {
        try {
            if (this.szRuleNode) this.szRuleNode.active = false;
        } catch (e) { cc.warn('[CreateRoomDialog] _hideAllRulePanels err:', e); }
    },

    _uncheckAllLeftToggles: function () {
        try {
            if (this.leftPszToggle) this.leftPszToggle.isChecked = false;
        } catch (e) { cc.warn('[CreateRoomDialog] _uncheckAllLeftToggles err:', e); }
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
        } catch (e) { cc.warn('[CreateRoomDialog] _updateCreateButtonState err:', e); }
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
        try { this.updateDiamondCount(this.gameType); } catch (_) { }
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
                    this._collectAdvancedToggles();
                } else {
                    Global.DialogManager.addTipDialog("请先选择正确的游戏分类");
                    return;
                }
                if (!!this.isAddGameRule) {
                    this.addGameRuleCallback(this.gameType, gameRule);
                    Global.DialogManager.destroyDialog(this);
                } else {
                    Global.DialogManager.addLoadingCircle();
                    gameRule.roomType = this.gameType;
                    if (!gameRule.payType) gameRule.payType = Global.Enum.roomPayType.AAZHIFU;
                    Global.API.hall.createRoomRequest(gameRule, null, 1);
                }
                break;
        }
    },

    /* 把每个高级 checkbox 的当前勾选状态写进 szGameRule (提交前调用) */
    _collectAdvancedToggles: function () {
        if (!this._advToggles) { return; }
        SZ_ADVANCED_CONFIG.forEach(function (cfg) {
            let ck = this._advToggles[cfg.field];
            if (ck) { this.szGameRule[cfg.field] = ck.GetState(); }
        }, this);
    },

    /*
     * 炸金花规则按钮
     */
    onSZRuleButtonClick: function (event, param) {
        // 局数 / 人数 / 底分 / 轮数 / 玩法 / 高级选项 都已改为动态生成,
        // 见 _onRuleOptionChanged 和 _buildAdvancedCheckBoxes.
        // 这个空方法暂时保留, 避免 prefab 里残留的事件绑定报错; 确认没有绑定后可以删除.
    },

    updateDiamondCount: function (gameType) {
        if (gameType === Global.Enum.gameType.SZ) {
            let gameRule = this.szGameRule;
            let maxPlayerCount = gameRule.maxPlayerCount;
            let bureau = gameRule.bureau;
            let diamondCount = bureau === 6 && maxPlayerCount === 6 ? 1 : 2;
            gameRule.payDiamond = diamondCount;
            if (this.diamondCount) this.diamondCount.string = `消耗房卡*${diamondCount}`;
        }
    },

    /* ==================== 规则单选项: 动态生成 ==================== */

    /* 按 SZ_RULE_CONFIG 在各容器节点下生成 toggle (只生成一次) */
    _buildRuleToggles: function () {
        if (this._ruleToggles) { return; }
        if (!this.toggolePrefab) {
            cc.warn('[CreateRoomDialog] toggolePrefab 未绑定, 无法生成规则选项');
            return;
        }
        // 节点必须处于激活状态, CustomToggole.onLoad 才会执行 (SetString 依赖它找到 Label)
        if (this.szRuleNode && !this.szRuleNode.active) { this.szRuleNode.active = true; }

        this._ruleToggles = {};   // key -> [CustomToggole 组件, ...]
        let self = this;

        SZ_RULE_CONFIG.forEach(function (rowCfg) {
            let contentNode = self[rowCfg.content];
            if (!contentNode) {
                cc.warn('[CreateRoomDialog] 容器节点未绑定:', rowCfg.content);
                return;
            }

            // 清掉编辑器里遗留的旧 toggle
            contentNode.removeAllChildren();

            // 容器没有 Layout 时补一个横向布局; 已有 Layout 则沿用你在编辑器里的设置
            let layout = contentNode.getComponent(cc.Layout);
            if (!layout) {
                layout = contentNode.addComponent(cc.Layout);
                layout.type = cc.Layout.Type.HORIZONTAL;
                layout.resizeMode = cc.Layout.ResizeMode.NONE;
                layout.horizontalDirection = cc.Layout.HorizontalDirection.LEFT_TO_RIGHT;
                layout.spacingX = 10;
            }

            let toggles = [];
            rowCfg.options.forEach(function (opt, index) {
                // optionWidth > 0 时, 每个选项放进固定宽度的槽位, 各行的列就是对齐的
                let holder = contentNode;
                if (self.optionWidth > 0) {
                    holder = new cc.Node('slot_' + index);
                    holder.anchorX = 0;
                    holder.setContentSize(self.optionWidth, contentNode.height);
                    holder.parent = contentNode;
                }

                let toggleNode = cc.instantiate(self.toggolePrefab);
                toggleNode.name = 'opt_' + index;
                toggleNode.parent = holder;   // 设置 parent 后 CustomToggole.onLoad 已执行
                if (holder !== contentNode) {
                    toggleNode.anchorX = 0;
                    toggleNode.setPosition(0, 0);
                }

                let ct = toggleNode.getComponent('CustomToggole');
                if (!ct) {
                    cc.warn('[CreateRoomDialog] toggolePrefab 根节点上没有 CustomToggole 组件');
                    return;
                }
                ct.SetString(opt.label);   // 用 SetString, 宽度才会自适应
                ct.SetState(false);
                ct.onStateChanged = function (isOn) {
                    self._onRuleOptionChanged(rowCfg, index, isOn);
                };
                toggles[index] = ct;
            });

            self._ruleToggles[rowCfg.key] = toggles;
            layout.updateLayout();
        });
    },

    /* 某个选项被点击 */
    _onRuleOptionChanged: function (rowCfg, index, isOn) {
        let toggles = this._ruleToggles[rowCfg.key];
        if (!toggles) { return; }
        if (!isOn) {
            // 单选: 不允许把已选中的项取消掉
            toggles[index].SetState(true);
            return;
        }
        toggles.forEach(function (t, i) {
            if (t && i !== index) { t.SetState(false); }
        });
        this._applyRuleOption(rowCfg, rowCfg.options[index]);
    },

    /* 把某个选项的 values 写入 szGameRule */
    _applyRuleOption: function (rowCfg, option) {
        Object.assign(this.szGameRule, JSON.parse(JSON.stringify(option.values)));
        if (rowCfg.affectsDiamond) {
            this.updateDiamondCount(Global.Enum.gameType.SZ);
        }
    },

    /* 把每一行的默认选项写入 szGameRule */
    _applyRuleDefaults: function () {
        SZ_RULE_CONFIG.forEach(function (rowCfg) {
            let opt = rowCfg.options[rowCfg.defaultIndex || 0];
            if (opt) { Object.assign(this.szGameRule, JSON.parse(JSON.stringify(opt.values))); }
        }, this);
    },

    /* 选项的 values 是否和当前规则一致 */
    _isOptionMatch: function (values) {
        let rule = this.szGameRule;
        return Object.keys(values).every(function (k) {
            return JSON.stringify(rule[k]) === JSON.stringify(values[k]);
        });
    },

    /* 按当前 szGameRule 刷新每一行的选中态; 找不到匹配项时退回默认项并写入规则 */
    _syncRuleToggles: function () {
        if (!this._ruleToggles) { return; }
        SZ_RULE_CONFIG.forEach(function (rowCfg) {
            let toggles = this._ruleToggles[rowCfg.key];
            if (!toggles) { return; }

            let idx = -1;
            for (let i = 0; i < rowCfg.options.length; ++i) {
                if (this._isOptionMatch(rowCfg.options[i].values)) { idx = i; break; }
            }
            if (idx < 0) {
                idx = rowCfg.defaultIndex || 0;
                this._applyRuleOption(rowCfg, rowCfg.options[idx]);
            }
            toggles.forEach(function (t, i) {
                if (t) { t.SetState(i === idx); }
            });
        }, this);
    },

    /* ==================== "高级" 多选项: 动态生成 ==================== */

    /* 按 SZ_ADVANCED_CONFIG 生成 checkbox (只生成一次) */
    _buildAdvancedCheckBoxes: function () {
        if (this._advToggles) { return; }
        if (!this.checkBoxPrefab || !this.gaojiToggleContent) {
            cc.warn('[CreateRoomDialog] checkBoxPrefab / gaojiToggleContent 未绑定, 无法生成高级选项');
            return;
        }
        // 节点必须处于激活状态, CustomCheckBox.onLoad 才会执行 (SetString 依赖它找到 Label)
        if (this.szRuleNode && !this.szRuleNode.active) { this.szRuleNode.active = true; }

        this._advToggles = {};   // field -> CustomCheckBox 组件
        let self = this;
        let contentNode = this.gaojiToggleContent;

        // 只清掉旧的 toggle 节点, 容器里其他节点 (比如标题) 不动
        contentNode.children.slice().forEach(function (child) {
            if (child.getComponent(cc.Toggle) || child.getComponent('CustomCheckBox')) {
                child.removeFromParent(true);
                child.destroy();
            }
        });

        // 容器没有任何布局组件时补一个横向布局兜底;
        // 已有 cc.Layout 或自定义换行脚本 FlowLayoutAutoHeight 时都沿用现有的, 不要重复叠加,
        // 否则叠加的 cc.Layout(不换行) 会把 FlowLayoutAutoHeight 算好的换行位置覆盖掉
        let layout = contentNode.getComponent(cc.Layout);
        let flowLayout = contentNode.getComponent('FlowLayoutAutoHeight');
        if (!layout && !flowLayout) {
            layout = contentNode.addComponent(cc.Layout);
            layout.type = cc.Layout.Type.HORIZONTAL;
            layout.resizeMode = cc.Layout.ResizeMode.NONE;
            layout.horizontalDirection = cc.Layout.HorizontalDirection.LEFT_TO_RIGHT;
            layout.spacingX = 20;
        }

        SZ_ADVANCED_CONFIG.forEach(function (cfg) {
            let node = cc.instantiate(self.checkBoxPrefab);
            node.name = 'chk_' + cfg.field;
            node.parent = contentNode;   // 设置 parent 后 CustomCheckBox.onLoad 已执行
            // 注意: parent 赋值这一刻会触发 FlowLayoutAutoHeight 的 CHILD_ADDED 自动刷新,
            // 但此时 SetString 还没调用, 节点宽度还是默认值, 那次自动刷新的结果不准,
            // 所以下面全部生成完之后还要再手动调用一次 refreshLayout() 才是最终正确的排版

            let ck = node.getComponent('CustomCheckBox');
            if (!ck) {
                cc.warn('[CreateRoomDialog] checkBoxPrefab 根节点上没有 CustomCheckBox 组件');
                return;
            }
            ck.SetString(cfg.label);   // 用 SetString, 宽度才会自适应
            ck.SetState(false);
            ck.onStateChanged = function (isOn) {
                self.szGameRule[cfg.field] = isOn;
            };
            self._advToggles[cfg.field] = ck;
        });

        // 生成完立即重新排版, 不等下一帧, 避免首次打开弹窗时还是错位的一行
        if (layout) {
            layout.updateLayout();
        } else if (flowLayout) {
            flowLayout.refreshLayout();
        }
    },

    /* 按当前 szGameRule 刷新每个 checkbox 的勾选态 */
    _syncAdvancedToggles: function () {
        if (!this._advToggles) { return; }
        let rule = this.szGameRule;
        SZ_ADVANCED_CONFIG.forEach(function (cfg) {
            let ck = this._advToggles[cfg.field];
            if (!ck) { return; }
            let v = rule[cfg.field];
            if (v === undefined || v === null) { v = !!cfg.defaultOn; }
            ck.SetState(!!v);
        }, this);
    },

    setSZGameRule: function (gameRule) {
        this.szGameRule = gameRule;
        if (!this.szRuleNode) return;

        /* 局数 / 人数 / 底分 / 轮数 / 玩法: 动态生成的单选项, 按规则回显 */
        this._syncRuleToggles();

        /* 高级: 动态生成的多选项, 按规则回显 */
        this._syncAdvancedToggles();
    },
});
