// Learn cc.Class:
//  - https://docs.cocos.com/creator/2.4/manual/en/scripting/class.html
// Learn Attribute:
//  - https://docs.cocos.com/creator/2.4/manual/en/scripting/reference/attributes.html
// Learn life-cycle callbacks:
//  - https://docs.cocos.com/creator/2.4/manual/en/scripting/life-cycle-callbacks.html

cc.Class({
    extends: cc.Component,

    properties: {
        // === 子节点引用（可不填，脚本自动按名查找） ===
        toggle: {
            default: null,
            type: cc.Node,
            tooltip: "子节点 toggle，不填则自动按名称查找"
        },
        checkmark: {
            default: null,
            type: cc.Node,
            tooltip: "勾选图标 toggle/Background/checkmark"
        },
        label: {
            default: null,
            type: cc.Label,
            tooltip: "文字标签 toggle/Label"
        },

        // === 状态配置 ===
        isOn: {
            default: false,
            tooltip: "默认勾选状态"
        },
        onColor: {
            default: new cc.Color(255, 255, 255),
            type: cc.Color,
            tooltip: "开启时文字颜色"
        },
        offColor: {
            default: new cc.Color(120, 120, 120),
            type: cc.Color,
            tooltip: "关闭时文字颜色"
        }
    },

    onLoad () {
        // ✅ 按实际层级自动查找节点，名字一致无需手动拖入
        // 层级: tokenTypeToggle(this.node) -> toggle -> Background / checkmark(与 Background 同级)
        //       tokenTypeToggle(this.node) -> Label(与 toggle 同级)
        if (!this.toggle) {
            this.toggle = this.node.getChildByName("toggle");
        }
        if (!this.checkmark && this.toggle) {
            this.checkmark = this.toggle.getChildByName("checkmark");
        }
        if (!this.label) {
            const labelNode = this.node.getChildByName("Label");
            if (labelNode) {
                this.label = labelNode.getComponent(cc.Label);
            }
        }

        // 监听点击切换状态
        this.node.on(cc.Node.EventType.TOUCH_END, this.ToggleState, this);
    },

    start () {
        this.RefreshUI();
    },

    onDestroy () {
        this.node.off(cc.Node.EventType.TOUCH_END, this.ToggleState, this);
    },

    // 切换状态
    ToggleState () {
        this.isOn = !this.isOn;
        this.RefreshUI();
        // 外部可监听：toggle.onStateChanged = function(isOn){ ... }
        if (typeof this.onStateChanged === "function") {
            this.onStateChanged(this.isOn);
        }
    },

    // 外部直接设置状态
    SetState (isOn) {
        this.isOn = isOn;
        this.RefreshUI();
    },

    // 更新界面
    RefreshUI () {
        if (this.checkmark) {
            this.checkmark.active = this.isOn;
        }
        // if (this.label) {
        //     this.label.node.color = this.isOn ? this.onColor : this.offColor;
        // }
    }
});
