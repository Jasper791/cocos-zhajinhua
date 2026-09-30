var RoomProto         = require('../API/RoomProto');
var RoomMessageRouter = 'game.gameHandler.roomMessageNotify';

// 416 AskForDismissStatusPush 的 result 枚举
var DISMISS_RESULT = {
	ALL_AGREE:        1,
	// 2 保留未使用，不要写 case
	TIMEOUT_AGREE:    3,
	REJECTED:         4,
	NOT_ENOUGH_AGREE: 5,
};

// 如果 RoomProto 里还没加常量，先用字面值 416 兜底（建议在 RoomProto 中补上 ASK_FOR_DISMISS_STATUS_PUSH）
var DISMISS_STATUS_PUSH = RoomProto.ASK_FOR_DISMISS_STATUS_PUSH || 416;

cc.Class({
	extends: cc.Component,
	properties: {
	},

	onLoad: function () {
		Global.MessageCallback.addListener('RoomMessagePush', this);
		this.refrush(this.dialogParameters);
	},

	// 413：投票进行中。注意 chairIDArr 元素只会是 true 或 null（不会有 false）
	refrush: function (data) {
		console.log('data', data);
		// tm 现在是"剩余秒数"，每次 413 直接用它重置倒计时，不要自己累计
		this.tm = data.tm;

		let item = cc.find('item1', this.node);
		let layout = cc.find('Layout', this.node);
		for (let node of layout.children) {
			node.destroy();
		}

		// 数组长度 = MaxPlayerCount，按数组长度遍历；空位靠 nameArr[i] 为 "" 跳过
		for (let i = 0; i < data.nameArr.length; ++i) {
			if (!data.nameArr[i]) {
				continue;
			}
			let node = cc.instantiate(item);
			node.parent = layout;
			node.active = true;
			node.y = 0;

			cc.find('name', node).getComponent(cc.Label).string = data.nameArr[i];

			// 已同意才显示同意图标；null = 未表态。拒绝不会走 413，所以不再有"拒绝"状态
			cc.find('jiesan', node).active = (data.chairIDArr[i] === true);

			// onlineArr 现在是真实在线状态：离线玩家头像置灰
			let online = !!data.onlineArr[i];
			cc.find('online', node).getComponent(cc.Label).string = online ? '在线' : '离线';
			let headNode = cc.find('head', node);
			headNode.color = online ? cc.Color.WHITE : cc.color(128, 128, 128);
			Global.CCHelper.updateSpriteFrame(data.avatarArr[i], headNode.getComponent(cc.Sprite));

			// scoreArr 现在有真实积分；预制体里若有 score 节点则渲染（可选）
			let scoreNode = cc.find('score', node);
			if (scoreNode && data.scoreArr) {
				scoreNode.getComponent(cc.Label).string = String(data.scoreArr[i] || 0);
			}
		}

		// 我已经同意了就隐藏按钮（拒绝会直接进 416，不需要处理）
		if (data.chairIDArr[this.dialogParameters.myChairID] === true) {
			cc.find('jujue', this.node).active = false;
			cc.find('tongyi', this.node).active = false;
		}

		this.scheduleOnce(() => {
			if (layout.width >= 500) {
				cc.find('bg', this.node).width = layout.width + 100;
			}
		}, 0);
	},

	// 416：投票结果，成功或失败都会推一次
	onDismissResult: function (data) {
		switch (data.result) {
			case DISMISS_RESULT.ALL_AGREE:
			case DISMISS_RESULT.TIMEOUT_AGREE:
				// 房间已解散
				this.closeDialog();
				this.enterHall();
				break;

			case DISMISS_RESULT.REJECTED:
				this.closeDialog();
				this.clearLocalAgreed();
				// result=4 时 agreeCnt 恒为 0，不要显示"0 票同意"；askChairId = 拒绝者
				this.showToast('玩家 ' + data.askChairId + ' 拒绝了解散');
				break;

			case DISMISS_RESULT.NOT_ENOUGH_AGREE:
				this.closeDialog();
				this.clearLocalAgreed();
				this.showToast('同意人数不足，解散失败');
				// 房间还在，不要 enterHall
				break;
		}
	},

	closeDialog: function () {
		Global.DialogManager.destroyDialog('Game/DismissNode');
	},

	// TODO: 换成项目里实际的回大厅方法。
	// 如果 405 ROOM_DISMISS_PUSH 已经有别处负责回大厅，这里就不要重复调用，避免二次跳转。
	enterHall: function () {
	},

	// TODO: 如果项目里有别处缓存了"我已同意"标记，在这里清掉，否则下次发起状态会错乱
	clearLocalAgreed: function () {
	},

	// TODO: 换成项目里实际的提示方法
	showToast: function (text) {
		console.log('[Dismiss]', text);
	},

	messageCallbackHandler: function(router, msg) {
		if (router === 'RoomMessagePush') {
			if (msg.type === RoomProto.ASK_FOR_DISMISS_PUSH) {
				this.refrush(msg.data);
			}
			else if (msg.type === DISMISS_STATUS_PUSH) {
				this.onDismissResult(msg.data);
			}
			// 405 ROOM_DISMISS_PUSH 不再作为关框/解散信号，一切以 416 为准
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

	// 倒计时只负责显示；归零后不要自己关框/切场景，等 416
	update: function (dt) {
		this.tm = Math.max(0, this.tm - dt);
		let label = cc.find('second', this.node).getComponent(cc.Label);
		label.string = Math.floor(this.tm) + '秒';
	},
});
