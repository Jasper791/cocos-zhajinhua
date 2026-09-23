/*
 * 三张(炸金花) 协议
 */
let proto = module.exports;

proto.GAME_STATUS_PUSH       = 401; /* 游戏状态推送 */

proto.GAME_SEND_CARDS_PUSH   = 402; /* 发牌推送 */

proto.GAME_LOOK_NOTIFY       = 303; /* 看牌请求 */
proto.GAME_LOOK_PUSH         = 403;

proto.GAME_POUR_SCORE_NOTIFY = 304; /* 下分请求 */
proto.GAME_POUR_SCORE_PUSH   = 404;
proto.GAME_POUR_SCORE_REJECT_PUSH = 417; /* 加注被拒推送 */

proto.GAME_COMPARE_NOTIFY    = 305; /* 比牌请求 */
proto.GAME_COMPARE_PUSH      = 405;

proto.GAME_TURN_PUSH         = 406; /* 操作推送 */

proto.GAME_RESULT_PUSH       = 407; /* 结果推送 */

proto.GAME_END_PUSH          = 409; /* 全部结束推送 */

proto.GAME_CHAT_NOTIFY       = 310; /* 游戏聊天 */
proto.GAME_CHAT_PUSH         = 410;
// ========== 新增(占位, 未与后端确认): 游戏内聊天(表情/常用语/自定义文字)限流拒绝推送 ==========
//   原文件没有这个协议, SZChat.js 发出去的消息(GAME_CHAT_NOTIFY=310)目前没有任何"被服务端拒绝"
//   的反馈通道。421 是参照你给的 RoomProto UserChatRejectPush 编号选的、且刚好是 SZProto 4xx
//   号段里下一个空位, 但这只是猜测, 后端如果没有按这个号实现, 这段代码不会生效(不会报错, 只是
//   永远收不到)。真正启用前必须跟后端对齐: 协议号是否是421、是否复用同一个号段、data 字段结构。
proto.GAME_CHAT_REJECT_PUSH  = 421; /* 游戏聊天被限流拒绝推送 (仅推发起人, 字段待后端确认) */

proto.GAME_BUREAU_PUSH       = 411; /* 局数推送 */ 

proto.GAME_ABANDON_NOTIFY    = 312; /* 弃牌请求 */
proto.GAME_ABANDON_PUSH      = 412;

proto.GAME_ROUND_PUSH        = 413; /* 轮数推送 */
proto.GAME_BANKER_PUSH       = 414; /* 庄家推送 */

proto.GAME_TRUST_NOTIFY      = 315; /* 托管 */
proto.GAME_TRUST_PUSH        = 415; /* 托管 */

proto.GAME_REVIEW_NOTIFY     = 316; /* 牌面回顾 */
proto.GAME_REVIEW_PUSH       = 416;

proto.GAME_POUR_SCORE_REJECT_PUSH = 417; /* 加注被拒推送 */

/* ========== 异步比牌 (Invite / Reply) + 全下状态 + 摊牌 ==========
 * 协议号必须与服务端 msqp/game/component/sz/proto.go 严格一致:
 *   GameCompareInviteNotify = 306, GameCompareReplyNotify = 307,
 *   GameShowdownPush = 408, GameCompareInvitePush = 418,
 *   GameCompareReplyPush = 419, GameAllInStatePush = 420
 * 之前客户端把这几个号写错位, 导致服务端消息被静默丢弃或被其他类型分支误处理.
 */
proto.GAME_COMPARE_INVITE_NOTIFY = 306; /* 发起比牌邀请 (发起方→服务器) */
proto.GAME_COMPARE_REPLY_NOTIFY  = 307; /* 被比方回复比牌邀请: accept=true/false */
proto.GAME_COMPARE_INVITE_PUSH   = 418; /* 全员广播: 玩家 A 向玩家 B 发起比牌邀请 */
proto.GAME_COMPARE_REPLY_PUSH     = 419; /* 全员广播: 比牌回复结果 (accept/winChairID/loseChairID/reason) */
proto.GAME_ALL_IN_STATE_PUSH     = 420; /* 全员广播: 玩家全下状态 */
proto.GAME_SHOWDOWN_PUSH         = 408; /* 全员广播: 进入摊牌 (全员亮牌 + 主/边池明细) */

proto.gameStatus = {
	NONE:       0, /* 等待操作 */
	SEND_CARDS: 1, /* 发牌中 */ 
	POUR_SCORE: 2, /* 下分中 */
	RESULT:     3, /* 显示结果 */
};

proto.gameStatusTm = {
	NONE:       0, /* 等待操作 */
	SEND_CARDS: 1, /* 发牌中 */ 
	POUR_SCORE: 15, /* 下分中 */
	RESULT:     5, /* 显示结果 */
};

proto.gameType = {
	NONE: 0, /* 不闷 */ 
	MEN1: 1, /* 闷一轮 */ 
	MEN2: 2, /* 闷二轮 */ 
	MEN3: 3, /* 闷三轮 */ 
};

proto.roundType = { /* 轮数 */ 
	ROUND10: 1, /* 10轮 */ 
	ROUND15: 2, /* 15轮 */ 
	ROUND20: 3, /* 20轮 */ 
};

proto.cardsType = {
	DANZHANG: 1, /* 单牌 */ 
	DUIZI:    2, /* 对子 */ 
	SHUNZI:   3, /* 顺子 */ 
	JINHUA:   4, /* 金花 */ 
	SHUNJIN:  5, /* 顺金 */ 
	BAOZI:    6, /* 豹子 */ 
};

proto.userStatus = { /* 玩家状态 */ 
	NONE:           0,
	ABANDON:        1,  /* 放弃 */
	TIMEOUTABANDON: 2,  /* 超时放弃 */
	LOOK:           4,  /* 看牌 */
	LOSE:           8,  /* 比牌失败 */
	WIN:            16, /* 胜利 */
};

/*
 * 状态推送
 */
proto.gameStatusPush = function (gameStatus, tick) {
	return {
		type: this.GAME_STATUS_PUSH,
		data: {
			gameStatus: gameStatus,
			tick: tick,
		},
	};
};

proto.gameSendCardPush = function (handCards) {
	return {
		type: this.GAME_SEND_CARDS_PUSH,
		data: {
			handCards: handCards,
		},
	};
};

/*
 * 看牌
 */
proto.gameLookCardsNotify = function (cuopai) {
	return {
		type: this.GAME_LOOK_NOTIFY,
		data: {
			cuopai: cuopai,
		},
	};
};

proto.gameLookCardsPush = function (chairID, cards, cuopai) {
	return {
		type: this.GAME_LOOK_PUSH,
		data: {
			chairID: chairID,
			cards: cards,
			cuopai: cuopai,
		},
	};
};

/*
 * 下分
 * @param Number score 分数
 * @param Number type 类型 1跟注 2加注 0其他方式（底或比牌）
 */
proto.gamePourScoreNotify = function (score, type) {
	return {
		type: this.GAME_POUR_SCORE_NOTIFY,
		data: {
			score: score,
			type: type,
		},
	};
};

proto.gamePourScorePush = function (chairID, score, chairScore, scores, type) {
	return {
		type: this.GAME_POUR_SCORE_PUSH,
		data: {
			chairID: chairID,
			score: score,
			chairScore: chairScore,
			scores: scores,
			type: type,
		},
	};
};

/*
 * 可压分推送
 */
proto.gameCanPourScorePush = function () {

};

/*
 * 比牌
 * @param chairID Number 比牌的chairID
 */
proto.gameCompareNotify = function (chairID) {
	return {
		type: this.GAME_COMPARE_NOTIFY,
		data: {
			chairID: chairID,
		},
	};
};

proto.gameComparePush = function (fromChairID, toChairID, winChairID, loseChairID) {
	return {
		type: this.GAME_COMPARE_PUSH,
		data: {
			fromChairID: fromChairID,
			toChairID: toChairID,
			winChairID: winChairID,
			loseChairID: loseChairID,
		},
	};
};

proto.gameResultPush = function (result) {
	return {
		type: this.GAME_RESULT_PUSH,
		data: {
			result: result,
		},
	};
};

proto.gameChatNotify = function (type, msg, recipientID) {
	return {
		type: this.GAME_CHAT_NOTIFY,
		data: {
			type: type,
			msg: msg,
			recipientID: recipientID,
		},
	};
};

proto.gameChatPush = function (chairID, type, msg, recipientID) {
	return {
		type: this.GAME_CHAT_PUSH,
		data: {
			chairID: chairID,
			type: type,
			msg: msg,
			recipientID: recipientID,
		},
	};
};

// ========== 新增(占位, 未与后端确认): 配套 GAME_CHAT_REJECT_PUSH ==========
//   字段是照着 gameChatPush 的风格猜的(chairID=被拒的发起人, reason=拒绝原因,
//   waitSecond=还要等多少秒), 跟后端对齐真实字段后再改。
proto.gameChatRejectPush = function (chairID, reason, waitSecond) {
	return {
		type: this.GAME_CHAT_REJECT_PUSH,
		data: {
			chairID: chairID,
			reason: reason,
			waitSecond: waitSecond,
		},
	};
};

proto.gameBureauPush = function (curBureau) {
	return {
		type: this.GAME_BUREAU_PUSH,
		data: {
			curBureau: curBureau,
		},
	};
};

/*
 * @param Number type 1主动弃牌 0其他
 */
proto.gameAbandonNotify = function (type) {
	return {
		type: this.GAME_ABANDON_NOTIFY,
		data: {
			type: type,
		},
	};
};

proto.gameAbandonPush = function (chairID, userStatus, type) {
	return {
		type: this.GAME_ABANDON_PUSH,
		data: {
			chairID: chairID,
			userStatus: userStatus,
			type: type,
		},
	};
};

proto.gameRoundPush = function (round) {
	return {
		type: this.GAME_ROUND_PUSH,
		data: {
			round: round,
		},
	};
};

proto.gameBankerPush = function (bankerChairID) {
	return {
		type: this.GAME_BANKER_PUSH,
		data: {
			bankerChairID: bankerChairID,
		},
	};
};

proto.gameTurnPush = function (curChairID, curScore) {
	return {
		type: this.GAME_TURN_PUSH,
		data: {
			curChairID: curChairID, 
			curScore: curScore,
		},
	};
};

proto.gameEndPush = function (result, winMost, loseMost, creater) {
	return {
		type: this.GAME_END_PUSH,
		data: {
			result: result,
			winMost: winMost,
			loseMost: loseMost,
			creater: creater,
		},
	};
};

proto.gameTrushNotify = function (trust) {
	return {
		type: this.GAME_TRUST_NOTIFY,
		data: {
			trust: trust,
		},
	};
};

proto.gameTrushPush = function (chairID, trust) {
	return {
		type: this.GAME_TRUST_PUSH,
		data: {
			chairID: chairID,
			trust: trust,
		},
	};
};

proto.gameReviewNotify = function () {
	return {
		type: this.GAME_REVIEW_NOTIFY,
		data: {
		},
	};
};

proto.gameReviewPush = function (list) {
	return {
		type: this.GAME_REVIEW_PUSH,
		data: {
			list: list,
		},
	};
};

/*
 * 异步比牌 Invite: 发起方 notify 后端
 * @param chairID Number 被比牌的 chairID
 */
proto.gameCompareInviteNotify = function (chairID) {
	return {
		type: this.GAME_COMPARE_INVITE_NOTIFY,
		data: {
			chairID: chairID,
		},
	};
};

/*
 * 异步比牌 Reply: 被比方回复 (接受/弃牌)
 * @param accept Boolean 是否接受比牌; false = 主动弃牌
 */
proto.gameCompareReplyNotify = function (accept) {
	return {
		type: this.GAME_COMPARE_REPLY_NOTIFY,
		data: {
			accept: !!accept,
		},
	};
};

/*
 * 邀请推送 (全员广播): A 邀请 B 比牌 → B 需要 Reply, 其余人等待.
 * 字段与服务端 msqp/game/component/sz/proto.go GameCompareInvitePushData 严格一致:
 *   {fromChairID, toChairID, timeoutSec} (无 fee 字段; 发起方实际扣费由 GAME_POUR_SCORE_PUSH 同步)
 * @param fromChairID Number 发起方
 * @param toChairID   Number 被比方
 * @param timeoutSec  Number 倒计时秒数
 */
proto.gameCompareInvitePush = function (fromChairID, toChairID, timeoutSec) {
	return {
		type: this.GAME_COMPARE_INVITE_PUSH,
		data: {
			fromChairID: fromChairID,
			toChairID: toChairID,
			timeoutSec: timeoutSec,
		},
	};
};

/*
 * 比牌回复结果推送 (全员广播, 与服务端 GameCompareReplyPushData 一致).
 *   accept=false (弃牌): winChairID=发起方, loseChairID=被比方
 *   accept=true  (接受且已比较): winChairID/loseChairID 携带比较结果
 *   accept=true + 平局保留: winChairID=-1, loseChairID=-1, reason="tie_continue"
 * @param fromChairID Number 发起方座位
 * @param toChairID   Number 被比方座位
 * @param winChairID  Number 赢家座位 (-1 表示平局保留)
 * @param loseChairID Number 输家座位 (-1 表示平局保留)
 * @param accept      Boolean 被比方是否接受比牌 (false=弃牌)
 * @param reason      String  结果原因 (target_abandon/accept_decided/tie_continue)
 */
proto.gameCompareReplyPush = function (fromChairID, toChairID, winChairID, loseChairID, accept, reason) {
	return {
		type: this.GAME_COMPARE_REPLY_PUSH,
		data: {
			fromChairID: fromChairID,
			toChairID: toChairID,
			winChairID: winChairID,
			loseChairID: loseChairID,
			accept: !!accept,
			reason: reason || '',
		},
	};
};

/*
 * 全下状态推送 (全员广播)
 * 字段与服务端 GameAllInStatePushData 严格一致: {chairID, isAllIn, pouredSoFar}
 * @param chairID      Number 座位号
 * @param isAllIn      Boolean 是否全下
 * @param pouredSoFar  Number 全下时本次压入的筹码 (或开局重置时为 0)
 */
proto.gameAllInStatePush = function (chairID, isAllIn, pouredSoFar) {
	return {
		type: this.GAME_ALL_IN_STATE_PUSH,
		data: {
			chairID: chairID,
			isAllIn: !!isAllIn,
			pouredSoFar: pouredSoFar,
		},
	};
};

/*
 * 摊牌全员亮牌推送 (全员广播)
 * 字段与服务端 GameShowdownPushData 严格一致: {handCards, pots, winnersPerPot}
 * @param handCards      Array<Array<Number>> [chair]->[c1,c2,c3] 存活玩家明牌, 弃牌/Loser 为 null
 * @param pots           Array<PotInfo>         主池+边池分层明细
 * @param winnersPerPot  Array<Array<Number>>   每奖池赢家座位号 (平局可能多个)
 */
proto.gameShowdownPush = function (handCards, pots, winnersPerPot) {
	return {
		type: this.GAME_SHOWDOWN_PUSH,
		data: {
			handCards: handCards,
			pots: pots || [],
			winnersPerPot: winnersPerPot || [],
		},
	};
};
