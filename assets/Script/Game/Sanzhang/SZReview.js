let SZLogic = require('./SZLogic');

cc.Class({
	extends: cc.Component,
	properties: {
		itemNode: cc.Node,
		layout: cc.Node,
		bureau: cc.Label,
	},

	onLoad: function () {
		this.curIndex = 0;
		this.list = this.dialogParameters.list;
		// 总局数：优先用外部传入的 totalRound，没有就用 list 长度
		this.totalRound = this.dialogParameters.totalRound || this.list.length;
		this.refrushLayout();
	},

	refrushLayout: function () {
		// 显示 "当前局/总局数"，例如 1/6
		this.bureau.string = (this.curIndex + 1) + '/' + this.totalRound;
		let dataArray = this.list[this.curIndex];
		for (let node of this.layout.children) {
			node.destroy();
		}
		for (let i = 0; i < dataArray.length; ++i) {
			let data = dataArray[i];
			let node = cc.instantiate(this.itemNode);
			node.active = true;
			cc.find('bg1', node).active = (i % 2 == 0);
			cc.find('bg2', node).active = (i % 2 == 1);
			for (let i = 0; i < data.cards.length; ++i) {
				let cardNode = cc.find('card' + (i + 1), node);
				Global.CCHelper.updateSpriteFrame('Game/Cards/' + data.cards[i], cardNode.getComponent(cc.Sprite));
			}
			let cardType = SZLogic.getCardsType(data.cards);
			let urls = ['', 'danzhang', 'duizi', 'shunzi', 'jinhua', 'shunjin', 'baozi'];
			Global.CCHelper.updateSpriteFrame('Game/Sanzhang/' + urls[cardType], cc.find('cardtype', node).getComponent(cc.Sprite));
			let stateNode = cc.find('state', node);
			if (data.winScore < 0) {
				let url = 'Game/Sanzhang/bipaishibai';
				if (data.isAbandon) {
					url = 'Game/Sanzhang/yiqipai';
				}
				Global.CCHelper.updateSpriteFrame(url, stateNode.getComponent(cc.Sprite));
			}
			else {
				stateNode.active = false;
			}
			// ========== 防御性: cc.find 和 getComponent 都可能返回 null ==========
			let pourNode = cc.find('pour', node);
			const { winScore } = data;

			if (pourNode) {
				let lbl = pourNode.getComponent(cc.Label);
				const winScoreStr = winScore > 0 ? `+${parseInt(winScore)}` : `${parseInt(winScore)}`;
				if (lbl) lbl.string = `${winScoreStr}`;
			}
			// if (pourNode) { let lbl = pourNode.getComponent(cc.Label); if (lbl) lbl.string = data.pourScore; }
			// if (data.winScore > 0) {
			// 	let winNode = cc.find('win', node);
			// 	if (winNode) {
			// 		winNode.active = true;
			// 		let lbl = winNode.getComponent(cc.Label);
			// 		if (lbl) lbl.string = '+' + parseInt(data.winScore);
			// 	}
			// 	let loseNode = cc.find('lose', node);
			// 	if (loseNode) loseNode.active = false;
			// }
			// else {
			// 	let loseNode = cc.find('lose', node);
			// 	if (loseNode) {
			// 		loseNode.active = true;
			// 		let lbl = loseNode.getComponent(cc.Label);
			// 		if (lbl) lbl.string = parseInt(data.winScore);
			// 	}
			// 	let winNode = cc.find('win', node);
			// 	if (winNode) winNode.active = false;
			// }
			let avatarNode = cc.find('avatar', node);
			if (avatarNode) {
				let sprite = avatarNode.getComponent(cc.Sprite);
				if (sprite) { Global.CCHelper.updateSpriteFrame(data.avatar, sprite); }
			}
			let nameNode = cc.find('name', node);
			if (nameNode) { let lbl = nameNode.getComponent(cc.Label); if (lbl) lbl.string = data.nickname; }
			let bankerNode = cc.find('banker', node);
			if (bankerNode) bankerNode.active = data.isBanker;
			node.parent = this.layout;
		}
	},

	onLeftClick: function () {
		--this.curIndex;
		if (this.curIndex < 0) {
			this.curIndex = this.list.length - 1;
		}
		this.refrushLayout();
	},

	onRightClick: function () {
		++this.curIndex;
		if (this.curIndex >= this.list.length) {
			this.curIndex = 0;
		}
		this.refrushLayout();
	},

	onClose: function () {
		Global.DialogManager.destroyDialog('Game/Sanzhang/SZReview');
	},
});
