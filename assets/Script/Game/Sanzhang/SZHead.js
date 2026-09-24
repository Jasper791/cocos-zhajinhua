var SZModel           = require('./SZModel');
var SZProto           = require('./SZProto');
var SZLogic           = require('./SZLogic');
var RoomProto         = require('../../API/RoomProto');
var HallApi           = require('../../API/HallAPI');
var RoomAPI           = require('../../API/RoomAPI');
var RoomMessageRouter = 'game.gameHandler.roomMessageNotify';
var GameMessageRouter = 'game.gameHandler.gameMessageNotify';
// var LabelEllipsis     = require('./LabelEllipsis');   // 按宽度截断文字并加省略号
var NAME_MAX_WIDTH    = 120;                           // 昵称最大宽度, 超出显示省略号

cc.Class({
	extends: cc.Component,
	properties: {
	},

	onLoad: function () {
		this.seatNames = ['北京', '上海', '广州', '天津', '重庆', '香港', '南京', '澳门', '海口', '深圳'];
		this.msgbg = cc.find('msgbg', this.node);
		// 防御性: cc.find 可能返回 null
		let headNode = cc.find('head', this.node);
		this.headSprite = headNode ? headNode.getComponent(cc.Sprite) : null;
		let nameNode = cc.find('name', this.node);
		this.nameLabel = nameNode ? nameNode.getComponent(cc.Label) : null;
		let idNode = cc.find('id', this.node);
		this.idLabel = idNode ? idNode.getComponent(cc.Label) : null;
		this.scoreNode = cc.find('scorebg', this.node);
		if (this.scoreNode) {
			this.scoreNodePos = this.scoreNode.getPosition();
			let goldNode = cc.find('gold', this.scoreNode);
			this.scoreLabel = goldNode ? goldNode.getComponent(cc.Label) : null;
			this.goldNode = cc.find('icon', this.scoreNode);
		}
		this.bankerNode = cc.find('banker', this.node);
		this.readyNode = cc.find('ready', this.node);
		if (this.readyNode) {
			this.readyNodePos = this.readyNode.getPosition();
		}
		this.fangzhuNode = cc.find('fangzhu', this.node);
		this.light = this.node.getChildByName('light');
		this.node.active = false;

		this.winScoreNode = this.node.getChildByName('winscore');
		this.loseScoreNode = this.node.getChildByName('losescore');
		Global.MessageCallback.addListener('RoomMessagePush', this);
		Global.MessageCallback.addListener('GameMessagePush', this);
		Global.MessageCallback.addListener('ReConnectSuccess', this);
	},

	showSeat: function () {
		// 保留空函数接口兼容 (旧版 showSeat 用于显示"1号/北京 空座可点击标签"),
		// 但根据现在产品要求 "有多少个玩家就显示多少个 Head/Cards", 空座直接隐藏,
		// 所以调用 showSeat 等价于隐藏 (避免历史代码误调用造成空座占位).
		this.hideAll();
	},

	/**
	 * 彻底隐藏该座位 (含所有子节点 + 动态 seatNode + 根节点).
	 * 当 shouldRenderChair=false 时调用, 保证与 SZCards 隐藏路径 100% 对齐.
	 */
	hideAll: function () {
		try {
			if (this.seatNode) {
				this.seatNode.active = false;
			}
			var names = ['msgbg', 'head', 'headedg', 'fangzhu', 'name', 'id', 'robstate', 'scorebg', 'banker', 'winscore', 'losescore', 'light', 'text', 'ready', 'offline'];
			for (var n = 0; n < names.length; ++n) {
				var nd = this.node.getChildByName(names[n]);
				if (nd) { nd.active = false; }
			}
			this.node.active = false;
		} catch (e) {
			console.error('[SZHead.hideAll] err', e);
			try { this.node.active = false; } catch(_) {}
		}
	},

	/**
	 * 隐藏该座位上所有"本局游戏相关 UI"(保留头像/昵称/房主/身份类标记).
	 * 场景: 中途加入观战者/等待下一局玩家 —— shouldRenderChair=true 但 shouldRenderGameUI=false
	 *       需要让 A/B 知道"有人坐在那(头像昵称可见)", 但不显示下注/庄家/输赢/高亮等游戏态 UI.
	 */
	_hideGameUI: function () {
		try {
			var gameUINames = ['scorebg', 'banker', 'winscore', 'losescore', 'light'];
			for (var n = 0; n < gameUINames.length; ++n) {
				var nd = this.node.getChildByName(gameUINames[n]);
				if (nd) { nd.active = false; }
			}
		} catch (e) {
			console.error('[SZHead._hideGameUI] err', e);
		}
	},

	hideSeat: function () {
		if (this.seatNode) {
			this.seatNode.active = false;
		}
		// ===== 修复问题2: hideSeat 的"显示玩家信息子节点"列表要与 hideAll 一一对应, 避免切换时
		//        fangzhu(房主)/offline(掉线)/light(高亮庄家位) 被上次 hideAll 关了就再也打不开 =====
		var names = ['msgbg', 'head', 'headedg', 'fangzhu', 'name', 'id', 'robstate', 'scorebg', 'banker', 'winscore', 'losescore', 'light', 'text', 'ready', 'offline'];
		for (var n = 0; n < names.length; ++n) {
			var nd = this.node.getChildByName(names[n]);
			// ===== 修复聊天显示: text 气泡 (聊天气泡/表情泡) 必须【默认 active=false】彻底隐藏,
			//       禁止空占位; 只在 gameChat 收到对应玩家的聊天消息时才短暂 active=true, 并 5s 后自动隐藏 =====
			if (nd) {
				if (names[n] === 'winscore' || names[n] === 'losescore' || names[n] === 'light' || names[n] === 'text') {
					nd.active = false;
				} else {
					nd.active = true;
				}
			}
		}
		// 双保险: 确保 text 节点下的 Label / emotion 子节点也清空并隐藏(避免预制体默认 _active=true 导致进入房间就看到空白聊天气泡)
		try {
			var txtNd = cc.find('text', this.node);
			if (txtNd) {
				txtNd.stopAllActions();
				txtNd.active = false;
				var lblNd = cc.find('Label', txtNd);
				if (lblNd) { lblNd.active = false; }
				var emoNd = cc.find('emotion', txtNd);
				if (emoNd) { emoNd.destroy(); }
			}
		} catch(_) {}
	},

	refrushName: function () {
		if (this.seatNode) {
			let node = new cc.Node();
			node.setPosition(this.msgbg ? this.msgbg.getPosition() : cc.v2(0,0)); 
			node.parent = this.node;  

			let bgNode = new cc.Node();
			bgNode.parent = node;
			cc.loader.loadRes('Game/Common/citybg', cc.SpriteFrame, (err, spriteFrame) => {
				if (!err) {
					bgNode.addComponent(cc.Sprite).spriteFrame = spriteFrame;
				}
				if (this.msgbg && this.msgbg.width > this.msgbg.height) {
					bgNode.angle = -90;
					bgNode.width = this.msgbg.height;
					bgNode.height = this.msgbg.width;
				}
				else {
					if (this.msgbg) {
						bgNode.height = this.msgbg.height;
						bgNode.width = this.msgbg.width;
					}
				}
			});

			let labelNode = new cc.Node();
			labelNode.color = new cc.Color(255, 255, 255);
			labelNode.name = 'Label'; 
			labelNode.parent = node;
			labelNode.y = 10;
			let label = labelNode.addComponent(cc.Label);
			label.fontSize = 25;
			label.string = this.seatNames[this.getChairID()];     

			bgNode.on(cc.Node.EventType.TOUCH_END, this.onSeatClick.bind(this), this); 
			this.seatNode = node;

			let arrow = new cc.Node();
			arrow.parent = node;
			arrow.y = -15;
			cc.loader.loadRes('Game/Common/jiantou', cc.SpriteFrame, (err, spriteFrame) => {
				if (!err) { arrow.addComponent(cc.Sprite).spriteFrame = spriteFrame; }
			});
			arrow.setScale(0.8);
		}
		else {
			this.seatNode.active = true;
			let lbl = cc.find('Label', this.seatNode);
			if (lbl) {
				let lblComp = lbl.getComponent(cc.Label);
				if (lblComp) { lblComp.string = this.seatNames[this.getChairID()]; }
			}
		}
	},

	onSeatClick: function () {
		if (SZModel.isUnionCreate()) {
			let user = SZModel.getUserByChairID(SZModel.getMyChairID());
			if (user.userInfo.score < SZModel.getGameRule().scoreLowLimit) {
				Global.DialogManager.addTipDialog('金币不足，不能入座');
				return;
			}
		}
		Global.NetworkManager.notify(RoomMessageRouter, RoomProto.getUserChangeSeatNotify(SZModel.getMyChairID(), this.getChairID()));
	},

	setIndex: function (index) {
		this.index = index;
		if (this.index == 0 && cc.visibleRect.width/cc.visibleRect.height > 1.8) {
			if (this.readyNodePos) {
				if (this.readyNode) { this.readyNode.x = cc.visibleRect.width/2-1920/2+this.readyNodePos.x; }
				if (this.scoreNode) { this.scoreNode.x = cc.visibleRect.width/2-1920/2+this.scoreNodePos.x; }
			}
		}
	},

	getChairID: function (chairID) {
		let myChair = SZModel.getMyChairID();
		if (myChair == null || myChair >= SZModel.getChairCount()) {
			return this.index;
		}
		else {
			return (myChair + this.index) % SZModel.getChairCount();
		}
	},

	gameInit () {
		console.log("SZHead gameInit");
		if (typeof(this.index) != 'number') { return; }
		var chairID = this.getChairID();
		var render = SZModel.shouldRenderChair(chairID);
		// ========== 诊断日志: 庄家看不到闲家头像时, 追踪关键变量 ==========
		try {
			var myChair = SZModel.getMyChairID();
			var user = SZModel.getUserByChairID(chairID);
			var uidStr = (user && user.userInfo) ? String(user.userInfo.uid) : 'null';
			var nickStr = (user && user.userInfo) ? String(user.userInfo.nickname) : 'null';
			var renderGameUI = true;
			if (SZModel.shouldRenderGameUI && typeof SZModel.shouldRenderGameUI === 'function') {
				renderGameUI = !!SZModel.shouldRenderGameUI(chairID);
			}
			console.log('[SZHead.gameInit] index='+this.index+' chairID='+chairID+' myChair='+myChair+
				' shouldRenderChair='+render+' renderGameUI='+renderGameUI+
				' hasUser='+!!user+' chairUserUid='+uidStr+' nick='+nickStr+
				' headSprite='+!!this.headSprite+' nameLabel='+!!this.nameLabel);
		} catch (diagErr) {
			console.error('[SZHead.gameInit] diagnostic err:', diagErr);
		}
		if (!render) {
			this.hideAll();
			return;
		}
		var user = SZModel.getUserByChairID(chairID);
		if (!user) {
			this.hideAll();
			return;
		}
		// ========== 修复中途观战: 判断该 chair 是否是本局 BureauPlayer ==========
		// BureauPlayer → 正常显示下注/庄家/高亮/输赢等游戏UI
		// 观战者(游戏进行中加入, 等待下一局) → 只显示头像/昵称/房主/掉线等身份信息, 游戏UI统一隐藏
		var renderGameUI = true;
		if (SZModel.shouldRenderGameUI && typeof SZModel.shouldRenderGameUI === 'function') {
			renderGameUI = !!SZModel.shouldRenderGameUI(chairID);
		}
		this.hideSeat();
		this.node.active = true;

		if (this.nameLabel) { Global.Utils.setEllipisisText(this.nameLabel, user.userInfo.nickname, NAME_MAX_WIDTH);}
		if (this.headSprite) {
			Global.CCHelper.updateSpriteFrame(user.userInfo.avatar, this.headSprite);
		}
		if (this.idLabel) { this.idLabel.string = SZModel.getCurScoreByChairID(chairID); }
		var is_creator = (SZModel.getRoomCreatorChairID() == chairID);
		if (this.fangzhuNode) { this.fangzhuNode.active = is_creator; }
		if (this.readyNode) {
			this.readyNode.active = (user.userStatus&RoomProto.userStatusEnum.READY) > 0;
		}
		// ===== 观战者: 庄家/下注/输赢/高亮 一律隐藏 =====
		if (!renderGameUI) {
			this._hideGameUI();
			var offNode = cc.find('offline', this.node);
			if (offNode) { offNode.active = (user.userStatus&RoomProto.userStatusEnum.OFFLINE) > 0; }
			return;
		}
		// ========== 修复: gameStatus=NONE (局间准备阶段) 时, 庄家/下注/输赢/高亮 全部隐藏 ==========
		// 防止断线重连 / GET_ROOM_SCENE_INFO 触发 gameInit 时, 把上一局的庄家/下注残留显示出来
		if (SZModel.getGameStatus() == SZProto.gameStatus.NONE) {
			if (this.bankerNode)   { this.bankerNode.active = false; }
			if (this.scoreNode)    { this.scoreNode.active = false; }
			if (this.winScoreNode) { this.winScoreNode.active = false; }
			if (this.loseScoreNode){ this.loseScoreNode.active = false; }
			if (this.light)        { this.light.active = false; }
			var offNodeR = cc.find('offline', this.node);
			if (offNodeR) { offNodeR.active = (user.userStatus&RoomProto.userStatusEnum.OFFLINE) > 0; }
			return;
		}
		if (this.bankerNode) {
			this.bankerNode.active = (chairID == SZModel.getBankerChairID());
		}
		var score = SZModel.getPourScoreByChairID(chairID);
		this.setPourScore(score);
		this.showResultScore();
		var offNode2 = cc.find('offline', this.node);
		if (offNode2) { offNode2.active = (user.userStatus&RoomProto.userStatusEnum.OFFLINE) > 0; }
		if (SZModel.getGameStatus() == SZProto.gameStatus.POUR_SCORE && chairID == SZModel.getCurChairID()) {
			if (this.light) { this.light.active = true; }
		}
		else {
			if (this.light) { this.light.active = false; }
		}
	},

	/*
	 * 设置下分
	 */
	setPourScore: function (score) {
		if (score == 0 || score == null) {
			if (this.scoreNode) { this.scoreNode.active = false; }
		}
		else {
			if (this.scoreLabel) { this.scoreLabel.string = Math.floor(score); }
			if (this.scoreNode) { this.scoreNode.active = true; }
		}
	},

	messageCallbackHandler: function(router, msg) {
		if (!SZModel.getGameInited()) { return; }
		// ========== 修复中途观战: 辅助函数 —— 判断该 chair 是否应该渲染本局游戏 UI ==========
		var self = this;
		var _shouldRenderGameUI = function (chairID) {
			try {
				if (SZModel.shouldRenderGameUI && typeof SZModel.shouldRenderGameUI === 'function') {
					return !!SZModel.shouldRenderGameUI(chairID);
				}
				return true;
			} catch (e) { return true; }
		};
		if (router === 'RoomMessagePush') {
			if(msg.type === RoomProto.GET_ROOM_SCENE_INFO_PUSH) {
				this.gameInit();
			}
			else if(msg.type === RoomProto.USER_READY_PUSH) {
				if (msg.data.chairID == SZModel.getMyChairID() && SZModel.getCurBureau() == 0) {
					this.gameInit();
				}
				if (this.node && this.node.active && msg.data.chairID == this.getChairID()) {
					if (this.readyNode) { this.readyNode.active = true; }
					// 观战者不刷新 scoreNode (保持隐藏), 避免残留 UI
					var cid = this.getChairID();
					if (_shouldRenderGameUI(cid)) {
						if (this.scoreNode) { this.scoreNode.active = false; }
					}
				}
				if (this.node && this.node.active && msg.data.chairID == SZModel.getMyChairID()) {
					let user = SZModel.getUserByChairID(this.getChairID());
					if (user) {
						var myCid = this.getChairID();
						if (_shouldRenderGameUI(myCid)) {
							if (this.scoreNode) { this.scoreNode.active = false; }
							if (this.bankerNode) { this.bankerNode.active = (SZModel.getBankerChairID() == myCid); }
							if (this.winScoreNode) { this.winScoreNode.active = false; }
							if (this.loseScoreNode) { this.loseScoreNode.active = false; }
						} else {
							this._hideGameUI();
						}
						if (this.readyNode) { this.readyNode.active = (user.userStatus&RoomProto.userStatusEnum.READY); }
					}
				}
			}
			else if(msg.type === RoomProto.OTHER_USER_ENTRY_ROOM_PUSH) {
				if (msg.data.roomUserInfo.chairID == this.getChairID()) {
					this.gameInit();
				}
			}
			else if(msg.type === RoomProto.USER_LEAVE_ROOM_PUSH) {
				if (msg.data.roomUserInfo.chairID == this.getChairID()) {
					this.hideAll();
				}
			}
			else if(msg.type === RoomProto.USER_CHANGE_SEAT_PUSH) {
				if (SZModel.getCurBureau() == 0) {
					this.gameInit();
				}
				else {
					if (SZModel.getMyUid() != msg.data.uid) {
						if (this.getChairID() == msg.data.fromChairID || this.getChairID() == msg.data.toChairID) {
							this.gameInit();
						}
					}
					else {
						this.gameInit();
					}
				}
			}
			else if(msg.type === RoomProto.ROOM_USER_INFO_CHANGE_PUSH) {
				let user = SZModel.getUserByChairID(this.getChairID());
				if (this.node && this.node.active && user) {
					if (this.idLabel) { this.idLabel.string = SZModel.getCurScoreByChairID(this.getChairID()); }
				}
			}
			else if(msg.type === RoomProto.USER_OFF_LINE_PUSH) {
				if (msg.data.chairID == this.getChairID()) {
					let offNode = cc.find('offline', this.node);
					if (offNode) { offNode.active = true; }
				}
			}
			else if(msg.type === RoomProto.USER_RECONNECT_PUSH) {
				// ========== 修复: 服务端重连广播 412(room.go UserReconnectPushData) 无人处理,
				// offline 图标永远亮着. 收到重连推送 → 熄灭对应玩家头像的离线图标.
				if (msg.data.chairID == this.getChairID()) {
					let offNodeR = cc.find('offline', this.node);
					if (offNodeR) { offNodeR.active = false; }
				}
			}
		}
		else if(router === 'GameMessagePush') {
			var cidMsg = this.getChairID();
			var renderMsg = _shouldRenderGameUI(cidMsg);
			if(msg.type === SZProto.GAME_BANKER_PUSH) {
				// 观战者: 庄家位不显示(因为不是本局参与者)
				if (renderMsg) { this.setBanker(); }
				else { this._hideGameUI(); }
			}
			else if(msg.type === SZProto.GAME_POUR_SCORE_PUSH) {
				if (msg.data.chairID == cidMsg && renderMsg) {
					this.setPourScore(msg.data.chairScore);
					if (this.idLabel) { this.idLabel.string = SZModel.getCurScoreByChairID(cidMsg); }
				}
			}
			else if(msg.type === SZProto.GAME_STATUS_PUSH) {
				if (msg.data.gameStatus != SZProto.gameStatus.NONE) {
					if (this.readyNode) { this.readyNode.active = false; }
				}
				else {
					if (this.idLabel) { this.idLabel.string = SZModel.getCurScoreByChairID(cidMsg); }
					// ========== 修复: 局结束进入 NONE(准备) 阶段, 牌桌 UI 全部清空 ==========
					// 庄家图标 / 本局下注分 / 输赢浮动分 / 当前回合高亮 一律隐藏, 让玩家看到干净的准备桌
					if (this.bankerNode)   { this.bankerNode.active = false; }
					if (this.scoreNode)    { this.scoreNode.active = false; }
					if (this.winScoreNode) { this.winScoreNode.active = false; }
					if (this.loseScoreNode){ this.loseScoreNode.active = false; }
					if (this.light)        { this.light.active = false; }
				}
				if (msg.data.gameStatus == SZProto.gameStatus.SEND_CARDS) {
					let user = SZModel.getUserByChairID(cidMsg);
					if (user) {
						if (this.readyNode) { this.readyNode.active = false; }
						if (renderMsg) {
							if (this.scoreNode) { this.scoreNode.active = false; }
							if (this.bankerNode) { this.bankerNode.active = (SZModel.getBankerChairID() == cidMsg); }
							if (this.winScoreNode) { this.winScoreNode.active = false; }
							if (this.loseScoreNode) { this.loseScoreNode.active = false; }
						} else {
							this._hideGameUI();
						}
					}
				}
				// 观战者不高亮当前操作位 (因为不是本轮玩家)
				if (renderMsg && SZModel.getGameStatus() == SZProto.gameStatus.POUR_SCORE && cidMsg == SZModel.getCurChairID()) {
					if (this.light) { this.light.active = true; }
				}
				else {
					if (this.light) { this.light.active = false; }
				}
			}
			else if(msg.type === SZProto.GAME_RESULT_PUSH) {
				if (SZModel.getUserByChairID(cidMsg) && renderMsg) {
					this.showResultScore(true);
					if (this.idLabel) { this.idLabel.string = SZModel.getCurScoreByChairID(cidMsg); }
				}
			}
			else if(msg.type === SZProto.GAME_CHAT_PUSH) {
				// 每个 SZHead 都监听全局 GameMessagePush, 但只处理 chairID==自己 的聊天气泡.
				// 所以这里记录 Push 到达 (可用于对比: 主控有没有收到, 以及是不是被 chairID 过滤掉)
				try {
					var cdata = msg.data || {};
					console.log('[SZHead] GAME_CHAT_PUSH(410) 到达. myChair=' + this.getChairID()
						+ ' data.chairID=' + cdata.chairID + ' type=' + cdata.type
						+ ' msg=' + (typeof cdata.msg === 'object' ? JSON.stringify(cdata.msg) : String(cdata.msg)));
				} catch(_) {}
				this.gameChat(msg.data);
			}
			else if(msg.type === SZProto.GAME_TURN_PUSH) {
				// 观战者不显示当前操作高亮
				if (renderMsg && SZModel.getGameStatus() == SZProto.gameStatus.POUR_SCORE && cidMsg == SZModel.getCurChairID()) {
					if (this.light) { this.light.active = true; }
				}
				else {
					if (this.light) { this.light.active = false; }
				}
			}
		} 
	},

	setBanker: function () {
		let is_banker = (SZModel.getBankerChairID() == this.getChairID());
		if (this.bankerNode) { this.bankerNode.active = is_banker; }
	},

	showResultScore: function (animal) {
		if (this.winScoreNode) { this.winScoreNode.active = false; }
		if (this.loseScoreNode) { this.loseScoreNode.active = false; }
		// ========== 修复中途观战: 非 BureauPlayer 不显示输赢浮动分数 ==========
		try {
			var cid = this.getChairID();
			if (SZModel.shouldRenderGameUI && typeof SZModel.shouldRenderGameUI === 'function') {
				if (!SZModel.shouldRenderGameUI(cid)) { return; }
			}
		} catch (_) {}
		let result = SZModel.getResult();
		if (result) {
			let score = Math.floor(result.winScores[this.getChairID()]);
			if (score > 0) {
				if (this.winScoreNode) { this.winScoreNode.active = true; }
				let lbl = this.winScoreNode ? this.winScoreNode.getComponent(cc.Label) : null;
				if (lbl) { lbl.string = '+' + Math.floor(score); }
				if (animal && this.winScoreNode) {
					this.winScoreNode.x = -50;
					this.winScoreNode.runAction(cc.moveTo(0.2, cc.v2(0, 22)).easing(cc.easeIn(3.0)));
				}
			}
			else if(score < 0) {
				if (this.loseScoreNode) { this.loseScoreNode.active = true; }
				let lbl = this.loseScoreNode ? this.loseScoreNode.getComponent(cc.Label) : null;
				if (lbl) { lbl.string = '' + Math.floor(score); }
				if (animal && this.loseScoreNode) {
					this.loseScoreNode.x = -50;
					this.loseScoreNode.runAction(cc.moveTo(0.2, cc.v2(0, 22)).easing(cc.easeIn(3.0)));
				}
			}
			else if(result.winners.indexOf(this.getChairID()) != -1) {
				if (this.winScoreNode) { this.winScoreNode.active = true; }
				let lbl = this.winScoreNode ? this.winScoreNode.getComponent(cc.Label) : null;
				if (lbl) { lbl.string = '+' + Math.floor(score); }
				if (animal && this.winScoreNode) {
					this.winScoreNode.x = -50;
					this.winScoreNode.runAction(cc.moveTo(0.2, cc.v2(0, 22)).easing(cc.easeIn(3.0)));
				}
			}
		}
	},

	/*
	 * 游戏聊天 —— 显示 + 5 秒自动隐藏
	 * 产品要求:
	 *  ① 默认进入房间, 没人发聊天时: 头顶 text 气泡 100% 隐藏(不占位), 这在 hideSeat() 中已保证.
	 *  ② 发送了文字/表情聊天 (通过 GAME_CHAT_PUSH 服务端广播到达): text 气泡 active=true 显示内容, 然后 5s 后自动隐藏.
	 *     (注意: 之前文字聊天是 2s 隐藏, 现在按用户要求改成 5s)
	 *  ③ 新消息到达时, 必须清掉旧的隐藏计时器, 重新 5s, 避免"连续聊天只显示很短"
	 */
	gameChat: function (data) {
		if (!data) {
			console.warn('[SZHead.gameChat] data 为空, myChair=' + this.getChairID());
			return;
		}
		console.log('[SZHead.gameChat] 进入渲染. myChair=' + this.getChairID()
			+ ' data.chairID=' + data.chairID + ' data.type=' + data.type + ' match=' + (data.chairID == this.getChairID()));
		if (data.chairID != this.getChairID()) { return; }
		let node = cc.find('text', this.node);
		if (!node) { return; }
		let label = cc.find('Label', node);
		// 先清掉上一个表情残留 / 旧隐藏计时动作
		try {
			node.stopAllActions();
			this.unschedule(this._hideChatBubble);
			var oldEmo = cc.find('emotion', node);
			if (oldEmo) { oldEmo.destroy(); }
		} catch(_) {}

		var self = this;
		// 5 秒后隐藏聊天气泡 (无论文字还是表情都统一 5 秒)
		this._hideChatBubble = function () {
			try {
				node.stopAllActions();
				node.active = false;
				if (label) { label.active = false; }
				var em = cc.find('emotion', node);
				if (em) { em.destroy(); }
			} catch(_) {}
		};
		var showThenHide = function () {
			node.active = true;
			// 新消息: 重设 5s 隐藏
			self.scheduleOnce(function () { self._hideChatBubble && self._hideChatBubble(); }, 5);
		};

		if (data.type == 1) {
			// 表情: 使用 CCHelper.getChatEmotionNode, 但忽略其旧回调里的 node.active=false (旧代码会立即把气泡隐藏!)
			//       改为只依赖上面 5s 后的统一隐藏调度.
			if (label) { label.active = false; }
			let emotionNode = Global.CCHelper.getChatEmotionNode(data.msg, function () {
				// 动画完成只销毁自己, 不关闭整个 text 气泡 —— 让 5s 自动隐藏来收尾
				try {
					if (emotionNode && emotionNode.parent) { emotionNode.destroy(); }
				} catch(_) {}
			});
			emotionNode.parent = node;
			emotionNode.setPosition(-70, 0);
			emotionNode.scaleX = node.scaleX;
			emotionNode.name = 'emotion';
			node.setContentSize(130, 110);
			showThenHide();
		}
		else if (data.type == 2) {
			let user = SZModel.getUserByChairID(this.getChairID());
			let index = ['快点啊，等到花儿都谢了！', '不要吵了，不要吵了。专心玩游戏吧！', '怎么又断线了，网络怎么这么差啊！', '不要走，决战到天亮！', '底牌亮出来绝对吓死你！', '风水轮流转，底裤都输光！', '看我通杀全场，这些钱都是我的！', '不好意思啊，我要离开一会！'].indexOf(data.msg);
			if (user && index >= 0) {
				try {
					Global.AudioManager.playSound('Game/ChatAudio/' + ((user.userInfo.sex == 0)? 'man/':'woman/') + index);
				} catch(_) {}
			}
			if (label) {
				label.active = true;
				let lblComp = label.getComponent(cc.Label);
				if (lblComp) { lblComp.string = data.msg; }
			}
			this.scheduleOnce(() => {
				try {
					if (label) {
						node.width = Math.max(120, label.width + 50);
						node.height = 58;
					}
				} catch(_) {}
			}, 0);
			showThenHide();
		}
	},

	onDestroy: function () {
		Global.MessageCallback.removeListener('RoomMessagePush', this);
		Global.MessageCallback.removeListener('GameMessagePush', this);
		Global.MessageCallback.removeListener('ReConnectSuccess', this);
	},
});

