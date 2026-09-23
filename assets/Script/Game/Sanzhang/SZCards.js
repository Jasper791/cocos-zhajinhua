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
		this.cardsNode = cc.find('cards', this.node);
		this.cardTypeNode = cc.find('typebg', this.node);
		this.stateNode = cc.find('state', this.node);
		// 防御性: cc.find 可能返回 null (预制体中不存在对应子节点)
		if (this.cardsNode) { this.cardsNode.active = false; }
		if (this.cardTypeNode) { this.cardTypeNode.active = false; }
		if (this.stateNode) { this.stateNode.active = false; }

		this.cardsNodeArray = [];
		this.cardsNodePosArray = [];
		if (this.cardsNode) {
			for (let i = 1; i <= 5; i+=2) {
				let node = this.cardsNode.getChildByName('card'+i);
				if (node) {
					this.cardsNodeArray.push(node);
					this.cardsNodePosArray.push(node.getPosition());
				}
			}
		}
		if (this.cardTypeNode) {
			this.cardTypeNodePos = this.cardTypeNode.getPosition();
		}

		Global.MessageCallback.addListener('RoomMessagePush', this);
		Global.MessageCallback.addListener('GameMessagePush', this);
		Global.MessageCallback.addListener('ReConnectSuccess', this);
		Global.MessageCallback.addListener('UpdateGameCardBg', this);
	},

	setIndex: function (index) {
		this.index = index;
	},

	getChairID: function () {
		let myChair = SZModel.getMyChairID();
		if (myChair == null || myChair >= SZModel.getChairCount()) {
			return this.index;
		}
		else {
			return (myChair + this.index) % SZModel.getChairCount();
		}
	},

	/**
	 * 取该 chair 本轮用于渲染的 3 张牌 (showdown 优先用 aliveHandCards, 否则走普通 HandCards).
	 * ShowdownState.aliveHandCards[chair] 仅在存活玩家上是非空数组; Loser/Abandon 玩家为 nil (不亮牌).
	 * @param {number} chairID
	 * @returns {number[]|null}
	 */
	_getCardsForRender: function (chairID) {
		try {
			if (SZModel.getShowdownState && typeof SZModel.getShowdownState === 'function') {
				var sd = SZModel.getShowdownState();
				if (sd && Array.isArray(sd.aliveHandCards) && chairID < sd.aliveHandCards.length) {
					var arr = sd.aliveHandCards[chairID];
					if (Array.isArray(arr) && arr.length === 3 && (arr[0]||arr[1]||arr[2])) {
						return arr;
					}
				}
			}
		} catch (_) {}
		var hc = SZModel.getHandCardsByChairID(chairID);
		if (!hc) { return null; }
		// ========== 修复: 全0占位数组([0,0,0])不能简单等同于"没发牌" ==========
		//   对方玩家的真实牌值本来就一直对我隐藏(防作弊), 已发牌之后 cards[i] 依然是 0,
		//   跟"还没发牌"时的占位数组长得一模一样, 不能只看牌值来判断.
		//   正确依据是游戏阶段: gameStatus==NONE(等待/回合间, 还没开局) 才是真的没发牌;
		//   进入 SEND_CARDS/POUR_SCORE/SHOW_CARDS/RESULT 等阶段说明已经发牌,
		//   哪怕值还是0(对方牌被隐藏), 也要照常返回数组, 交给 sendCards() 渲染成牌背.
		if (Array.isArray(hc) && hc.length === 3 && hc[0] === 0 && hc[1] === 0 && hc[2] === 0) {
			var dealt = true;
			try {
				var gs = SZModel.getGameStatus && SZModel.getGameStatus();
				if (SZProto && SZProto.gameStatus && gs === SZProto.gameStatus.NONE) {
					dealt = false;
				}
			} catch (_) { dealt = true; }
			if (!dealt) { return null; }
		}
		return hc;
	},

	/**
	 * 判断当前座位在当前阶段是否应该显示牌面(正面).
	 * 规则:
	 *  0) 摊牌阶段 (GAME_SHOWDOWN_PUSH 后) → 若 aliveHandCards[chairID] 非空 → 正面
	 *  1) 结算阶段(RESULT) → 只要 cards[i] 非 0, 一律正面(全员开牌)
	 *  2) 非结算阶段 → 只有【本人座位 且 lookCards[chair]==1(已经点了看牌/搓牌)】时才正面
	 *     其余所有情况(包括自己的牌但还没看, 以及其他玩家)全部背面
	 * @param {number} chairID  本 SZCards 节点对应的座位号
	 * @returns {boolean}
	 */
	_shouldShowFace: function (chairID) {
		try {
			// 0) 摊牌阶段: aliveHandCards[chair] 非空 → 该玩家必须正面亮牌 (存活且非弃牌/Loser)
			if (SZModel.getShowdownState && typeof SZModel.getShowdownState === 'function') {
				var sd = SZModel.getShowdownState();
				if (sd && Array.isArray(sd.aliveHandCards) && chairID < sd.aliveHandCards.length) {
					var arr = sd.aliveHandCards[chairID];
					if (Array.isArray(arr) && arr.length === 3 && (arr[0]||arr[1]||arr[2])) {
						return true;
					}
				}
			}
			// 1) 结算阶段: result 有值即视为全员开牌状态, 不依赖 gameStatus 的时间差
			if (SZModel.getResult()) { return true; }
			// 2) 非结算阶段, 必须是本人座位且已看牌(lookCards=1)才正面
			let myChair = SZModel.getMyChairID();
			if (myChair == null || myChair < 0) { return false; }
			if (chairID !== myChair) { return false; }
			let looked = SZModel.getLookCardByChairID(chairID);
			return (looked === 1);
		} catch (e) {
			console.error('[SZCards._shouldShowFace] err', e, 'chairID=', chairID);
			return false;
		}
	},

	/**
	 * 判断该 chairID 当前是否有"真实玩家入座" → 与 SZHead 共用 SZModel.shouldRenderChair(唯一判定源).
	 * 这样保证: 同一 chairID 下 Head/Cards 的显示/隐藏 100% 一致, 满足
	 *  "预制体的 Cards 和 Head 都应该对应玩家显示, 有多少个就显示多少" 的产品要求.
	 * @param {number} chairID
	 * @returns {boolean}
	 */
	_chairHasValidPlayer: function (chairID) {
		return !!SZModel.shouldRenderChair(chairID);
	},

	/**
	 * 隐藏当前空座的手牌组件: 整节点 active=false, 内部子 UI 也一起清掉.
	 */
	_hideEmptyChair: function () {
		try {
			if (this.cardsNode) { this.cardsNode.active = false; }
			if (this.cardTypeNode) { this.cardTypeNode.active = false; }
			if (this.stateNode) { this.stateNode.active = false; }
			if (this.node) { this.node.active = false; }
		} catch (e) {
			console.error('[SZCards._hideEmptyChair] err', e);
		}
	},

	/**
	 * 辅助: 判断该 chair 是否应该渲染"本局游戏 UI"(牌/牌型/状态).
	 * 观战者(中途加入等待下一局)返回 false, 不显示 3 张牌背/牌型/状态水印.
	 */
	_shouldRenderGameUI: function (chairID) {
		try {
			if (SZModel.shouldRenderGameUI && typeof SZModel.shouldRenderGameUI === 'function') {
				return !!SZModel.shouldRenderGameUI(chairID);
			}
			return true;
		} catch (e) { return true; }
	},

	gameInit () {
		console.log("SZCards gameInit");
		if (typeof(this.index) != 'number') { return; }
		let chairID = this.getChairID();
		let valid = this._chairHasValidPlayer(chairID);
		let renderGameUI = this._shouldRenderGameUI(chairID);
		let cards = this._getCardsForRender(chairID);
		// 诊断日志: 定位"看不到其他玩家牌背/已看牌标注"问题
		try {
			let myChair = SZModel.getMyChairID();
			let user = SZModel.getUserByChairID(chairID);
			let userStatus = SZModel.getUserStatusByChairID(chairID);
			let looked = SZModel.getLookCardByChairID(chairID);
			let snapUid = (Array.isArray(SZModel.bureauStartChairUids) && chairID < SZModel.bureauStartChairUids.length) ? SZModel.bureauStartChairUids[chairID] : null;
			let userUid = (user && user.userInfo) ? user.userInfo.uid : null;
			console.log('[SZCards.gameInit] index='+this.index+' chairID='+chairID+' myChair='+myChair+
				' valid='+valid+' renderGameUI='+renderGameUI+
				' cards='+JSON.stringify(cards)+
				' userStatus='+userStatus+' looked='+looked+
				' snapUid='+snapUid+' userUid='+userUid);
		} catch(e) {}
		if (!valid) {
			this._hideEmptyChair();
			return;
		}
		// ========== 修复中途观战: 非 BureauPlayer 不显示牌/牌型/状态 (等待下一局) ==========
		// 避免之前 C 坐在 chair 上时, SZCards 收到 [0,0,0] 占位 handCards 后
		//      render 出 3 张牌背, 让 A/B 误以为 C 也是本轮参与者.
		if (!renderGameUI) {
			// 彻底隐藏卡牌容器、牌型、状态(即使 node 根节点 active=true 也看不到游戏组件)
			if (this.cardsNode) { this.cardsNode.active = false; }
			if (this.cardTypeNode) { this.cardTypeNode.active = false; }
			if (this.stateNode) { this.stateNode.active = false; }
			// 根节点保留 active=true 避免 Head/Cards 数量不对齐(可根据产品要求改成 false)
			this.node.active = true;
			return;
		}
		if (this.cardsNode) { this.cardsNode.active = false; }
		if (this.cardTypeNode) { this.cardTypeNode.active = false; }
		if (this.stateNode) { this.stateNode.active = false; }
		if (cards) {
			for (let i = 0; i < this.cardsNodeArray.length; ++i) {
				this.cardsNodeArray[i].setPosition(this.cardsNodePosArray[i]);
				this.cardsNodeArray[i].setScale(1);
			}
			this.node.active = true;
			// ========== 防御性: sendCards 内部可能触发引擎 Label 排版错误 (LocLogHelper) ==========
			try { this.sendCards(); } catch (e) { console.error('[SZCards] sendCards err', e); }
			// ========== 修复发牌立即明牌/显示牌型: 只在 摊牌 / 结算 或 本人已看牌 时才显示牌型 ==========
			let canShowType = true;
			for (let i = 0; i < cards.length; ++i) {
				if (cards[i] == 0) {
					canShowType = false;
					break;
				}
			}
			if (canShowType) {
				let atShowdown = !!(SZModel.getShowdownState && SZModel.getShowdownState && SZModel.getShowdownState());
				let atResult = !!SZModel.getResult();
				let myChair = SZModel.getMyChairID();
				let isMyChair = (myChair != null && myChair === chairID);
				let looked = SZModel.getLookCardByChairID(chairID) === 1;
				if (atShowdown || atResult || (isMyChair && looked)) {
					try { this.showType(); } catch (e) { console.error('[SZCards] showType err', e); }
				}
			}
		} else {
			// 虽然 chair 上有玩家, 但 handCards === null (例如还没进入发牌阶段, 在 READY 等准备中):
			// 也要隐藏 3 张牌背, 避免出现"空牌组"
			this._hideEmptyChair();
			this.node.active = true;   // 预留节点占位 (方便后续发牌动画), 但卡片子容器保持隐藏
			return;
		}
		try { this.updateStateSprite(); } catch (e) { console.error('[SZCards] updateStateSprite err', e); }
	},

	updateStateSprite: function () {
		// ========== 防御性: stateNode 不存在 (预制体中未创建) 时直接返回, 避免 "Cannot read getComponent of undefined" ==========
		if (!this.stateNode) { return; }
		var chairID = this.getChairID();
		// ========== 修复中途观战: 观战者不渲染状态水印 ==========
		if (!this._shouldRenderGameUI(chairID)) {
			this.stateNode.active = false;
			return;
		}
		let userStatus = SZModel.getUserStatusByChairID(chairID);
		// 结算阶段(RESULT)不再显示 stateNode, 因为已经通过 SZResult 弹窗展示了
		// 但比牌失败的玩家状态需要在整个结算过程中保留显示
		if (userStatus == 0) {
			this.stateNode.active = false;
			return;
		}
		this.stateNode.active = true;
		let url = 'Game/Sanzhang/';
		if ((userStatus&SZProto.userStatus.LOSE) > 0) {
			url += 'bipaishibai';
		}
		else if ((userStatus&SZProto.userStatus.TIMEOUTABANDON) > 0) {
			/* url += 'chaoshiqipai'; */
			url += 'yiqipai';
		}
		else if ((userStatus&SZProto.userStatus.ABANDON) > 0) {
			url += 'yiqipai';
		}
		else if ((userStatus&SZProto.userStatus.LOOK) > 0) {
			url += 'yikanpai';
			if (chairID == SZModel.getMyChairID()) {
				this.stateNode.active = false;
			}
		}
		var spriteComp = this.stateNode.getComponent(cc.Sprite);
		if (!spriteComp) {
			spriteComp = this.stateNode.addComponent(cc.Sprite);
		}
		Global.CCHelper.updateSpriteFrame(url, spriteComp);
	},

	/**
	 * 隐藏当前玩家的所有手牌 (cards + cardType + state)
	 * 用于 GAME_END_PUSH 闭牌 / 局与局之间过渡时, 确保牌桌完全干净
	 */
	hideCards: function () {
		if (this.cardsNode) { this.cardsNode.active = false; }
		if (this.cardTypeNode) { this.cardTypeNode.active = false; }
		// ========== 修复: 局结束彻底清空牌桌, state 节点(比牌失败/已弃牌/已看牌水印)也必须隐藏 ==========
		if (this.stateNode) { this.stateNode.active = false; }
	},

	messageCallbackHandler: function(router, msg) {
		if (!SZModel.getGameInited()) { return; }
		// ========== 修复中途观战: 辅助函数 —— 本 SZCards 是否应该渲染本局游戏 UI ==========
		var selfCards = this;
		var _renderGameUI = function () {
			try {
				if (SZModel.shouldRenderGameUI && typeof SZModel.shouldRenderGameUI === 'function') {
					return !!SZModel.shouldRenderGameUI(selfCards.getChairID());
				}
				return true;
			} catch (e) { return true; }
		};
		if (router === 'RoomMessagePush') {
			if(msg.type === RoomProto.GET_ROOM_SCENE_INFO_PUSH) {
				this.gameInit();
			}
			else if(msg.type === RoomProto.USER_LEAVE_ROOM_RESPONSE) {
				/* if(msg.data.chairID == this.getChairID()) {
					this.node.active = false;
				} */
			}
			else if(msg.type === RoomProto.OTHER_USER_ENTRY_ROOM_PUSH) {
				if (msg.data.roomUserInfo.chairID == this.getChairID()) {
					this.gameInit();
				}
			}
			else if(msg.type === RoomProto.USER_LEAVE_ROOM_PUSH) {
				if (msg.data.roomUserInfo.chairID == this.getChairID()) {
					this._hideEmptyChair();  // 修复: 原来只 this.node.active=false, 现在连 cardType/cardsNode/stateNode 一起清
				}
			}
			else if(msg.type === RoomProto.USER_CHANGE_SEAT_PUSH) {
				this.gameInit();
			}
			else if(msg.type === RoomProto.USER_READY_PUSH) {
				if (msg.data.chairID == SZModel.getMyChairID()) {
					if (this.cardsNode) { this.cardsNode.active = false; }
					if (this.cardTypeNode) { this.cardTypeNode.active = false; }
					// ========== 修复: 玩家点准备后, 上一局的 state 水印也一并隐藏 ==========
					if (this.stateNode) { this.stateNode.active = false; }
				}
			}
		}
		else if(router === 'GameMessagePush') {
			if(msg.type === SZProto.GAME_LOOK_PUSH) {
				// 诊断日志: 看 GAME_LOOK_PUSH 到达时各节点的状态
				try {
					console.log('[SZCards.GAME_LOOK_PUSH] myChairID='+SZModel.getMyChairID()+
						' this.chairID='+this.getChairID()+
						' msg.chairID='+msg.data.chairID+
						' cuopai='+msg.data.cuopai+
						' renderGameUI='+_renderGameUI()+
						' looked='+SZModel.getLookCardByChairID(this.getChairID())+
						' userStatus='+SZModel.getUserStatusByChairID(this.getChairID()));
				} catch(e) {}
				// 观战者: 跳过看牌牌面/状态刷新
				if (!_renderGameUI()) { return; }
				if (this.getChairID() == msg.data.chairID) {
					if (!msg.data.cuopai) {
						this.sendCards();
						this.showType(true);
						this.updateStateSprite();
					}
					else {
						this.showTwoCards();
					}
				}
				else {
					// 修复: 其他玩家节点也要刷新状态水印, 让所有人看到该玩家头顶的"已看牌"标注.
					// 之前只有看牌玩家本人的 SZCards 节点刷新, 其他玩家视角下他头顶的"已看牌"水印不显示.
					this.updateStateSprite();
				}
			}
			else if(msg.type === SZProto.GAME_SEND_CARDS_PUSH) {
				// 诊断日志: 看发牌推送到达时各节点的状态
				try {
					let chairID = this.getChairID();
					let cards = SZModel.getHandCardsByChairID(chairID);
					console.log('[SZCards.GAME_SEND_CARDS_PUSH] myChairID='+SZModel.getMyChairID()+
						' this.chairID='+chairID+
						' renderGameUI='+_renderGameUI()+
						' cards='+JSON.stringify(cards));
				} catch(e) {}
				// 观战者: 不执行发牌动画/不显示牌背 (否则 C 加入后, 会看到本座位也"发"了3张空牌背)
				if (!_renderGameUI()) { return; }
				this.sendCards(true);
			}
			else if(msg.type === SZProto.GAME_STATUS_PUSH) {
				// ========== 修复: 局结束进入 NONE(准备) 阶段时, 牌桌(cards/cardType/state) 全部清空 ==========
				// 这是最关键的收口: GAME_END_PUSH -> SZResult -> 关闭后下发 GAME_STATUS=NONE, 此处必须把上一局残留全部清掉
				if (msg.data.gameStatus == SZProto.gameStatus.NONE) {
					if (this.cardsNode) { this.cardsNode.active = false; }
					if (this.cardTypeNode) { this.cardTypeNode.active = false; }
					if (this.stateNode) { this.stateNode.active = false; }
				}
				else if (msg.data.gameStatus == SZProto.gameStatus.SEND_CARDS) {
					if (this.cardsNode) { this.cardsNode.active = false; }
					if (this.cardTypeNode) { this.cardTypeNode.active = false; }
					// SEND_CARDS 阶段也不应该显示上一局的状态水印 (新发牌前先保持空桌)
					if (this.stateNode) { this.stateNode.active = false; }
				}
			}
			else if(msg.type === SZProto.GAME_ABANDON_PUSH) {
				// 观战者: 不刷新状态水印
				if (!_renderGameUI()) { return; }
				if (msg.data.chairID == this.getChairID()) {
					this.updateStateSprite();
				}
			}
			else if(msg.type === SZProto.GAME_COMPARE_PUSH) {
				// 观战者: 不刷新状态水印
				if (!_renderGameUI()) { return; }
				// ===== 规则修复: 比牌 (亮牌比对) 后 =====
				//   - from/to 双方在服务端 accept 时已被 markLookedAndPush → 广播 GAME_LOOK_PUSH
				//     → from/to 本人客户端应显示正牌, 其他玩家客户端应看到 from/to 头顶 "已看牌" 水印
				//   - 失败者 (loseChairID) 应显示 "比牌失败"
				// 此处: 立刻 sendCards() 正反面刷新 + 状态水印刷新, 不等待 GAME_LOOK_PUSH 的异步到达 (双保险)
				try {
					var cid = this.getChairID();
					var myC = SZModel.getMyChairID();
					var fromC = msg.data && msg.data.fromChairID;
					var toC   = msg.data && msg.data.toChairID;
					var loseC = msg.data && msg.data.loseChairID;
					console.log('[SZCards.GAME_COMPARE_PUSH] myChairID='+myC+' this.chairID='+cid
						+' from='+fromC+' to='+toC+' lose='+loseC
						+' renderGameUI='+_renderGameUI()
						+' looked='+SZModel.getLookCardByChairID(cid)
						+' userStatus='+SZModel.getUserStatusByChairID(cid));
				} catch(_e) {}
				this.sendCards();
				// 如果 from/to 是 alive (没被比输), 亮牌后才需要显示牌型 (showType)
				var chairID = this.getChairID();
				var us = SZModel.getUserStatusByChairID(chairID);
				var isLose = (us & SZProto.userStatus.LOSE) > 0;
				if (!isLose && (msg.data && (chairID === msg.data.fromChairID || chairID === msg.data.toChairID))) {
					this.showType(true);
					if (this.cardsNode) { this.cardsNode.active = true; }
					if (this.cardTypeNode) { this.cardTypeNode.active = true; }
				}
				this.updateStateSprite();
			}
			else if(msg.type === SZProto.GAME_RESULT_PUSH) {
				// 观战者: 不开牌(没参与本局, 没牌可开)
				if (!_renderGameUI()) { return; }
				// 开牌: 显示所有玩家的手牌正面和牌型
				this.sendCards();
				this.showType(true);
				if (this.cardsNode) { this.cardsNode.active = true; }
				if (this.cardTypeNode) { this.cardTypeNode.active = true; }
				this.updateStateSprite();
			}
			// ========== 规则 § 三 摊牌 (Showdown): 进入 5 秒全员亮牌 ==========
			//    - alive 玩家: 翻牌正面 + 牌型水印
			//    - Loser / Abandon: 保持背面(或已由 state 水印显示"已弃牌/比牌失败"), 不亮牌
			else if(msg.type === SZProto.GAME_SHOWDOWN_PUSH) {
				if (!_renderGameUI()) { return; }
				// 诊断日志 (便于排查"摊牌后看牌水印/牌面正反面"问题):
				try {
					var cid = this.getChairID();
					var myC = SZModel.getMyChairID();
					var sdCards = null;
					try {
						if (SZModel.getShowdownState && typeof SZModel.getShowdownState === 'function') {
							var st = SZModel.getShowdownState();
							if (st && Array.isArray(st.aliveHandCards) && cid < st.aliveHandCards.length) {
								sdCards = st.aliveHandCards[cid];
							}
						}
					} catch(_) {}
					console.log('[SZCards.GAME_SHOWDOWN_PUSH] myChairID='+myC+' this.chairID='+cid
						+' renderGameUI='+_renderGameUI()
						+' looked='+SZModel.getLookCardByChairID(cid)
						+' userStatus='+SZModel.getUserStatusByChairID(cid)
						+' showdownCards='+JSON.stringify(sdCards));
				} catch(_e) {}
				this.sendCards();
				// 仅 alive 玩家亮牌时才显示牌型 (Loser/Ab: aliveHandCards 为 null, sendCards 已保持背面)
				var chairID = this.getChairID();
				var showdownCards = this._getCardsForRender(chairID);
				var isShowdownAlive = Array.isArray(showdownCards) && showdownCards.length === 3 && (showdownCards[0]||showdownCards[1]||showdownCards[2]);
				if (isShowdownAlive) {
					this.showType(true);
					if (this.cardsNode) { this.cardsNode.active = true; }
					if (this.cardTypeNode) { this.cardTypeNode.active = true; }
				}
				this.updateStateSprite();
			}
		} 
		else if(router === 'UpdateGameCardBg') {
			// 观战者: 不刷背景(避免不必要的 SpriteFrame 调用)
			if (!_renderGameUI()) { return; }
			this.sendCards(); 
		}
	},

	getCard0Url: function () {
		let cardbg = cc.sys.localStorage.getItem('cardBg');
		let url = 'Game/Common/card_back_0';
		if (cardbg == 'cardBg1') {
			url = 'Game/Common/card_back_0';
		}
		else if (cardbg == 'cardBg2') {
			url = 'Game/Common/card_back_1';
		}
		else if (cardbg == 'cardBg3') {
			url = 'Game/Common/card_back_2';
		}
		else if (cardbg == 'cardBg4') {
			url = 'Game/Common/card_back_3';
		}
		return url;
	},

	sendCards: function (animal) {
		let chairID = this.getChairID();
		// ========== 修复空座位发牌阶段仍显示 3 张牌背: 非有效玩家直接隐藏 ==========
		let valid = this._chairHasValidPlayer(chairID);
		if (!valid) {
			this._hideEmptyChair();
			return;
		}
		// ========== 修复中途观战: 观战者不显示任何牌(连牌背都不显示, 避免误导 A/B/C) ==========
		if (!this._shouldRenderGameUI(chairID)) {
			if (this.cardsNode) { this.cardsNode.active = false; }
			if (this.cardTypeNode) { this.cardTypeNode.active = false; }
			if (this.stateNode) { this.stateNode.active = false; }
			return;
		}
		let cards = this._getCardsForRender(chairID);
		if (cards == null) {
			// handCards 为 null 通常是未进入发牌阶段 (curBureau=0 READY 等待):
			// 整节点隐藏, 不显示空牌背
			this._hideEmptyChair();
			return;
		}
		// ========== 修复发牌立即明牌 BUG ==========
		// 旧逻辑: cards[i]==0 才背面 → 自己的手牌服务端推送的是真实值(非0), 一发牌就正面.
		// 新逻辑: cards[i] 非 0 时, 仍需通过 _shouldShowFace 判断是否有权正面;
		//         未看牌的本人 / 其他玩家 / 空座位 一律背面.
		let showFace = this._shouldShowFace(chairID);
		for (let i = 0; i < this.cardsNodeArray.length; ++i) {
			let url;
			if (cards[i] != 0 && showFace) {
				url = 'Game/Cards/'+cards[i];
			} else {
				url = this.getCard0Url();
			}
			let cardNode = this.cardsNodeArray[i];
			// ========== 防御性: 预制体中未挂 cc.Sprite 组件时, 动态补上 ==========
			let sprite = cardNode ? cardNode.getComponent(cc.Sprite) : null;
			if (cardNode && !sprite) { sprite = cardNode.addComponent(cc.Sprite); }
			if (sprite) { Global.CCHelper.updateSpriteFrame(url, sprite); }
			if (cardNode) {
				cardNode.stopAllActions();
				if (i < this.cardsNodePosArray.length) {
					cardNode.setPosition(this.cardsNodePosArray[i]);
				}
			}
		}
		if (this.cardsNode) { this.cardsNode.active = true; }
		this.node.active = true;
		if (animal) {
			let node_pos = this.node.getPosition();
			let audio_func = cc.callFunc(() => {
				Global.AudioManager.playSound('Game/Common/Audio/foldpai');
			});
			for (let i = 0; i < this.cardsNodeArray.length; ++i) {
				let card_node = this.cardsNodeArray[i];
				let card_node_pos = card_node.getPosition();
				card_node.setPosition(cc.v2(
					card_node_pos.x-node_pos.x,
					card_node_pos.y-node_pos.y
				));
				card_node.setScale(0);
				card_node.runAction(cc.sequence(
					cc.delayTime(0.1*i),
					cc.moveTo(0.2, this.cardsNodePosArray[i]),
					audio_func
				));
				card_node.runAction(cc.sequence(
					cc.delayTime(0.1*i),
					cc.scaleTo(0.2, 1)
				));
			}
		}
	},

	showTwoCards: function () {
		let cards = this._getCardsForRender(this.getChairID());
		if (!Array.isArray(cards)) { return; }
		for (let i = 0; i < this.cardsNodeArray.length-1; ++i) {
			if (cards[i] || cards[i] === 0) {
				let cardNode = this.cardsNodeArray[i];
				// ========== 防御性: 预制体未挂 cc.Sprite 组件时, 动态补上 ==========
				let sprite = cardNode ? cardNode.getComponent(cc.Sprite) : null;
				if (cardNode && !sprite) { sprite = cardNode.addComponent(cc.Sprite); }
				if (sprite) { Global.CCHelper.updateSpriteFrame('Game/Cards/'+cards[i], sprite); }
			}
		}
	},

	showType: function (animal) {
		if (this.stateNode) { this.stateNode.active = false; }
		let cards = this._getCardsForRender(this.getChairID());
		if (!Array.isArray(cards) || cards[0]+cards[1]+cards[2] == 0) {
			return;
		}
		// ========== 防御性: cardTypeNode 或其子节点 type 不存在 (预制体中未创建) 时直接跳过 ==========
		if (!this.cardTypeNode) { return; }
		let typeNode = this.cardTypeNode.getChildByName('type');
		if (!typeNode) {
			// 预制体中没有 type 子节点, 动态创建一个并挂到 cardTypeNode 下
			typeNode = new cc.Node('type');
			typeNode.parent = this.cardTypeNode;
			typeNode.setAnchorPoint(0.5, 0.5);
			typeNode.setPosition(0, 0);
			typeNode.addComponent(cc.Sprite);
			typeNode.setContentSize(this.cardTypeNode.getContentSize());
		}
		this.cardTypeNode.active = true;
		let type = SZLogic.getCardsType(cards);
		let url = 'Game/Sanzhang/';
		let array = ['', 'danzhang', 'duizi', 'shunzi', 'jinhua', 'shunjin', 'baozi'];
		url += array[type];

		let audio = 'Game/Sanzhang/Audio/woman/';
		let user = SZModel.getUserByChairID(this.getChairID());
		if (user && user.userInfo.sex == 0) {
			audio = audio.replace(/woman/, "man");
		}
		let audios = ['', '', 'paiType1', 'paiType2', 'paiType3', 'paiType4', 'paiType5'];

		// ========== 防御性: typeNode 上的 Sprite 组件可能不存在, 不存在则自动补上 ==========
		var spriteComp = typeNode.getComponent(cc.Sprite);
		if (!spriteComp) { spriteComp = typeNode.addComponent(cc.Sprite); }
		Global.CCHelper.updateSpriteFrame(url, spriteComp);
		this.cardTypeNode.stopAllActions();
		this.cardTypeNode.setPosition(this.cardTypeNodePos);
		if (animal) {
			let x = this.cardTypeNodePos.x;
			let y = this.cardTypeNodePos.y;
			let offx = (this.index == 0)? 125:50;
			this.cardTypeNode.x = x+offx;
			this.cardTypeNode.stopAllActions();
			this.cardTypeNode.runAction(cc.moveTo(0.2, cc.v2(x, y)).easing(cc.easeIn(3.0)));
			if (audios[type].length > 0) {
				audio += audios[type]; 
				this.scheduleOnce(() => {
					Global.AudioManager.playSound(audio);
				}, 0.5);
			}
		}
	},

	onDestroy: function () {
		Global.MessageCallback.removeListener('RoomMessagePush', this);
		Global.MessageCallback.removeListener('GameMessagePush', this);
		Global.MessageCallback.removeListener('ReConnectSuccess', this);
		Global.MessageCallback.removeListener('UpdateGameCardBg', this);
	},
});

