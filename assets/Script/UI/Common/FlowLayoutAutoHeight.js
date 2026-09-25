/**
 * heiht 自动 , 内容自动换行
 */
cc.Class({
    extends: cc.Component,

    properties: {
        spacingX: { default: 10, tooltip: "子元素水平间距" },
        spacingY: { default: 10, tooltip: "子元素垂直间距" },
        paddingLeft: { default: 0, tooltip: "容器左内边距" },
        paddingRight: { default: 0, tooltip: "容器右内边距" },
        paddingTop: { default: 0, tooltip: "容器上内边距" },
        paddingBottom: { default: 0, tooltip: "容器下内边距" }
    },

    onLoad: function () {
        // 延迟一帧刷新，避免布局未初始化
        this.scheduleOnce(function () {
            this.refreshLayout();
        }, 0);
    },

    onEnable: function () {
        this.node.on(cc.Node.EventType.CHILD_ADDED, this.refreshLayout, this);
        this.node.on(cc.Node.EventType.CHILD_REMOVED, this.refreshLayout, this);
    },

    onDisable: function () {
        this.node.off(cc.Node.EventType.CHILD_ADDED, this.refreshLayout, this);
        this.node.off(cc.Node.EventType.CHILD_REMOVED, this.refreshLayout, this);
    },

    refreshLayout: function () {
        var containerWidth = this.node.width - this.paddingLeft - this.paddingRight;
        if (containerWidth <= 0) return;

        var curX = 0;
        var curY = 0;
        var rowMaxHeight = 0;
        var totalHeight = 0;
        var isFirst = true;

        // 只处理激活的子元素
        var children = this.node.children.filter(function (n) {
            return n.active;
        });

        for (var i = 0; i < children.length; i++) {
            var child = children[i];
            // 强制更新尺寸缓存
            child.getBoundingBox();

            var cw = child.width;
            var ch = child.height;

            // 判断是否需要换行
            if (!isFirst && curX + cw > containerWidth) {
                curX = 0;
                curY += rowMaxHeight + this.spacingY;
                rowMaxHeight = 0;
            }

            // 子元素锚点统一设为左上，排版更稳定
            child.setAnchorPoint(0, 1);
            child.x = this.paddingLeft + curX;
            child.y = -this.paddingTop - curY;

            // 更新行状态
            curX += cw + this.spacingX;
            rowMaxHeight = Math.max(rowMaxHeight, ch);
            isFirst = false;
        }

        // 计算并设置容器高度
        if (children.length > 0) {
            totalHeight = curY + rowMaxHeight + this.paddingTop + this.paddingBottom;
            this.node.height = totalHeight;
        } else {
            this.node.height = 0;
        }
    }
});