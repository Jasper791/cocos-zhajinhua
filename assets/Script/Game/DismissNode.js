var RoomProto         = require('../API/RoomProto');
var RoomMessageRouter = 'game.gameHandler.roomMessageNotify';

cc.Class({
	extends: cc.Component,
	properties: {
	},

	onLoad: function () {
		Global.MessageCallback.addListener('RoomMessagePush', this);
		this.refrush(this.dialogParameters);
	},

	refrush: function (data) {
		console.log('data', data);
		this.tm = data.tm;
		let item = cc.find('item1', this.node);
		let layout = cc.find('Layout', this.node);
		for (let node of layout.children) {
			node.destroy();
		}

		let dismissRejected = false; // 本次刷新中，是否有玩家明确拒绝了解散

		for (let i = 0; i < data.nameArr.length; ++i) {
			if (!data.nameArr[i]) {
				// 跳过空座位：nameArr[i] 可能是 null，也可能是空字符串 ""，
				// 用 == null 判断漏掉了空字符串的情况，导致空座位也会去加载不存在的头像资源
				continue;
			}
			let node = cc.instantiate(item);
			node.parent = layout;
			node.active = true;
			node.y = 0;

			cc.find('name', node).getComponent(cc.Label).string = data.nameArr[i] || '';

			let jiesanNode = cc.find('jiesan', node);
			// NOTE: 需要在 item1 预制体中新增一个"拒绝解散"标识节点，命名为 jujue_flag
			// （名字可按实际项目预制体结构调整），用于和"未表态"状态区分开
			let jujueNode = cc.find('jujue_flag', node);

			if (data.chairIDArr[i] == null) {
				// 尚未表态：两个状态图标都不显示
				jiesanNode.active = false;
				if (jujueNode) jujueNode.active = false;
			}
			else if (data.chairIDArr[i] == true) {
				// 已同意解散
				jiesanNode.active = true;
				if (jujueNode) jujueNode.active = false;
			}
			else {
				// 已明确拒绝解散：单独标识，不与"未表态"混淆
				jiesanNode.active = false;
				if (jujueNode) jujueNode.active = true;
				dismissRejected = true;
			}

			cc.find('online', node).getComponent(cc.Label).string = data.onlineArr[i] ? '在线' : '离线';
			Global.CCHelper.updateSpriteFrame(data.avatarArr[i], cc.find('head', node).getComponent(cc.Sprite));
		}

		if (data.chairIDArr[this.dialogParameters.myChairID] == true) {
			cc.find('jujue', this.node).active = false;
			cc.find('tongyi', this.node).active = false;
		}

		this.scheduleOnce(() => {
			if (layout.width >= 500) {
				cc.find('bg', this.node).width = layout.width + 100;
			}
		}, 0);

		// 等所有玩家状态都渲染完成之后，如果有人拒绝解散，再关闭弹窗
		// 延迟一小段时间，让所有客户端都能看清"谁拒绝了"这个状态，而不是弹窗突然消失
		if (dismissRejected) {
			this.scheduleOnce(() => {
				Global.DialogManager.destroyDialog('Game/DismissNode');
			}, 1);
		}
	},

	messageCallbackHandler: function(router, msg) {
		if (router === 'RoomMessagePush') {
			if(msg.type === RoomProto.ASK_FOR_DISMISS_PUSH) {
				this.refrush(msg.data);
			}
			else if(msg.type === RoomProto.ROOM_DISMISS_PUSH) {
				Global.DialogManager.destroyDialog('Game/DismissNode');
			}
		}
	},

	onButtonClick: function (event, param) {
		if (param == 'tongyi') {
			Global.NetworkManager.notify(RoomMessageRouter, RoomProto.getAskForDismissNotifyData(true));
		}
		else if (param == 'jujue') {
			Global.NetworkManager.notify(RoomMessageRouter, RoomProto.getAskForDismissNotifyData(false));
		}
	},

	onDestroy: function () {
		Global.MessageCallback.removeListener('RoomMessagePush', this);
	},

	update: function (dt) {
		this.tm -= dt;
		let label = cc.find('second', this.node).getComponent(cc.Label);
		label.string = Math.floor(this.tm)+'秒';
		if (this.tm < 0) {
			Global.DialogManager.destroyDialog('Game/DismissNode');
		}
	},
});
