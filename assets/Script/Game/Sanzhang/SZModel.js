var model     = module.exports;
var SZProto   = require('./SZProto');
var RoomProto = require('../../API/RoomProto');
var enumeration       = require('../../Constant/enumeration');

model.init = function() {
	console.log("SZModel init");
	Global.MessageCallback.addListener('RoomMessagePush', this);
	Global.MessageCallback.addListener('GameMessagePush', this);
};

model.setEntryRoomData = function(msg) {
	/* 游戏数据,随时可恢复场景 */
	if (!msg) {
		console.error('[SZModel.setEntryRoomData] msg is null/undefined, abort to avoid TypeError');
		return;
	}
	// 防御性初始化: 缺字段补默认值, 避免服务端 scene push 结构变动/兼容版本差异时直接抛错
	msg.roomUserInfoArr = msg.roomUserInfoArr || [];
	msg.gameRule        = msg.gameRule || {};
	msg.gameData        = msg.gameData || {};
	if (typeof msg.gameRule.maxPlayerCount !== 'number') { msg.gameRule.maxPlayerCount = 6; }
	if (typeof msg.gameRule.minPlayerCount !== 'number') { msg.gameRule.minPlayerCount = 2; }
	if (typeof msg.gameRule.bureau         !== 'number') { msg.gameRule.bureau = 6; }
	if (typeof msg.gameRule.gameType       !== 'number') { msg.gameRule.gameType = enumeration.gameType.SZ; }
	// ========== 问题2防御: 服务端scene push缺 maxScore/baseScore 字段时退回默认值 20/1,
	//            避免 SZOperate 中 maxPour=(undefined||0)*(undefined||1)=0 导致所有封顶限制失效,
	//            同时也避免 maxScore=4(历史默认值)时"3 6 9 之后无法加注"的误判.
	if (typeof msg.gameRule.maxScore       !== 'number' || msg.gameRule.maxScore < 1) { msg.gameRule.maxScore = 20; }
	if (typeof msg.gameRule.baseScore      !== 'number' || msg.gameRule.baseScore < 1) { msg.gameRule.baseScore = 1; }
	if (typeof msg.gameRule.roundType      !== 'number') { msg.gameRule.roundType = 0; }
	if (!Array.isArray(msg.gameRule.addScores) || msg.gameRule.addScores.length === 0) { msg.gameRule.addScores = [1]; }
	this.gameInited      = true;
	this.roomUserInfoArr = msg.roomUserInfoArr;
	this.gameRule        = msg.gameRule;
	this.roomID          = msg.roomID || '';
	this.roomCreatorInfo = msg.roomCreatorInfo || null;

	this.gameStatus      = (typeof msg.gameData.gameStatus === 'number') ? msg.gameData.gameStatus : 0;
	this.gameStarted     = !!msg.gameData.gameStarted;
	this.tick            = (typeof msg.gameData.tick === 'number') ? msg.gameData.tick : 0;
	this.bankerChairID   = (typeof msg.gameData.bankerChairID === 'number') ? msg.gameData.bankerChairID : -1;
	this.pourScores      = msg.gameData.pourScores || {};
	this.handCards       = msg.gameData.handCards || {};
	this.curBureau       = (typeof msg.gameData.curBureau === 'number') ? msg.gameData.curBureau : 0;
	this.maxBureau       = (typeof msg.gameData.maxBureau === 'number') ? msg.gameData.maxBureau : this.gameRule.bureau;
	this.chairCount      = (typeof msg.gameData.chairCount === 'number') ? msg.gameData.chairCount : this.gameRule.maxPlayerCount;
	this.lookCards       = msg.gameData.lookCards || {};
	this.loser           = msg.gameData.loser || {};
	this.round           = (typeof msg.gameData.round === 'number') ? msg.gameData.round : 0;
	this.curChairID      = (typeof msg.gameData.curChairID === 'number') ? msg.gameData.curChairID : -1;
	this.curScore        = (typeof msg.gameData.curScore === 'number') ? msg.gameData.curScore : 0;
	this.result          = msg.gameData.result || null;
	this.curScores       = msg.gameData.curScores || {};
	this.userStatusArray = msg.gameData.userStatusArray || [];
	this.userTrustArray  = msg.gameData.userTrustArray || [];
	// ========== 问题2兜底: 跨局累计净输赢 (每局 GAME_RESULT_PUSH 的 winScores 按 chair 累加),
	//   总结算看门狗兜底组装 SZResult 用. 进入房间/重连 init 时清零重新累计. ==========
	this.totalWinScores  = [];
	// ========== 规则 L67-152 合规: 最小加注增量 + 加注轮次计数 ==========
	//   lastRaiseDelta: 上一手加注实际增量, 下家最小 addValue ≥ 此值. 开局 = baseBet (CurScore 初值)
	this.lastRaiseDelta  = (typeof msg.gameData.lastRaiseDelta === 'number') ? msg.gameData.lastRaiseDelta : (this.curScore > 0 ? this.curScore : (this.getAddScores()||[1])[0]*(this.gameRule.baseScore||1));
	//   raiseRoundCount: 本局已发生的加注次数 (Type=2 每次+1), 到达 maxRaiseRound 后不允许再加注
	this.raiseRoundCount = (typeof msg.gameData.raiseRoundCount === 'number') ? msg.gameData.raiseRoundCount : 0;
	//   myTargetLevel: 前端本地跟踪本人达到的闷基准档位 (计算差额用), 场景进入时 = CurScore (若 CurScore=0 则 NONE 阶段, 下一局 StartGame 刷新到 baseBet 时再同步)
	this.myTargetLevel   = (typeof msg.gameData.targetLevels !== 'undefined' && Array.isArray(msg.gameData.targetLevels) && this.getMyChairID() != null && msg.gameData.targetLevels[this.getMyChairID()] != null)
		? msg.gameData.targetLevels[this.getMyChairID()]
		: (this.curScore > 0 ? this.curScore : 0);
	// ========== 修复中途加入观战判定: 保存本局开始时的 chair→uid 快照 ==========
	// 服务端 sz/game.go 中: BureauStartChairUids[chair] 存的是 StartGame 时坐在该座位的玩家 uid.
	// 中途加入者坐在该 chair 时, 其 uid != BureauStartChairUids[chair],
	// 前端据此判定为"观战/等待下一局玩家", 不显示牌背/下注/按钮, 原玩家 A/B 也不会误认为他是本轮参与者.
	this.bureauStartChairUids = Array.isArray(msg.gameData.bureauStartChairUids)
		? msg.gameData.bureauStartChairUids.slice()
		: [];
	this.askForExitArr   = null;
	this.myUid           = Global.UserModel.uid;
	// ========== 异步比牌 / 全下 / 摊牌 ==========
	// 配置: 房规是否允许"闷 vs 闷"互相比牌 (false → 发起比牌前必须先看牌)
	this.enableMuteVsMuteCompare = (typeof msg.gameRule.enableMuteVsMuteCompare === 'boolean')
		? msg.gameRule.enableMuteVsMuteCompare
		: true;
	// 全下状态: [chair] -> boolean; 开局为 false. 服务端 AllIn push 更新它
	var chairCountInit = (typeof this.chairCount === 'number') ? this.chairCount : ((this.gameRule && typeof this.gameRule.maxPlayerCount === 'number') ? this.gameRule.maxPlayerCount : 6);
	this.allInArray = Array.isArray(msg.gameData.allInArray)
		? msg.gameData.allInArray.slice()
		: (new Array(chairCountInit)).fill(false);
	// 挂起的比牌邀请: {fromChairID, toChairID, timeoutSec, fee} 或 null
	this.pendingCompare = msg.gameData.pendingCompare || null;
	// 摊牌状态: 进入 showdown 后不为 null, {aliveHandCards, pots, winnersPerPot}
	this.showdownState = null;
	// ========== 修复: setEntryRoomData 只把 roomUserInfoArr 赋值了, 但没同步扩容/初始化 handCards/userStatusArray/
	//           bureauStartChairUids 等平行容器, 导致断线重连或直接进入游戏态时, 闲家(非本人)的平行数组条目是 undefined,
	//           进而各种 getHandCardsByChairID/getUserStatusByChairID 取到 undefined, SZHead/SZCards gameInit 抛异常后跳过渲染.
	//           这里对已经在 roomUserInfoArr 的每个 user, 复用 addUser 补全平行容器 (先临时清空 roomUserInfoArr 再逐个 addUser,
	//           避免 addUser 内部去重 splice 导致顺序变化).
	try {
		var tmpUsers = Array.isArray(this.roomUserInfoArr) ? this.roomUserInfoArr.slice() : [];
		this.roomUserInfoArr = [];
		for (var _u = 0; _u < tmpUsers.length; ++_u) {
			this.addUser(tmpUsers[_u]);
		}
	} catch (syncErr) {
		console.error('[SZModel.setEntryRoomData] sync user parallel arrays err:', syncErr);
	}
};

model.getRoomData = function () {
	var msg = {
		gameInited: true,
		roomUserInfoArr: this.roomUserInfoArr,
		gameRule: this.gameRule,
		roomID: this.roomID,
		roomCreatorInfo: this.roomCreatorInfo,
		gameData: {
			gameStatus: this.gameStatus,
			gameStarted: this.gameStarted,
			tick: this.tick,
			bankerChairID: this.bankerChairID,
			pourScores: this.pourScores,
			handCards: this.handCards,
			curBureau: this.curBureau,
			maxBureau: this.maxBureau,
			chairCount: this.chairCount,
			lookCards: this.lookCards,
			loser: this.loser,
			round: this.round,
			curChairID: this.curChairID,
			curScore: this.curScore,
			result: this.result,
			curScores: this.curScores,
			userStatusArray: this.userStatusArray,
			userTrustArray: this.userTrustArray,
			askForExitArr: this.askForExitArr,
			myUid: Global.UserModel.uid,
		},
	};
	return msg;
},

model.getGameInited = function () {
	return this.gameInited;
};

model.setGameInited = function (value) {
	this.gameInited = value;
};

model.getRoomCreatorChairID = function () {
	let creatorUid = this.roomCreatorInfo && this.roomCreatorInfo.uid;
	if (creatorUid == null) { return null; }
	let creatorUidStr = String(creatorUid);
	for (let user of this.roomUserInfoArr) {
		if (!user || !user.userInfo) { continue; }
		if (String(user.userInfo.uid) === creatorUidStr) {
			return user.chairID;
		}
	}
	return null;
};

model.getGameType = function () {
	return this.gameRule.gameFrameType;
};

model.getGameStarted = function () {
	return this.gameStarted;
};

model.getRoomID = function() {
	return this.roomID;
};

model.getCurBureau = function() {
	return this.curBureau;
};

model.getMaxBureau = function() {
	return this.maxBureau;
};

model.getCurRound = function () {
	return this.round;
};

model.getMaxRound = function () {
	return [0, 10, 15, 20][this.gameRule.roundType];
};

model.getCurScore = function () {
	return this.curScore;
};

model.getCurChairID = function () {
	return this.curChairID;
};

model.messageCallbackHandler = function(router, msg) {
	if(router === 'RoomMessagePush') {
		if(msg.type === RoomProto.GET_ROOM_SCENE_INFO_PUSH) {
			this.setEntryRoomData(msg.data);
		}
		else if(msg.type === RoomProto.OTHER_USER_ENTRY_ROOM_PUSH) {
			if(!this.gameInited) { return; }
			this.addUser(msg.data.roomUserInfo);
		}
		else if(msg.type === RoomProto.USER_LEAVE_ROOM_PUSH) {
			if(!this.gameInited) { return; }
			this.delUser(msg.data.roomUserInfo.chairID);
			if(msg.data.roomUserInfo.chairID === this.getMyChairID()) {
				this.onDestroy();
			}
		}
		else if(msg.type === RoomProto.USER_READY_PUSH) {
			if(!this.gameInited) { return; }
			this.userReady(msg.data.chairID);
		}
		else if(msg.type === RoomProto.ASK_FOR_DISMISS_PUSH) {
			if(!this.gameInited) { return; }
			this.askForExitArr = msg.data.chairIDArr;
			if (msg.data.chairIDArr.indexOf(false) != -1) {
				this.askForExitArr = null;
			}
		}
		else if(msg.type === RoomProto.ROOM_DISMISS_PUSH) {
			if(!this.gameInited) { return; }
			this.askForExitArr   = null;
			this.roomDismissReason = msg.data.reason;
			if (msg.data.reason != enumeration.gameRoomDismissReason.BUREAU_FINISHED) {
				this.onDestroy();
			}
		}
		else if(msg.type === RoomProto.USER_CHANGE_SEAT_PUSH) {
			if(!this.gameInited) { return; }
			let targetUidStr = msg.data ? String(msg.data.uid) : null;
			if (targetUidStr == null) { return; }
			for (let user of this.roomUserInfoArr) {
				if (user && user.userInfo && String(user.userInfo.uid) === targetUidStr) {
					user.chairID = msg.data.toChairID;
				}
			}
		}
		else if(msg.type === RoomProto.ROOM_USER_INFO_CHANGE_PUSH) {
			if(!this.gameInited) { return; }
			let changeUidStr = msg.data && msg.data.changeInfo ? String(msg.data.changeInfo.uid) : null;
			if (changeUidStr == null) { return; }
			for (let i = 0; i < this.roomUserInfoArr.length; ++i) {
				let user = this.roomUserInfoArr[i];
				if (user && user.userInfo && String(user.userInfo.uid) === changeUidStr) {
					for (let key in msg.data.changeInfo) {
						user.userInfo[key] = msg.data.changeInfo[key];
					}
				}
			}
		}
		else if(msg.type === RoomProto.USER_OFF_LINE_PUSH) {
			if(!this.gameInited) { return; }
			let user = this.getUserByChairID(msg.data.chairID);
			if (user) {
				user.userStatus |= RoomProto.userStatusEnum.OFFLINE;
			}
		}
		else if(msg.type === RoomProto.USER_RECONNECT_PUSH) {
			// ========== 修复: 收到 412 重连推送清掉本地 OFFLINE 位, 与服务端状态保持一致 ==========
			if(!this.gameInited) { return; }
			let userR = this.getUserByChairID(msg.data.chairID);
			if (userR) {
				userR.userStatus &= ~RoomProto.userStatusEnum.OFFLINE;
			}
		}
	}
	else if(router === 'GameMessagePush') {
		if(!this.gameInited) { return; }
		if(msg.type === SZProto.GAME_BUREAU_PUSH) {
			this.curBureau = msg.data.curBureau;
		}
		else if(msg.type === SZProto.GAME_ROUND_PUSH) {
			this.round = msg.data.round;
		}
		else if(msg.type === SZProto.GAME_POUR_SCORE_PUSH) {
			this.pourScore(msg.data.chairID, msg.data.score);
			// ========== 规则 L67-152: 每次加注成功后, 服务端会推送新的 lastRaiseDelta/raiseRoundCount, 立即刷新客户端 ==========
			if (typeof msg.data.lastRaiseDelta === 'number') { this.lastRaiseDelta = msg.data.lastRaiseDelta; }
			if (typeof msg.data.raiseRoundCount === 'number') { this.raiseRoundCount = msg.data.raiseRoundCount; }
			// 如果是玩家本人自己 pour 成功: 将本人档位同步到当前 CurScore (跟注: 目标=CurScore; 加注: 后端已将 CurScore 提升到新档位)
			if (msg.data.chairID != null && msg.data.chairID === this.getMyChairID()) {
				this.myTargetLevel = (typeof this.curScore === 'number' && this.curScore > 0) ? this.curScore : this.myTargetLevel;
			}
		}
		else if(msg.type === SZProto.GAME_LOOK_PUSH) {
			if (msg.data.cards) {
				this.handCards[msg.data.chairID] = msg.data.cards;
			}
			this.lookCards[msg.data.chairID] = 1;
			this.userStatusArray[msg.data.chairID] |= SZProto.userStatus.LOOK;
		}
		else if(msg.type === SZProto.GAME_RESULT_PUSH) {
			this.result = msg.data.result;
			this.handCards = this.result.handCards;
			this.curScores = this.result.curScores;
			this.tick = 0;
			// ========== 问题2兜底数据: 本地按 chair 累计每局 winScores → totalWinScores ==========
			//   服务端最后一局结束后应推 GAME_END_PUSH(409) 总结算;
			//   若 409 丢失/服务端旧版本不推, 客户端"总结算看门狗"用这份累计数据兜底组装 SZResult.
			try {
				if (!Array.isArray(this.totalWinScores)) { this.totalWinScores = []; }
				var wsArr = this.result ? this.result.winScores : null;
				if (Array.isArray(wsArr)) {
					var wsChairCount = this.getChairCount() || wsArr.length || 6;
					for (var wi = 0; wi < wsChairCount; ++wi) {
						this.totalWinScores[wi] = (this.totalWinScores[wi] || 0) + (typeof wsArr[wi] === 'number' ? wsArr[wi] : 0);
					}
				}
			} catch (twsErr) { console.warn('[SZModel] accumulate totalWinScores err:', twsErr); }
		}
		else if(msg.type === SZProto.GAME_STATUS_PUSH) {
			this.tick = msg.data.tick;
			this.gameStatus = msg.data.gameStatus;
			this.gameStarted = true;
			if (this.gameStatus == SZProto.gameStatus.NONE) {
				for (let user of this.roomUserInfoArr) {
					user.userStatus &= ~RoomProto.userStatusEnum.READY;
				}
				this.result = null;
				this.handCards = [null, null, null, null, null, null, null, null, null, null];
				this.pourScores = [null, null, null, null, null, null, null, null, null, null];
				this.lookCards = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
				this.userStatusArray = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
				this.round = 0;
				// ========== 规则 L67-152: NONE 阶段清零加注状态, 下一 StartGame 再设 baseBet ==========
				var baseBet = ((this.getAddScores()||[1])[0]) * (this.gameRule.baseScore||1);
				this.lastRaiseDelta = baseBet;
				this.raiseRoundCount = 0;
				this.myTargetLevel = 0;
				// ========== NONE 阶段: 清理比牌邀请/全下/摊牌状态 ==========
				var cc = this.getChairCount() || 6;
				this.allInArray = (new Array(cc)).fill(false);
				this.pendingCompare = null;
				this.showdownState = null;
			}
		}
		else if(msg.type === SZProto.GAME_BANKER_PUSH) {
			this.bankerChairID = msg.data.bankerChairID;
		}
		else if(msg.type === SZProto.GAME_SEND_CARDS_PUSH) {
			this.handCards = msg.data.handCards;
			// 修复: 同步更新 bureauStartChairUids, 让客户端正确识别本局参与者.
			// 之前服务端 StartGame 后未主动推送 GET_ROOM_SCENE_INFO_PUSH, 客户端的 bureauStartChairUids 仍是空数组,
			// isBureauPlayer 走 fallback 判断 userStatus, 但 userStatus 在 startGame 后服务端设为 Playing 客户端不知道,
			// 导致其他玩家被误判为非本局参与者, 牌背/状态水印不显示.
			if (Array.isArray(msg.data.bureauStartChairUids)) {
				this.bureauStartChairUids = msg.data.bureauStartChairUids.slice();
			}
		}
		else if(msg.type === SZProto.GAME_ABANDON_PUSH) {
			// 防重复: 断线重连/重复推送时, 同一个 chairID 只加入一次 loser
			var chairID = msg.data.chairID;
			if (this.loser.indexOf(chairID) === -1) {
				this.loser.push(chairID);
			}
			this.userStatusArray[chairID] = msg.data.userStatus;
		}
		else if(msg.type === SZProto.GAME_COMPARE_PUSH) {
			if (this.loser.indexOf(msg.data.loseChairID) === -1) {
				this.loser.push(msg.data.loseChairID);
			}
			this.userStatusArray[msg.data.loseChairID] |= SZProto.userStatus.LOSE;
			// 注意: 中途一次比牌胜利的玩家不能设 WIN 最终状态, 否则前端渲染会认为
			// 游戏已经结束 (WIN 徽标/按钮禁用), 后续他还要继续和其他玩家比牌/下注
		}
		else if(msg.type === SZProto.GAME_TURN_PUSH) {
			this.curChairID = msg.data.curChairID;
			if (typeof msg.data.curScore === 'number') { this.curScore = msg.data.curScore; }
			// ========== 规则 L67-152: 每个玩家回合同步加注增量门槛 & 加注轮次计数 ==========
			if (typeof msg.data.lastRaiseDelta === 'number') { this.lastRaiseDelta = msg.data.lastRaiseDelta; }
			if (typeof msg.data.raiseRoundCount === 'number') { this.raiseRoundCount = msg.data.raiseRoundCount; }
			// StartGame 首轮 TURN push 时, 如果 myTargetLevel 为 0 (NONE 阶段残留 / 新加入场景), 则同步到当前档位 CurScore (=底注档位)
			if (this.myTargetLevel == null || this.myTargetLevel === 0) {
				var cs = (typeof this.curScore === 'number') ? this.curScore : 0;
				if (cs > 0) { this.myTargetLevel = cs; }
			}
		}
		else if(msg.type === SZProto.GAME_TRUST_PUSH) {
			this.userTrustArray[msg.data.chairID] = msg.data.trust;
		}
		// ========== 异步比牌 Invite / AllInState / Showdown (规则 § 二 § 三) ==========
		else if(msg.type === SZProto.GAME_COMPARE_INVITE_PUSH) {
			// 全员收到邀请: {fromChairID, toChairID, timeoutSec}
			// (与服务端 GameCompareInvitePushData 一致; 旧版本曾携带 fee, 现已移除)
			this.pendingCompare = {
				fromChairID: msg.data.fromChairID,
				toChairID:   msg.data.toChairID,
				timeoutSec:  (typeof msg.data.timeoutSec === 'number') ? msg.data.timeoutSec : 15,
			};
		}
		else if(msg.type === SZProto.GAME_COMPARE_REPLY_PUSH) {
			// 比牌回复结果广播 (与服务端 GameCompareReplyPushData 一致).
			//   accept=false: 被比方弃牌 (winChairID=发起方, loseChairID=被比方)
			//   accept=true + win/lose 已定: 双方亮牌已比较, 负方出局
			//   accept=true + tie_continue: 平局保留, 双方继续对局
			// 客户端: 不重新发请求, 仅刷新本地状态; UI 由 GAME_ABANDON_PUSH / GAME_COMPARE_PUSH 分别驱动.
			var reply = msg.data || {};
			if (reply.accept === false) {
				// 被比方弃牌 → 直接加入 loser
				if (reply.loseChairID != null && this.loser.indexOf(reply.loseChairID) === -1) {
					this.loser.push(reply.loseChairID);
					this.userStatusArray[reply.loseChairID] |= SZProto.userStatus.ABANDON;
				}
			}
			// 平局保留 (tie_continue) 时不动 loser; 已决胜负分支由 GAME_COMPARE_PUSH 走的 LOSE 标记已在原处理中完成.
			// 主动清理 pendingCompare (回复结束)
			this.pendingCompare = null;
		}
		else if(msg.type === SZProto.GAME_ALL_IN_STATE_PUSH) {
			var cid = msg.data.chairID;
			if (cid != null) {
				if (!Array.isArray(this.allInArray)) {
					this.allInArray = (new Array(this.getChairCount()||6)).fill(false);
				}
				if (cid >= this.allInArray.length) {
					// 扩容
					while (this.allInArray.length <= cid) { this.allInArray.push(false); }
				}
				this.allInArray[cid] = !!msg.data.isAllIn;
				// 缓存本次全下压入筹码 (用于UI提示, 服务端字段名 pouredSoFar, 旧版客户端用 amount, 兼容双名)
				if (!this.allInPourMap) { this.allInPourMap = {}; }
				this.allInPourMap[cid] = (typeof msg.data.pouredSoFar === 'number')
					? msg.data.pouredSoFar
					: (typeof msg.data.amount === 'number' ? msg.data.amount : 0);
			}
		}
		else if(msg.type === SZProto.GAME_SHOWDOWN_PUSH) {
			// 摊牌: 记录全员亮牌状态 & pots/winnersPerPot (供 SZCards 渲染 5s 亮牌)
			// 服务端字段名为 handCards (参见 GameShowdownPushData). 旧版前端误用 aliveHandCards,
			// 这里同步保留两个引用做向后兼容 (其他模块引用 showdownState.aliveHandCards 时不会立即崩).
			var handCards = Array.isArray(msg.data.handCards) ? msg.data.handCards : [];
			this.showdownState = {
				handCards:      handCards,
				aliveHandCards: handCards, // 别名, 向后兼容 (旧代码引用)
				pots:           Array.isArray(msg.data.pots) ? msg.data.pots : [],
				winnersPerPot:  Array.isArray(msg.data.winnersPerPot) ? msg.data.winnersPerPot : [],
			};
		}
	}
};

model.pourScore = function(chairID, score) {
	if (!this.pourScores[chairID]) {
		this.pourScores[chairID] = [];
	}
	this.pourScores[chairID].push(score);
};

model.userReady = function(chairID){
	let user = this.getUserByChairID(chairID);
	if(user) {
		user.userStatus |= RoomProto.userStatusEnum.READY;
		user.userStatus |= RoomProto.userStatusEnum.DISMISS;
	}
};

model.getGameRule = function() {
	return this.gameRule;
};

model.getGameStatus = function() {
	return this.gameStatus;
};

model.getTick = function () {
	return this.tick;
};

model.subTick = function (dt) {
	this.tick -= dt;
};

model.setTick = function (tick) {
	this.tick = tick;
};

model.onDestroy = function() {
	console.log("SZModel onDestroy");
	Global.MessageCallback.removeListener('RoomMessagePush', this);
	Global.MessageCallback.removeListener('GameMessagePush', this);
};

model.getBankerChairID = function () {
	return this.bankerChairID;
};

model.getChairCount = function() {
	// 防御: 在 setEntryRoomData() 未执行(或gameRule丢字段)时, 退回默认 6 人座位数
	// 避免 SZHead/SZCards 调用 shouldRenderChair → 内部 getChairCount 抛 TypeError 导致 scene push 后进程崩溃
	if (!this.gameRule || typeof this.gameRule.maxPlayerCount !== 'number') {
		if (typeof this.chairCount === 'number' && this.chairCount > 0) {
			return this.chairCount;
		}
		return 6;
	}
	return this.gameRule.maxPlayerCount; 
};

model.getMyChairID = function() {
	let myUidStr = String(this.myUid);
	let found = false;
	for (let user of this.roomUserInfoArr) {
		if (user && user.userInfo && String(user.userInfo.uid) === myUidStr) {
			this.myChairID = user.chairID;
			found = true;
		}
	}
	if (!found) {
		// 本人已从 roomUserInfoArr 中删除 (离房/被踢) 或从未加入, 清掉陈旧缓存避免后续判断错
		this.myChairID = null;
	}
	return this.myChairID;
};

model.getUserByChairID = function(chairID) {
	for (let user of this.roomUserInfoArr) {
		if (user.chairID == chairID) {
			return user;
		}
	}
	return null;
};

model.addUser = function(user) {
	if (!user || typeof user.chairID !== 'number') { return; }
	for(var i = 0; i < this.roomUserInfoArr.length; ++i) {
		if(this.roomUserInfoArr[i].chairID === user.chairID) {
			this.roomUserInfoArr.splice(i, 1);
		}
	}
	this.roomUserInfoArr.push(user);

	// ========== 修复 OTHER_USER_ENTRY_ROOM_PUSH 进房报错: 新玩家进房后同步所有平行数组/对象 ==========
	// 之前只 roomUserInfoArr.push(user) → handCards/userStatusArray/lookCards/pourScores 等容器没有对应条目
	// → SZCards/SZHead gameInit 时 getHandCardsByChairID / getUserStatusByChairID 等访问 undefined.cards 或 undefined[n] → TypeError
	var chairID  = user.chairID;
	var chairCnt = (typeof this.chairCount === 'number' && this.chairCount > 0) ? this.chairCount : ((this.gameRule && typeof this.gameRule.maxPlayerCount === 'number') ? this.gameRule.maxPlayerCount : 6);

	// 1) 保证所有底层容器非 undefined
	this.handCards       = Array.isArray(this.handCards)       ? this.handCards       : ((this.handCards && typeof this.handCards === 'object') ? this.handCards : []);
	this.lookCards       = Array.isArray(this.lookCards)       ? this.lookCards       : ((this.lookCards && typeof this.lookCards === 'object') ? this.lookCards : []);
	this.pourScores      = Array.isArray(this.pourScores)      ? this.pourScores      : ((this.pourScores && typeof this.pourScores === 'object') ? this.pourScores : []);
	this.curScores       = Array.isArray(this.curScores)       ? this.curScores       : ((this.curScores && typeof this.curScores === 'object') ? this.curScores : []);
	this.userStatusArray = Array.isArray(this.userStatusArray) ? this.userStatusArray : [];
	this.userTrustArray  = Array.isArray(this.userTrustArray)  ? this.userTrustArray  : [];
	this.allInArray      = Array.isArray(this.allInArray)      ? this.allInArray      : [];
	this.bureauStartChairUids = Array.isArray(this.bureauStartChairUids) ? this.bureauStartChairUids : [];

	// 2) 数组类容器按需要扩容到能容纳 chairID(观战者可能 chairID >= chairCount)
	var _ensureArrLen = function (arr, len, fillVal) {
		if (!Array.isArray(arr)) { return arr; }
		while (arr.length < len) { arr.push(fillVal); }
		return arr;
	};
	var needLen = Math.max(chairCnt, chairID + 1);
	_ensureArrLen(this.userStatusArray,     needLen, 0);
	_ensureArrLen(this.userTrustArray,      needLen, false);
	_ensureArrLen(this.allInArray,          needLen, false);
	_ensureArrLen(this.bureauStartChairUids, needLen, null);
	if (Array.isArray(this.handCards))  { _ensureArrLen(this.handCards,  needLen, null); }
	if (Array.isArray(this.lookCards))  { _ensureArrLen(this.lookCards,  needLen, 0); }
	if (Array.isArray(this.pourScores)) { _ensureArrLen(this.pourScores, needLen, []); }
	if (Array.isArray(this.curScores))  { _ensureArrLen(this.curScores,  needLen, 0); }

	// 3) 新玩家默认值 (新进入者: 未看牌/无下注/未弃牌/非全下/非托管)
	if (Array.isArray(this.handCards) || typeof this.handCards === 'object') {
		if (this.handCards[chairID] == null) { this.handCards[chairID] = null; }
	}
	if (Array.isArray(this.lookCards) || typeof this.lookCards === 'object') {
		if (this.lookCards[chairID] == null) { this.lookCards[chairID] = 0; }
	}
	if (Array.isArray(this.pourScores) || typeof this.pourScores === 'object') {
		if (!this.pourScores[chairID]) { this.pourScores[chairID] = []; }
	}
	if (Array.isArray(this.curScores) || typeof this.curScores === 'object') {
		if (this.curScores[chairID] == null) { this.curScores[chairID] = 0; }
	}
};

model.delUser = function(chairID) {
	for (let i = 0; i < this.roomUserInfoArr.length; ++i) {
		if (this.roomUserInfoArr[i].chairID == chairID) {
			this.roomUserInfoArr.splice(i, 1);
			break;
		}
	}
};

model.getPourScoreByChairID = function (chairID) {
	let scores = 0;
	// ========== 防御性: pourScores 容器 undefined/null/非对象时 → 直接返回 0, 避免 "Cannot read property of undefined" ==========
	if (!this.pourScores || typeof this.pourScores !== 'object') { return 0; }
	if (!this.pourScores[chairID]) {
		this.pourScores[chairID] = [];
	}
	for (let score of this.pourScores[chairID]) {
		scores += score;
	}
	return scores;
};

model.getPourScores = function () {
	return this.pourScores;
};

model.getHandCardsByChairID = function (chairID) {
	// ========== 防御性: handCards 未初始化时 (例如旧版本服务端兼容) 直接返回 null, 避免 TypeError ==========
	if (!this.handCards || (typeof this.handCards !== 'object')) { return null; }
	return this.handCards[chairID] || null;
};

model.getResult = function () {
	return this.result;
};

model.getHandCards = function () {
	return this.handCards;
};

model.getIsPlayingByChairID = function (chairID) {
	let user = this.getUserByChairID(chairID);
	if (user && ((user.userStatus&RoomProto.userStatusEnum.READY) > 0 || (user.userStatus&RoomProto.userStatusEnum.PLAYING) > 0)) {
		return true;
	}
	return false;
};

/**
 * 【统一判定】该 chairID 是否要渲染 Head + Cards 整组 UI.
 * 用户需求: "预制体的 Cards 和 Head 都应该对应玩家显示, 有多少个就显示多少".
 * 所以该函数是唯一真值表: SZHead / SZCards 两边都 MUST 调用它做显示/隐藏判定, 保证对称一致.
 *
 * 判定规则(修复问题2: 房主看不到其他玩家头像):
 *  1. chairID 越界 (超出 maxPlayerCount) → 不显示
 *  2. getUserByChairID(chairID) == null (没用户坐在这) → 不显示   ← 核心: 禁止空座占位
 *  3. 其余情况一律显示 (无论: 刚进房未准备 / READY / PLAYING / 弃牌 loser / 结算赢家 / 中途观战)
 *     注意: 以前"等待阶段 curBureau==0 必须 READY 才显示"的规则, 会导致第 2 个玩家进房但还没点准备时,
 *           房主界面完全看不到他的头像和名字, 这是错的. 空座位的过滤已经由上面第 2 条保证.
 *     中途观战玩家(游戏进行中加入)也显示头像(让 A/B 知道有人加入观战), 但由下面 shouldRenderGameUI
 *     进一步控制"本局相关 UI(牌背/下注/状态)"的显示, 避免 A/B 把他误当作本轮参与者.
 *
 * @param {number} chairID
 * @returns {boolean}
 */
model.shouldRenderChair = function (chairID) {
	try {
		if (chairID == null || typeof chairID !== 'number') { return false; }
		if (chairID < 0 || chairID >= this.getChairCount()) { return false; }
		var user = this.getUserByChairID(chairID);
		// 空座位: 没有真实用户 → 彻底隐藏 (Head/Cards 都不显示, 满足"有多少真实玩家显示多少"要求)
		if (!user) { return false; }
		// 其他所有情况(进房未准备 / 已准备 / 局中 / 弃牌输家 / 结算赢家 / 中途观战): 该 chair 有真实用户落座 → 一律显示
		return true;
	} catch (e) {
		console.error('[SZModel.shouldRenderChair] err', e, 'chairID=', chairID);
		return false;
	}
};

/**
 * 判断当前是否处于"游戏未开始/等待下一局"阶段 (gameStatus == NONE 且 result == null).
 * 用于区分"本局 snapshot 有效"和"进入下一局前所有人都平等(准备阶段)"两种场景.
 * @returns {boolean}
 */
model._isWaitingPhase = function () {
	try {
		var gs = (typeof this.gameStatus === 'number') ? this.gameStatus : SZProto.gameStatus.NONE;
		// NONE 阶段且尚未进入开牌结算(result==null) → 等待阶段(准备中)
		return (gs == SZProto.gameStatus.NONE) && !this.result;
	} catch (e) {
		return true;
	}
};

/**
 * 【本局参与者判定】该 chairID 对应的玩家是不是"当前局开始时 snapshot 的原始玩家".
 * 这是中途加入观战 BUG 修复的核心判定:
 *  - 等待阶段(准备中/NONE) → 所有真实落座玩家都是下一局参与者 → 返回 true
 *  - 游戏进行中(发牌/下注/结算) → 必须 bureauStartChairUids[chairID] == 当前该 chair 的用户 uid
 *    中途加入者(游戏进行后才坐进这个 chair) uid 不匹配 → 返回 false(视为观战/等待下一局)
 * 注意: 空座位/越界 chair 统一返回 false.
 * @param {number} chairID
 * @returns {boolean}
 */
model.isBureauPlayer = function (chairID) {
	try {
		if (chairID == null || typeof chairID !== 'number') { return false; }
		if (chairID < 0 || chairID >= this.getChairCount()) { return false; }
		var user = this.getUserByChairID(chairID);
		if (!user || !user.userInfo) { return false; }
		// 等待阶段(准备中): 所有真实玩家都是下一局参与者, 一律视为 BureauPlayer
		if (this._isWaitingPhase()) { return true; }
		// 游戏进行中: 用 snapshot 判断
		var snapUid = null;
		if (Array.isArray(this.bureauStartChairUids) && chairID < this.bureauStartChairUids.length) {
			snapUid = this.bureauStartChairUids[chairID];
		}
		// snapshot 为空(旧版本服务端没推/首局未开始): 退化判断 userStatus 是否 PLAYING/READY, 避免全部变观战
		if (snapUid == null || snapUid === '') {
			var st = user.userStatus || 0;
			return ((st & RoomProto.userStatusEnum.PLAYING) > 0) || ((st & RoomProto.userStatusEnum.READY) > 0);
		}
		// 严格匹配: 当前用户 uid == snapshot uid → 本轮原始玩家
		return (String(snapUid) === String(user.userInfo.uid));
	} catch (e) {
		console.error('[SZModel.isBureauPlayer] err', e, 'chairID=', chairID);
		return false;
	}
};

/**
 * 【游戏 UI 显示判定】该 chairID 是否应该显示"本局游戏相关 UI".
 *  - Head 层: 下注(scorebg)、庄家高亮(light)、输赢浮动分数(winscore/losescore)
 *  - Cards 层: 牌背(cardsNode)、牌型(typebg)、状态水印(state)
 * 返回 false → 观战者/等待下一局, 不渲染游戏 UI, 只保留头像昵称房主标记等身份信息.
 * @param {number} chairID
 * @returns {boolean}
 */
model.shouldRenderGameUI = function (chairID) {
	try {
		// 基础: 必须先通过 shouldRenderChair(真实玩家落座)
		if (!this.shouldRenderChair(chairID)) { return false; }
		return this.isBureauPlayer(chairID);
	} catch (e) {
		console.error('[SZModel.shouldRenderGameUI] err', e, 'chairID=', chairID);
		return false;
	}
};

/**
 * 【本人观战判定】判断当前登录用户是不是"观战/等待下一局"状态.
 * 用于 SZMainDialog.updatePangguan 控制「旁观」水印显示 + 准备/看牌/托管按钮显隐.
 * 判定条件(满足任意一条即观战):
 *  1. getMyChairID() 返回 null 或 >= chairCount (传统超座位观战)
 *  2. 游戏进行中, 且本人不是本局 BureauPlayer(中途加入, 等待下一局)
 *  3. 本人不在 roomUserInfoArr 里
 * @returns {boolean}
 */
model.isSpectator = function () {
	try {
		var myChair = this.getMyChairID();
		var chairCount = this.getChairCount();
		// 条件1: 传统观战 —— 没有 chairID 或超出最大座位数
		if (myChair == null || myChair >= chairCount) { return true; }
		// 等待阶段(准备中): 只要在房间内就不是观战, 可以准备
		if (this._isWaitingPhase()) { return false; }
		// 条件2: 游戏进行中, 本人不是本局 BureauPlayer → 观战(等待下一局)
		return !this.isBureauPlayer(myChair);
	} catch (e) {
		console.error('[SZModel.isSpectator] err', e);
		return true;
	}
};

model.getPlayingUserCount = function () {
	let count = 0;
	for (let user of this.roomUserInfoArr) {
		if (user && ((user.userStatus&RoomProto.userStatusEnum.READY) > 0 || (user.userStatus&RoomProto.userStatusEnum.PLAYING) > 0)) {
			++ count;
		}
	}
	return count;
};

model.getUserStatusByChairID = function (chairID) {
	// ========== 防御性: userStatusArray undefined 或越界 → 返回默认 0, 避免位运算报错 ==========
	if (!Array.isArray(this.userStatusArray)) { return 0; }
	var v = this.userStatusArray[chairID];
	return (typeof v === 'number') ? v : 0;
};

model.getCanCompareChairIDs = function () {
	let array = [];
	for (let user of this.roomUserInfoArr) {
		let userStatus = this.userStatusArray[user.chairID];
		if (((user.userStatus&RoomProto.userStatusEnum.READY) > 0 || (user.userStatus&RoomProto.userStatusEnum.PLAYING) > 0)) {
			if ((userStatus&SZProto.userStatus.ABANDON) == 0 && (userStatus&SZProto.userStatus.LOSE) == 0) {
				array.push(user.chairID);
			}
		}
	}
	return array;
};

model.getTrustByChairID = function (chairID) {
	// ========== 防御性: userTrustArray undefined/越界 → 返回默认 false ==========
	if (!Array.isArray(this.userTrustArray)) { return false; }
	return !!this.userTrustArray[chairID];
};

model.getAddScores = function () {
	return this.gameRule.addScores;
};

// ========== 规则 L67-152 合规: 加注/跟注相关 getter/setter ==========
model.getLastRaiseDelta = function () {
	var d = (typeof this.lastRaiseDelta === 'number') ? this.lastRaiseDelta : 0;
	if (d > 0) { return d; }
	// 回退: baseBet = addScores[0] * baseScore (保持和后端一致)
	var arr = this.getAddScores() || [1];
	return (arr[0] || 1) * ((this.gameRule && this.gameRule.baseScore) ? this.gameRule.baseScore : 1);
};

model.getRaiseRoundCount = function () {
	return (typeof this.raiseRoundCount === 'number') ? this.raiseRoundCount : 0;
};

// 加注轮次上限 = 与服务端 game.go getMaxRaiseRounds() 保持一致:
//   RoundType=1 (10轮总回合) → 5 次加注上限
//   RoundType=2 (15轮) → 8 次
//   RoundType=3 (20轮) → 10 次
// 之前客户端用 {1:10, 2:8, 3:6, 4:4, 5:2} 与服务端 {1:5, 2:8, 3:10} 错位,
// 导致客户端禁用加注按钮但服务端允许, 或客户端允许但服务端拒发 reject 推送.
model.getMaxRaiseRound = function () {
	var rt = (this.gameRule && typeof this.gameRule.roundType === 'number') ? this.gameRule.roundType : 0;
	switch (rt) {
		case 1: return 5;
		case 2: return 8;
		case 3: return 10;
		default: return 10;
	}
};

model.getMyTargetLevel = function () {
	var v = (typeof this.myTargetLevel === 'number') ? this.myTargetLevel : 0;
	// 若首次进入还未初始化, 则用 CurScore 兜底 (保证第一次不会出现巨额差额报错)
	if (v === 0 && typeof this.curScore === 'number' && this.curScore > 0) {
		v = this.curScore;
		this.myTargetLevel = v;
	}
	return v;
};

model.setMyTargetLevel = function (v) {
	this.myTargetLevel = (typeof v === 'number') ? v : 0;
};

// 是否已达到加注上限 (true → 隐藏/禁用"加注"按钮, 只允许 跟/弃/比/看)
model.isRaiseLimitReached = function () {
	var rc = this.getRaiseRoundCount();
	var mx = this.getMaxRaiseRound();
	return rc >= mx;
};

// 单次下注档位所对应的实际筹码倍率 (闷1, 看2, 跟比闷2倍)
model.getMyMult = function () {
	var me = this.getMyChairID();
	if (me != null && this.lookCards && this.lookCards[me]) {
		return 2;
	}
	return 1;
};

model.getCurScoreByChairID = function (chairID) {
	let user = this.getUserByChairID(chairID);
	if (!user) { return 0; }
	if (this.isUnionCreate()) {
		return Math.floor(user.userInfo.score-this.getPourScoreByChairID(chairID));
	}
	else {
		return Math.floor(user.userInfo.score);
	}  
};

model.getRoomCreator = function () {
	return this.roomCreatorInfo;
};

model.isUnionCreate = function () {
	return (this.roomCreatorInfo && this.roomCreatorInfo.creatorType == Global.Enum.roomCreatorType.UNION_CREATE);
};

model.getLookCardByChairID = function (chairID) {
	// ========== 防御性: lookCards 容器 undefined/非对象/越界 → 返回默认 0 (未看牌) ==========
	if (!this.lookCards || typeof this.lookCards !== 'object') { return 0; }
	var v = this.lookCards[chairID];
	return (v === 1) ? 1 : 0;
};

model.getMyUid = function () {
	return this.myUid;
};

model.getRoomDismissReason = function () {
	return this.roomDismissReason;
};

model.isDismissing = function () {
	return !!this.askForExitArr;
};

// ========== 异步比牌 / 全下 / 摊牌: getter ==========
model.getEnableMuteVsMuteCompare = function () {
	return (typeof this.enableMuteVsMuteCompare === 'boolean') ? this.enableMuteVsMuteCompare : true;
};

model.isChairAllIn = function (chairID) {
	if (chairID == null || !Array.isArray(this.allInArray)) { return false; }
	if (chairID < 0 || chairID >= this.allInArray.length) { return false; }
	return !!this.allInArray[chairID];
};

model.getAllInArray = function () {
	if (!Array.isArray(this.allInArray)) {
		this.allInArray = (new Array(this.getChairCount()||6)).fill(false);
	}
	return this.allInArray;
};

model.getPendingCompare = function () {
	return this.pendingCompare || null;
};

// 被比方处理完邀请(回复/超时)后, UI/Dialog 需要主动清理 pendingCompare 避免重弹
model.clearPendingCompare = function () {
	this.pendingCompare = null;
};

model.getShowdownState = function () {
	return this.showdownState || null;
};

model.clearShowdownState = function () {
	this.showdownState = null;
};

