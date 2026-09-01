var SZModel           = require('./SZModel');
var SZProto           = require('./SZProto');
var SZLogic           = require('./SZLogic');
var RoomProto         = require('../../API/RoomProto');
var HallApi           = require('../../API/HallAPI');
var RoomAPI           = require('../../API/RoomAPI');
var RoomMessageRouter = 'game.gameHandler.roomMessageNotify';
var GameMessageRouter = 'game.gameHandler.gameMessageNotify';
cc.Class({
	extends: cc.Component,
	properties: {
	},

	onLoad: function () {
		this.pourNodeArray = [];
		this.areaNode = cc.find('area', this.node);
		this.label = cc.find('pool/Label', this.node);
		// ========== 防御性: label 节点可能不存在, getComponent 可能返回 null ==========
		if (this.label) {
			let lblComp = this.label.getComponent(cc.Label);
			if (lblComp) { this._labelComp = lblComp; }
		}
		// ========== 查找 coinPoin 节点 (筹码投掷终点锚点) ==========
		// coinPoin 在 SZMainDialog 层级下，areaNode 在 PourGolds 下，两者坐标系不同
		// 注意: onLoad 时 this.node.parent 可能为 null (动态实例化时), 所以延迟到 gameInit 再计算坐标
		this.coinPoinLocalPos = null;
		if (this.node && this.node.parent) {
			this.coinPoinNode = cc.find('coinPoin', this.node.parent);
		} else {
			this.coinPoinNode = null;
		}
		this.node.active = false;
		Global.MessageCallback.addListener('RoomMessagePush', this);
		Global.MessageCallback.addListener('GameMessagePush', this);
		Global.MessageCallback.addListener('ReConnectSuccess', this);
	},

	gameInit: function () {
		console.log("SZPourScore gameInit");
		// ========== 每次 gameInit 都重新计算 coinPoinLocalPos, 确保坐标最新 ==========
		if (this.coinPoinNode && this.areaNode) {
			var worldPos = this.coinPoinNode.convertToWorldSpace(cc.v2(0, 0));
			this.coinPoinLocalPos = this.areaNode.convertToNodeSpaceAR(worldPos);
		}
		if (this.pourNodeArray.length > 0) {
			for (let node of this.pourNodeArray) {
				node.destroy();
			}
			this.pourNodeArray = [];
		}
		if (SZModel.getGameStatus() == SZProto.gameStatus.POUR_SCORE || SZModel.getGameStatus() == SZProto.gameStatus.RESULT) {
			this.node.active = true;
			let num = 0;
			for (let scores of SZModel.getPourScores()) {
				if (scores) {
					for (let score of scores) {
						if (!SZModel.getResult()) {
							this.pourScores(null, score);
						}
						num += score;
					}
				}
			}
			// ========== 用 _labelComp 代替直接访问 label.string, 避免 null 访问 ==========
			if (this._labelComp) { this._labelComp.string = '金池：'+num; }
		}
		else {
			this.node.active = false;  
		}
	},

	messageCallbackHandler: function(router, msg) {
		if (!SZModel.getGameInited()) { return; }
		if (router === 'RoomMessagePush') {
			if(msg.type === RoomProto.GET_ROOM_SCENE_INFO_PUSH) {
				this.gameInit();
			}
		}
		else if(router === 'GameMessagePush') {
			if(msg.type === SZProto.GAME_STATUS_PUSH) {
				if (msg.data.gameStatus == SZProto.gameStatus.NONE) {
					/* this.node.active = false; */
					// ========== BUGFIX: 之前 this.label.string = ... 直接给 cc.Node 赋 string 属性,
					// 不会刷新 cc.Label 显示, 导致金池数值永远不变. 改用 _labelComp (onLoad 缓存的 cc.Label 组件) ==========
					if (this._labelComp) { this._labelComp.string = '金池：0'; }
					else if (this.label) {
						var lc = this.label.getComponent(cc.Label);
						if (lc) { lc.string = '金池：0'; }
					}
				}
				else {
					this.node.active = true;
				}
			}
			else if(msg.type === SZProto.GAME_POUR_SCORE_PUSH) {
				this.pourScores(msg.data.chairID, msg.data.score);
				// ========== BUGFIX: 之前 this.label.string = ... 直接给 cc.Node 赋值不生效,
				// 导致玩家每次下注/加注后金池数值都不更新. 改用 _labelComp 刷新 cc.Label.string ==========
				// 服务端 GamePourScorePushDataExtra 第4参数 scores 即 totalPot 总池
				var totalPot = msg.data.scores;
				if (this._labelComp) {
					this._labelComp.string = '金池：' + totalPot;
				} else if (this.label) {
					var lc2 = this.label.getComponent(cc.Label);
					if (lc2) { lc2.string = '金池：' + totalPot; }
				}
			}
			else if(msg.type === SZProto.GAME_RESULT_PUSH) {
				this.winScores(msg.data.result.winners);
			}
		}
	},

	pourScores: function (chairID, score) {
		// 跟注 paid=0 时 (玩家已跟到当前档位, 无需付钱), 仍生成1个最小筹码作为视觉反馈
		// 金池总额由服务端 msg.data.scores 决定, 此处仅做动画不影响金额
		if (score <= 0) {
			this.pourScore(chairID, 1);
			return;
		}
		let array = [1, 2, 3, 4, 5, 10, 20];
		while (array.length > 0) {
			let item = array.pop();
			while (score >= item) {
				score -= item;
				this.pourScore(chairID, item);
			}
		}
	},

	pourScore: function (chairID, score) {
		let url = 'Game/Sanzhang/'+score;
		let node = new cc.Node();
		let sprite = node.addComponent(cc.Sprite);
		Global.CCHelper.updateSpriteFrame(url, sprite);
		node.parent = this.areaNode;
		this.pourNodeArray.push(node);
		if (chairID == null) {
			node.setScale(0.5);
			node.setPosition(this.getRandomPos());
		}
		else {
			let headNode = this.node.parent.getComponent('SZMainDialog').getHeadNodeByChairID(chairID);
			if (headNode != null) {
				// ========== 修复坐标系: headNode 在 SZMainDialog 下, areaNode 在 PourGolds 下, 坐标系不同 ==========
				// 将 headNode 的世界坐标转换到 areaNode 的本地坐标, 确保筹码从玩家头像位置正确飞向 coinPoin
				var worldPos = headNode.convertToWorldSpace(cc.v2(0, 0));
				var localPos = this.areaNode.convertToNodeSpaceAR(worldPos);
				node.setPosition(localPos);
			}
			else {
				node.setPosition(cc.v2(0, 0));
			}
			node.setScale(0.2);
			node.runAction(cc.moveTo(0.25, this.getRandomPos()));
			node.runAction(cc.scaleTo(0.25, 0.5));
			this.scheduleOnce(() => {
				Global.AudioManager.playSound('Game/Common/Audio/down_coin');
			}, 0.25);
		}
	},

	winScores: function (chairIDs) {
		let posList = [];
		for (let chairID of chairIDs) {
			let headNode = this.node.parent.getComponent('SZMainDialog').getHeadNodeByChairID(chairID);
			if (headNode) {
				// ========== 修复坐标系: 将 headNode 的世界坐标转换到 areaNode 本地坐标 ==========
				var worldPos = headNode.convertToWorldSpace(cc.v2(0, 0));
				var localPos = this.areaNode.convertToNodeSpaceAR(worldPos);
				posList.push(localPos);
			} else {
				posList.push(cc.v2(0, 0));
			}
		}
		let i = 0;
		for (let node of this.pourNodeArray) {
			let pos = posList[i%posList.length];
			++i;
			node.runAction(cc.sequence(
				cc.moveTo(0.25, pos),
				cc.removeSelf()
			));
		}
		this.scheduleOnce(() => {
			Global.AudioManager.playSound('Game/Common/Audio/shoujin');
		}, 0.25);
		this.pourNodeArray = [];
	},

	getRandomPos: function () {
		// ========== 修复: 筹码投掷位置基于 coinPoin 节点周边 ±50 像素随机堆叠 ==========
		// 这样所有筹码都堆在底池中心附近，视觉效果更集中
		var radius = 50;
		if (this.coinPoinLocalPos) {
			// 在 coinPoin 位置 ±50 像素范围内生成随机偏移
			var offsetX = (Math.random() * 2 - 1) * radius;  // [-50, +50]
			var offsetY = (Math.random() * 2 - 1) * radius;  // [-50, +50]
			return cc.v2(this.coinPoinLocalPos.x + offsetX, this.coinPoinLocalPos.y + offsetY);
		}
		// 回退: 如果 coinPoin 节点不存在 (兼容旧版本预制体), 沿用原有逻辑
		var x = 250-Math.random()*500;
		var y = 100-Math.random()*200;
		while ((x > -110 && x < 110) && (y >= -100 && y < 55)) {
			x = 250-Math.random()*500;
			y = 100-Math.random()*200;
		} 
		return cc.v2(x, y);
	},

	onDestroy: function () {
		Global.MessageCallback.removeListener('RoomMessagePush', this);
		Global.MessageCallback.removeListener('GameMessagePush', this);
		Global.MessageCallback.removeListener('ReConnectSuccess', this);
	},
});
