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
		this.compareNodeArray = [];
		this.node.active = false;
		cc.find('Layout/AddScorex1/AddBtns', this.node).active = false;
		Global.MessageCallback.addListener('RoomMessagePush', this);
		Global.MessageCallback.addListener('GameMessagePush', this);
		Global.MessageCallback.addListener('ReConnectSuccess', this);
	},

	/**
	 * 重置所有操作按钮到「隐藏」的默认态，防止阶段切换后残留旧按钮显示。
	 * 这是 ExperienceRecall 中强调的「生命周期入口先归零再按条件显示」最佳实践。
	 */
	resetAllButtons: function () {
		try {
			// 下注按钮档位: 除 x1 以外其余档位统一隐藏 (规则中当前实现只启用 x1 + AddBtns 展开)
			for (let i of [2, 3, 4, 5, 10, 20]) {
				let n = cc.find('Layout/AddScorex'+i, this.node);
				if (n) { n.active = false; }
			}
			cc.find('Layout/AddScorex1/AddBtns', this.node).active = false;
			let addX1 = cc.find('Layout/AddScorex1', this.node);
			if (addX1) { addX1.active = false; }
			let genzhu = cc.find('Layout/Genzhu', this.node);
			if (genzhu) { genzhu.active = false; }
			let qipai = cc.find('Layout/Qipai', this.node);
			if (qipai) { qipai.active = false; }
			let cuopai = cc.find('Layout/Cuopai', this.node);
			if (cuopai) { cuopai.active = false; }
			let bipai = cc.find('Layout/Bipai', this.node);
			if (bipai) { bipai.active = false; }
		} catch (e) {
			console.error('[SZOperate.resetAllButtons] err', e);
		}
	},

	/**
	 * 判断本人当前是否仍「在本局中」(未弃牌、未比输、未中途换入空座位、非观战者)
	 * 出局或观战 → 所有操作按钮一律隐藏。
	 */
	isMySelfActive: function () {
		let myChair = SZModel.getMyChairID();
		if (myChair == null || myChair >= SZModel.getChairCount()) { return false; }
		// ========== 修复中途观战: 观战者(非 BureauPlayer)绝对不能操作任何按钮 ==========
		if (SZModel.isBureauPlayer && typeof SZModel.isBureauPlayer === 'function') {
			if (!SZModel.isBureauPlayer(myChair)) { return false; }
		}
		let userStatus = SZModel.getUserStatusByChairID(myChair);
		// ABANDON / TIMEOUT_ABANDON / LOSE → 均已出局
		if ((userStatus & SZProto.userStatus.ABANDON) > 0) { return false; }
		if ((userStatus & SZProto.userStatus.TIMEOUTABANDON) > 0) { return false; }
		if ((userStatus & SZProto.userStatus.LOSE) > 0) { return false; }
		let user = SZModel.getUserByChairID(myChair);
		if (!user) { return false; }
		// ========== 全下: 全下玩家无后续操作能力 (不能再比牌/加注/看牌等) ==========
		if (SZModel.isChairAllIn && typeof SZModel.isChairAllIn === 'function' && SZModel.isChairAllIn(myChair)) {
			return false;
		}
		return true;
	},

	// 存活玩家数量 (本局仍在: 未弃牌/未比输 的 BureauPlayer)
	getAlivePlayerCount: function () {
		let count = 0;
		let ccnt = SZModel.getChairCount() || 0;
		for (let c = 0; c < ccnt; ++c) {
			if (!SZModel.isBureauPlayer || typeof SZModel.isBureauPlayer !== 'function' || SZModel.isBureauPlayer(c)) {
				let userStatus = SZModel.getUserStatusByChairID(c);
				let user = SZModel.getUserByChairID(c);
				if (!user) { continue; }
				let isPlay = ((user.userStatus & RoomProto.userStatusEnum.PLAYING) > 0) || ((user.userStatus & RoomProto.userStatusEnum.READY) > 0);
				if (!isPlay) { continue; }
				if ((userStatus & SZProto.userStatus.ABANDON) > 0) { continue; }
				if ((userStatus & SZProto.userStatus.TIMEOUTABANDON) > 0) { continue; }
				if ((userStatus & SZProto.userStatus.LOSE) > 0) { continue; }
				++ count;
			}
		}
		return count;
	},

	gameInit: function () {
		// 0) 先一律归零：非当前操作的功能按钮必须隐藏
		this.resetAllButtons();

		// ========== 规则1: 结算阶段 (RESULT) / 结果已存在 → 无任何操作按钮 ==========
		if ((SZModel.getResult && typeof SZModel.getResult === 'function' && SZModel.getResult())
			|| SZModel.getGameStatus() === SZProto.gameStatus.RESULT) {
			this.node.active = false;
			return;
		}
		// ========== 规则2: 摊牌阶段 (SHOWDOWN) 全员无操作按钮 ==========
		if (SZModel.getShowdownState && typeof SZModel.getShowdownState === 'function' && SZModel.getShowdownState()) {
			this.node.active = false;
			return;
		}
		// ========== 规则3: 有挂起的比牌邀请 (等待被比方回复) → 所有玩家暂停普通操作按钮 ==========
		if (SZModel.getPendingCompare && typeof SZModel.getPendingCompare === 'function' && SZModel.getPendingCompare()) {
			this.node.active = false;
			return;
		}

		let addScores = SZModel.getAddScores() || [];
		let gameRule = SZModel.getGameRule() || {};
		let myChair = SZModel.getMyChairID();
		let gs = SZModel.getGameStatus();

		// ========== 规则判断 ==========
		// 只有「自己操作回合 + POUR_SCORE + 本人仍在本局中」才显示操作条; 其他阶段全部隐藏
		if (SZModel.getCurChairID() != myChair || gs != SZProto.gameStatus.POUR_SCORE || !this.isMySelfActive()) {
			this.node.active = false;
			return;
		}
		this.node.active = true;

		let men = (gameRule && gameRule.gameFrameType) ? gameRule.gameFrameType : 0;
		let curRound = SZModel.getCurRound() || 0;
		let userStatus = SZModel.getUserStatusByChairID(myChair);
		let looked = (userStatus & SZProto.userStatus.LOOK) > 0;
		looked = looked || (SZModel.getLookCardByChairID(myChair) === 1);

		// ========== 规则 L67-152 核心: 闷基准档位 & 差额补码 ==========
		var curMeng       = SZModel.getCurScore() || 0;                 // 当前档位 (闷基准)
		var myTargetMeng  = SZModel.getMyTargetLevel() || 0;           // 本人已达到的档位
		var mult          = looked ? 2 : 1;                             // 闷1 看2
		var basePour      = (addScores[0] || 1) * (gameRule.baseScore || 1);
		// 差额(档位): 要达到 CurScore, 还需补多少档 (若已经超过 or 相等 → 0)
		var levelDiffMeng = Math.max(0, curMeng - myTargetMeng);
		// 差额(实际筹码): 档位差 × 倍率
		var diffChips     = levelDiffMeng * mult;
		// 最小加注增量 (上一次 raise 的 delta)
		var lastRaiseDelta = SZModel.getLastRaiseDelta() || basePour;
		// 加注轮次上限
		var maxPour      = (gameRule.maxScore || 0) * (gameRule.baseScore || 1);
		// 加注是否已到达上限
		var raiseLimited = SZModel.isRaiseLimitReached();

		let addX1   = cc.find('Layout/AddScorex1', this.node);
		let genzhu = cc.find('Layout/Genzhu', this.node);

		// ========== 跟注按钮 ==========
		//   显示: "跟注 X" 其中 X = 本次需实际付出的筹码差额 (补码金额, 非整额)
		//   发送: score = CurScore (闷基准目标档位), 服务端会基于 (CurScore - TargetLevels[chair]) * mult 自动计算差额 paid
		if (genzhu) {
			genzhu.active = true;
			try {
				var gzLbl = cc.find('Background/Label', genzhu) || cc.find('Label', genzhu);
				if (gzLbl) {
					// 若 diffChips === 0 说明已补齐, 显示 "跟注 0" 可点 (服务端 paid=0, 空转一手, 方便轮次推进)
					gzLbl.getComponent(cc.Label).string = '跟注 ' + diffChips;
				}
			} catch(_) {}
		}

		// ========== 加注按钮 ==========
		//   条件: (1) raiseLimited (未达 raise 轮次上限? 真=显示主按钮)
		//   ---------- 同步 Client 今日修复: ----------
		//   (a) maxScoreLimitHit 判定必须用严格 > (curMeng==maxPour 时, Δ=base 仍能达到等于, 这是合法的最后一次加注;
		//       旧代码用 >= 会把这最后 1 次合法机会也拦掉 → "加注1次就没了"的 Bug)
		//   (b) 主按钮隐藏只能看 raiseLimited! maxScoreLimitHit 仅作为 Δ 档位逐个判定 (每个 Add1~4 都超了才 hideMainAdd)
		//       旧代码把 maxScoreLimitHit 加进主按钮 guard → 达到档封顶时主按钮直接消失, Δ-面板根本没机会 render, OP-CHECK 也跳了
		var maxScoreLimitHit = (maxPour > 0 && curMeng > maxPour);
		// ========== 诊断日志(问题3): 打印加注按钮的判定条件, 便于排查"玩家 A 加注后玩家 B 不能加注"的问题 ==========
		console.log('[SZOperate.gameInit OP-CHECK] myChair=' + myChair + ', curRound=' + curRound + ', looked=' + looked
			+ ' | raiseRoundCount=' + SZModel.getRaiseRoundCount() + ', maxRaiseRound=' + SZModel.getMaxRaiseRound()
			+ ', raiseLimited=' + raiseLimited + ', curMeng=' + curMeng + ', myTargetMeng=' + myTargetMeng
			+ ', maxPour=' + maxPour + ', maxScoreLimitHit(strict >)=' + maxScoreLimitHit
			+ ', lastRaiseDelta=' + lastRaiseDelta + ', diffChips=' + diffChips);
		if (raiseLimited) {
			if (addX1) { addX1.active = false; }
			console.log('[SZOperate.gameInit OP-CHECK] 加注主按钮隐藏: raiseLimited=' + raiseLimited);
		} else {
			// ========== 修复"问题2 兜底: 4 个 Δ 档位都超过 maxPour 时, 主按钮也应该隐藏, 避免用户点进去空面板 ==========
			// 虽然 raiseLimited=false, 但如果 Add1..Add4 都因 tgtMeng>maxPour 而全部 active=false,
			// 继续显示"加注"按钮让用户点进空面板就是错误体验. 这里预刷一遍后若 visibleBtns.length===0 就隐藏主按钮.
			if (addX1) { addX1.active = true; }
			var hideMainAdd = false;
			var addBtns = cc.find('Layout/AddScorex1/AddBtns', this.node);
			if (addBtns) {
				addBtns.active = false;
				var visibleBtns = [];
				for (let i = 1; i <= 4; ++i) {
					let btnLabel = cc.find('Add'+i+'/Background/Label', addBtns);
					let btnNode = cc.find('Add'+i, addBtns);
					let tgtMeng = curMeng + i * lastRaiseDelta;
					let totalDiffChips = Math.max(0, tgtMeng - myTargetMeng) * mult;
					let pureAddChips = i * lastRaiseDelta * mult;
					if (btnLabel) {
						btnLabel.getComponent(cc.Label).string = '+' + pureAddChips;
					}
					if (btnNode) {
						var overMax = (maxPour > 0 && tgtMeng > maxPour);
						btnNode.active = !overMax;
						try { btnNode._totalDiffChips = totalDiffChips; btnNode._tgtMeng = tgtMeng; } catch(_) {}
						if (!overMax) { visibleBtns.push('Add'+i+'(tgt='+tgtMeng+',add='+pureAddChips+')'); }
					}
				}
				if (visibleBtns.length === 0) {
					hideMainAdd = true;
					console.log('[SZOperate.gameInit OP-CHECK] 所有4个加注档位都超 maxPour=' + maxPour + ', 强制隐藏加注主按钮');
				}
				console.log('[SZOperate.gameInit OP-CHECK] 加注档位可见: ' + (visibleBtns.length === 0 ? 'NONE(空面板)' : visibleBtns.join(', ')) + ' (' + visibleBtns.length + '/4 个)');
			}
			if (hideMainAdd && addX1) { addX1.active = false; }
			// 兼容: 如果预制体还挂了 AddScorex2/x3/x4 独立节点, 也用 Δ 刷新 (旧版 UI)
			([2,3,4]).forEach(function(mul){
				var nd = cc.find('Layout/AddScorex'+mul, this.node);
				if (!nd) { return; }
				try {
					var l1 = cc.find('Background/Label', nd);
					if (l1) {
						var tgt = curMeng + mul * lastRaiseDelta;
						var diff = Math.max(0, tgt - myTargetMeng) * mult;
						l1.getComponent(cc.Label).string = 'x'+mul+' '+diff;
						if (maxPour > 0 && tgt > maxPour) {
							// 旧独立节点超上限也隐藏, 避免 UI 上还挂着一个死按钮可点
							nd.active = false;
						}
					}
				} catch(_) {}
			}.bind(this));
		}

		// 2) 弃牌按钮: 自己回合 + 本人仍在本局 → 永远允许
		let qipai = cc.find('Layout/Qipai', this.node);
		if (qipai) { qipai.active = true; }

		// 3) 搓牌(看牌)按钮: 必须「未看过牌」+「过了闷牌轮数」+ 房间规则允许搓牌
		let cuopai = cc.find('Layout/Cuopai', this.node);
		if (!looked && gameRule.cuopai && curRound > men) {
			if (cuopai) { cuopai.active = true; }
		}

		// 4) 比牌按钮:
	//    - 规则 L161: "存活人数>2 人: 禁止发起比牌; 只有剩余 2 位存活玩家, 才能发起比牌" (主流线上规则)
	//    - 服务端 game.go onGameCompareInvite 中 len(active) != 2 直接拒绝
	//    - 规则 L162: 闷 vs 闷由房规开关 enableMuteVsMuteCompare 控制
	//      · enableMuteVsMuteCompare=true  → 发起方无论是闷是明都可以发起
	//      · enableMuteVsMuteCompare=false → 发起方必须先看牌
	//    - 必须有 1 个其他存活玩家可选 (=2 人存活)
	let bipai = cc.find('Layout/Bipai', this.node);
	var aliveCount = this.getAlivePlayerCount();
	var allowMute = SZModel.getEnableMuteVsMuteCompare ? SZModel.getEnableMuteVsMuteCompare() : true;
	var canSelfStart = (!!looked) || allowMute;
	if (bipai) { bipai.active = false; }
	// 修复: 旧条件 aliveCount >= 3 与服务端/规则文档完全相反, 导致 2 人时按钮不显示, 3 人时点了被服务端拒.
	if (aliveCount === 2 && canSelfStart && curRound > men) {
		let canCompare = SZModel.getCanCompareChairIDs ? SZModel.getCanCompareChairIDs() : [];
		let hasTarget = false;
		for (let cid of canCompare) {
			if (cid !== myChair) { hasTarget = true; break; }
		}
		if (bipai) { bipai.active = hasTarget; }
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
			if(msg.type === SZProto.GAME_LOOK_PUSH) {
				// 看牌后立即刷新按钮：尤其本人看牌后, 「Bipai 比牌」按钮应从隐藏→显示, 「Cuopai 搓牌」从显示→隐藏
				this.gameInit();
				let szMainDlg = this.node.parent && this.node.parent.getComponent && this.node.parent.getComponent('SZMainDialog');
				if (szMainDlg && typeof szMainDlg.updateLookCardsButton === 'function') {
					try { szMainDlg.updateLookCardsButton(); } catch(e) {}
				}
			}
			else if(msg.type === SZProto.GAME_TURN_PUSH) {
				this.gameInit();
				let szMainDlg = this.node.parent && this.node.parent.getComponent && this.node.parent.getComponent('SZMainDialog');
				if (szMainDlg && typeof szMainDlg.updateLookCardsButton === 'function') {
					try { szMainDlg.updateLookCardsButton(); } catch(e) {}
				}
			}
			else if(msg.type === SZProto.GAME_STATUS_PUSH) {
				this.gameInit();
				let szMainDlg = this.node.parent && this.node.parent.getComponent && this.node.parent.getComponent('SZMainDialog');
				if (szMainDlg && typeof szMainDlg.updateLookCardsButton === 'function') {
					try { szMainDlg.updateLookCardsButton(); } catch(e) {}
				}
			}
			else if(msg.type === SZProto.GAME_ABANDON_PUSH) {
				// 自己弃牌后, 立即把所有操作按钮隐藏
				if (msg.data.chairID == SZModel.getMyChairID()) {
					this.resetAllButtons();
					this.node.active = false;
				}
				this.gameInit();
			}
			else if(msg.type === SZProto.GAME_COMPARE_PUSH) {
				let audio = 'Game/Sanzhang/Audio/woman/cmp';
				let user = SZModel.getUserByChairID(msg.data.fromChairID);
				if (user && user.userInfo.sex == 0) {
					audio = audio.replace(/woman/, "man");
				}
				Global.AudioManager.playSound(audio);
				// ===== 规则修复: 比牌结果出来后 (双方已亮牌比对) → 操作条/看牌/加注/比牌 按钮必须立刻隐藏
				// markLookedAndPush 已通过 GAME_LOOK_PUSH 把 from/to 标记为 looked=1,
				// 这里再双保险调 gameInit 确保 looked 已更新 → Cuopai/Bipai 按钮判定正确.
				try { this.gameInit(); } catch(e) { console.warn('[SZOperate] GAME_COMPARE_PUSH gameInit err:', e); }
				let szMainDlg = this.node.parent && this.node.parent.getComponent && this.node.parent.getComponent('SZMainDialog');
				if (szMainDlg && typeof szMainDlg.updateLookCardsButton === 'function') {
					try { szMainDlg.updateLookCardsButton(); } catch(e) {}
				}
			}
			else if(msg.type === SZProto.GAME_COMPARE_REPLY_PUSH) {
				// 比牌回复 (accept=true 或 reject=弃牌 或 timeout) 后:
				//   - accept=true: from/to 双方 looked=1 (由 GAME_LOOK_PUSH 已同步), 操作条根据新状态刷新
				//   - reject 或超时: pendingCompare 清空, 恢复普通操作 (gameInit 重判)
				// 同时通知 SZMainDialog 再刷新 lookCardsButton
				try { this.gameInit(); } catch(e) { console.warn('[SZOperate] GAME_COMPARE_REPLY_PUSH gameInit err:', e); }
				let szMainDlg2 = this.node.parent && this.node.parent.getComponent && this.node.parent.getComponent('SZMainDialog');
				if (szMainDlg2 && typeof szMainDlg2.updateLookCardsButton === 'function') {
					try { szMainDlg2.updateLookCardsButton(); } catch(e) {}
				}
			}
			else if(msg.type === SZProto.GAME_POUR_SCORE_PUSH) {
				let audio = "";
				if (msg.data.type == 1) {
					audio = 'Game/Sanzhang/Audio/woman/call';
				}
				else if (msg.data.type == 2) {
					audio = 'Game/Sanzhang/Audio/woman/raise';
				}
				let user = SZModel.getUserByChairID(msg.data.chairID);
				if (user && user.userInfo.sex == 0) {
					audio = audio.replace(/woman/, "man");
				}
				Global.AudioManager.playSound(audio);
				// ========== BUGFIX: 玩家A加注后, 服务端推送给所有人, B 的 SZModel 已更新 curScore/raiseRoundCount,
				// 但 SZOperate.gameInit() 之前没被调用, 导致 B 轮到操作时"加注按钮"仍按旧数据显隐 →
				// 已达加注上限时仍显示加注按钮, 或未达上限时却隐藏. 现收到 POUR_SCORE_PUSH 立即重判 ==========
				// 注意: gameInit 内会判断当前是否本人轮次, 非本人轮次会 this.node.active=false, 安全调用
				try {
					this.gameInit();
				} catch(e) {
					console.warn('[SZOperate] POUR_SCORE_PUSH refresh gameInit err:', e);
				}
			}
			else if(msg.type === SZProto.GAME_POUR_SCORE_REJECT_PUSH) {
				// 加注被拒: 显示原因, 恢复操作按钮
				let reason = (msg.data && msg.data.reason) ? msg.data.reason : "加注失败";
				Global.DialogManager.addTipDialog(reason);
				this.gameInit();
			}
			else if(msg.type === SZProto.GAME_ABANDON_PUSH) {
				let audio = 'Game/Sanzhang/Audio/woman/fold';
				let user = SZModel.getUserByChairID(msg.data.chairID);
				if (user && user.userInfo.sex == 0) {
					audio = audio.replace(/woman/, "man");
				}
				Global.AudioManager.playSound(audio);
				if (msg.data.chairID == SZModel.getMyChairID()) {
					while (this.compareNodeArray.length > 0) {
						let node = this.compareNodeArray.pop();
						node.destroy();
					}
					cc.find('bg', this.node).active = false;
				}
			}
			// ========== 异步比牌 Invite / AllInState / Showdown 推送 ==========
			else if(msg.type === SZProto.GAME_COMPARE_INVITE_PUSH) {
				this.gameInit();
				// 被比方: 弹窗 接受/弃牌 (15s 倒计时)
				let myChair = SZModel.getMyChairID();
				if (myChair != null && myChair === msg.data.toChairID && SZModel.isBureauPlayer && SZModel.isBureauPlayer(myChair)) {
					this.showCompareInviteDialog(msg.data);
				}
			}
			else if(msg.type === SZProto.GAME_ALL_IN_STATE_PUSH) {
				this.gameInit();
			}
			else if(msg.type === SZProto.GAME_SHOWDOWN_PUSH) {
				this.gameInit();
			}
		}
	},

	/**
	 * 被比方弹窗: 15s 倒计时内选择"接受比牌"或"弃牌不亮牌"
	 * 超时默认: 接受比牌 (和托管策略对齐). 任何选择后关闭 dialog 并 clearPendingCompare.
	 */
	showCompareInviteDialog: function (data) {
		try {
			var fromNick = this._chairNickname(data.fromChairID);
			var timeout = (typeof data.timeoutSec === 'number') ? data.timeoutSec : 15;
			// 服务端 GameCompareInvitePushData 不再下发 fee 字段 (发起方实际扣费由 GAME_POUR_SCORE_PUSH 同步),
			// 这里移除弹窗里 "发起方扣费: X" 行, 避免误导玩家显示为 0.
			var msgStr = '玩家【' + fromNick + '】邀请与你比牌\n'
				+ '请在 ' + timeout + ' 秒内选择:\n'
				+ '[确定] = 接受比牌 (双方亮牌, 输方出局)\n'
				+ '[取消] = 弃牌不亮牌 (直接淘汰)';
			var self = this;
			var replied = false;
			var replyTimer = null;
			var safeReply = function (accept) {
				if (replied) { return; }
				replied = true;
				if (replyTimer) {
					clearTimeout(replyTimer);
					replyTimer = null;
				}
				try { SZModel.clearPendingCompare && SZModel.clearPendingCompare(); } catch(_) {}
				Global.NetworkManager.notify(GameMessageRouter, SZProto.gameCompareReplyNotify(!!accept));
				self.gameInit();
			};
			Global.DialogManager.addPopDialog(msgStr,
				function () { safeReply(true); },   // 确定: 接受
				function () { safeReply(false); },  // 取消: 弃牌
				true // Use 2-button confirm/cancel mode
			);
			// 15s 倒计时超时: 默认 accept (和后端 TmCompareReply=15s 对齐)
			if (timeout > 0) {
				replyTimer = setTimeout(function () {
					try { Global.DialogManager.addTipDialog('比牌邀请超时, 默认接受比牌'); } catch(_) {}
					safeReply(true);
				}, Math.min(timeout, 300) * 1000);
			}
			// 把计时器挂到节点上: onDestroy 时防泄漏
			try {
				this._pendingInviteTimer = replyTimer;
			} catch(_) {}
		} catch (e) {
			console.error('[SZOperate.showCompareInviteDialog] err', e, 'data=', data);
		}
	},

	onAbandonClick: function () {
		// ========== 操作日志 (问题3): 弃牌点击 ==========
		var myChair = SZModel.getMyChairID();
		console.log('[SZOperate.CLICK ABANDON] chair=' + myChair + ', uid=' + SZModel.getMyUid()
			+ ', bureau=' + (SZModel.getCurBureau ? SZModel.getCurBureau() : '?')
			+ ', curRound=' + (SZModel.getCurRound ? SZModel.getCurRound() : '?'));
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gameAbandonNotify());
		this.node.active = false;
		cc.find('Layout/AddScorex1/AddBtns', this.node).active = false;
	},

	onCompareClick: function () {
		// ========== 部署校验标记: 如果连这一行都没打印出来, 说明当前运行的不是这份修复过的文件
		//            (很可能是缓存/未重新构建/加载了旧版脚本), 请优先排查部署而不是代码逻辑 ==========
		console.log('[SZOperate.onCompareClick] ENTER v2026-BUILD-CHECK');
		// ========== 诊断修复: 之前整个函数体没有顶层 try/catch, 一旦中途抛出未捕获异常,
		//            vConsole 默认不拦截"未被 try/catch 包裹的运行时异常", 界面和日志都毫无痕迹,
		//            表现就是"点击比牌完全无反应"却连红色报错都看不到. 现在统一兜底并打印完整堆栈. ==========
		try {
			this._onCompareClickImpl();
		} catch (e) {
			console.error('[SZOperate.onCompareClick] 顶层异常(点击比牌无反应的真实原因很可能在这里):', e && e.stack ? e.stack : e);
			try { Global.DialogManager.addTipDialog('比牌操作异常, 请稍后重试'); } catch(_) {}
		}
	},

	_onCompareClickImpl: function () {
		var myChair = SZModel.getMyChairID();
		console.log('[SZOperate.CLICK COMPARE(邀请)] chair=' + myChair + ', uid=' + SZModel.getMyUid());
		let szMainLogic = this.node.parent && this.node.parent.getComponent && this.node.parent.getComponent('SZMainDialog');
		// ========== 修复: 未判空直接调用, 若该版本 SZModel 没有此方法会直接抛异常,
		//            点击按钮后整个函数中断, 界面上任何提示都不会出现 ==========
		let rawCanCompare = (SZModel.getCanCompareChairIDs && typeof SZModel.getCanCompareChairIDs === 'function')
			? SZModel.getCanCompareChairIDs() : [];
		let canCompareArray = (rawCanCompare || []).filter(function(cid) { return cid !== SZModel.getMyChairID(); });
		console.log('[SZOperate.onCompareClick] rawCanCompare=', JSON.stringify(rawCanCompare),
			'canCompareArray(排除自己)=', JSON.stringify(canCompareArray),
			'myChair=', myChair);
		if (canCompareArray.length === 0) {
			console.warn('[SZOperate.onCompareClick] canCompareArray 为空, 弹出"当前没有可比牌的玩家"提示并直接返回(按钮显示条件与此处判定可能不一致)');
			Global.DialogManager.addTipDialog('当前没有可比牌的玩家');
			return;
		}
		// ---- 情况 A: 预制体里只挂了一个"比牌目标"模板节点(Compare), 没挂"比牌动画"根节点 ----
		// 先尝试打开目标选择 UI:
		let bgNode = cc.find('bg', this.node);
		if (bgNode) { try { bgNode.active = true; } catch(_) {} }
		let compareTpl  = cc.find('Compare', this.node);
		if (!compareTpl) {
			this._fallbackTargetSelect(canCompareArray, szMainLogic);
			return;
		}
		// ---- 情况 A(有模板): 正常在每个合法目标上方 instantiate 一个 Compare 小按钮, 点击即比牌 ----
		if (!this.compareNodeArray) { this.compareNodeArray = []; }
		let selfPos = this.node.getPosition();
		let spawnedCount = 0;
		console.log('[SZOperate.onCompareClick] 情况A: 找到 Compare 模板, this.node.active=' + this.node.active
			+ ', this.node.opacity=' + this.node.opacity + ', selfPos=' + JSON.stringify(this.node.getPosition()));
		for (var j = 0; j < canCompareArray.length; ++j) {
			let chairID = canCompareArray[j];
			try {
				let headNode = szMainLogic ? szMainLogic.getHeadNodeByChairID(chairID) : null;
				if (!headNode) {
					console.warn('[SZOperate.onCompareClick] 未找到 chairID=' + chairID + ' 的头像节点(szMainLogic=' + !!szMainLogic + '), 跳过生成比牌按钮');
					continue;
				}
				let headNodePos = headNode.getPosition();
				let node = cc.instantiate(compareTpl);
				node.parent = this.node;
				node.active = true;
				// ========== 关键修复(点击比牌无反应的真实根因): ==========
				//   headNode.getPosition() 是"相对于头像自己父节点"的本地坐标,
				//   而生成的比牌按钮挂在 this.node(Operate 节点) 下面.
				//   若头像节点和 Operate 节点不是同一个父节点(常见, 头像通常单独挂在
				//   Heads/PlayerArea 容器下), 直接用两边的本地坐标相减是没有意义的,
				//   算出来的坐标会把按钮甩到屏幕外或叠在别的东西底下——按钮其实生成了,
				//   只是完全看不到、点不到, 表现就是"点比牌毫无反应".
				//   正确做法: 头像本地坐标 -> 世界坐标 -> 再转换到 this.node 的本地坐标系.
				var localPos;
				try {
					var worldPos = headNode.convertToWorldSpaceAR(cc.v2(0, 0));
					localPos = (typeof this.node.convertToNodeSpaceAR === 'function')
						? this.node.convertToNodeSpaceAR(worldPos)
						: cc.v2(headNodePos.x-selfPos.x, headNodePos.y-selfPos.y);
				} catch (posErr) {
					console.error('[SZOperate.onCompareClick] 坐标转换失败, 回退旧算法(可能定位不准):', posErr);
					localPos = cc.v2(headNodePos.x-selfPos.x, headNodePos.y-selfPos.y);
				}
				node.setPosition(localPos);
				this.compareNodeArray.push(node);
				++spawnedCount;
				console.log('[SZOperate.onCompareClick] 已生成比牌按钮 chairID=' + chairID
					+ ', headNodePos(头像本地坐标)=' + JSON.stringify(headNodePos)
					+ ', 转换后的最终本地坐标=' + JSON.stringify(node.getPosition())
					+ ', node.active=' + node.active + ', node.opacity=' + node.opacity
					+ ', node.scale=' + node.scale + ', node.parent.active=' + (node.parent && node.parent.active));
				/* jshint loopfunc: true */
				(function (cid) {
					node.on(cc.Node.EventType.TOUCH_START, function() { selfCompare.call(this, cid); }.bind(this));
				})(chairID);
			} catch(e) {
				console.error('[SZOperate.onCompareClick] spawn compare button err chairID=', chairID, e);
			}
		}
		// ========== 修复"点击比牌页面没有反应": 上面循环因 szMainLogic 缺失/头像节点找不到
		//            等原因一个按钮都没生成时, 之前会直接静默 return, 用户点击后界面完全无变化.
		//            现在退化到情况B的选择方式, 保证用户至少能看到弹框/提示, 而不是死寂无反应. ==========
		if (spawnedCount === 0) {
			console.warn('[SZOperate.onCompareClick] Compare模板存在但未能生成任何比牌按钮(spawnedCount=0), 退化到头像选择/直接确认弹框方式');
			this._fallbackTargetSelect(canCompareArray, szMainLogic);
			return;
		}
		var self = this;
		function selfCompare(cid) { self.compare(cid); }
	},

	/**
	 * 比牌目标选择兜底方式(原"情况B"逻辑抽出为独立方法, 供 Compare 模板缺失
	 * 或模板存在但未能实际生成任何按钮时复用):
	 *   - 只有一个合法目标: 直接弹确认框
	 *   - 多个合法目标: 提示 + 给每个可选头像注册临时高亮 touch
	 */
	_fallbackTargetSelect: function (canCompareArray, szMainLogic) {
		console.log('[SZOperate._fallbackTargetSelect] targets=', JSON.stringify(canCompareArray));
		if (canCompareArray.length === 1) {
			console.log('[SZOperate._fallbackTargetSelect] 单目标, 弹出确认框: target=', canCompareArray[0]);
			Global.DialogManager.addPopDialog('确定和 '+this._chairNickname(canCompareArray[0])+' 比牌?',
				(function(target){ return function() { this.compare(target); }; })(canCompareArray[0]).bind(this),
				function() { this.cancelCompare(); }.bind(this));
			return;
		}
		// 多个目标: 把合法的 headNode 注册临时 touch 作为比牌目标选择 (并带高亮)
		Global.DialogManager.addTipDialog('请点击对方玩家头像发起比牌');
		if (!szMainLogic) {
			console.error('[SZOperate._fallbackTargetSelect] szMainLogic(SZMainDialog组件)未找到, 无法注册头像点击, 请检查 Operate 节点是否为主对话框直接子节点');
			return;
		}
		this._pendingCompare = true;
		this._tmpCompareCleanup = [];
		var self = this;
		for (var i = 0; i < canCompareArray.length; ++i) {
			(function (cid) {
				var hNode = szMainLogic.getHeadNodeByChairID(cid);
				if (!hNode) { return; }
				var origColor = hNode.color || cc.Color.WHITE;
				hNode.color = new cc.Color(255, 230, 120);
				var handler = function () {
					hNode.color = origColor;
					self._clearTempCompare();
					self.compare(cid);
				};
				hNode.on(cc.Node.EventType.TOUCH_START, handler, self, true);
				self._tmpCompareCleanup.push({node: hNode, handler: handler, orig: origColor});
			})(canCompareArray[i]);
		}
	},

	_chairNickname: function (chairID) {
		var u = SZModel.getUserByChairID(chairID);
		if (!u || !u.userInfo) { return 'chair'+chairID; }
		return u.userInfo.nickname || ('chair'+chairID);
	},

	_clearTempCompare: function () {
		if (this._tmpCompareCleanup) {
			for (var i = 0; i < this._tmpCompareCleanup.length; ++i) {
				var rec = this._tmpCompareCleanup[i];
				try { rec.node.targetOff(rec.handler); } catch(_) {}
				try { rec.node.color = rec.orig; } catch(_) {}
			}
			this._tmpCompareCleanup = null;
		}
		this._pendingCompare = false;
	},

	compare: function (chairID) {
		// ========== 操作日志 (问题3): 比牌目标选择 ==========
		var myChair = SZModel.getMyChairID();
		console.log('[SZOperate.COMPARE SEND-INVITE] fromChair=' + myChair + ', targetChair=' + chairID
			+ ', fromUid=' + SZModel.getMyUid());
		this._clearTempCompare();
		while (this.compareNodeArray && this.compareNodeArray.length > 0) {
			let node = this.compareNodeArray.pop();
			try { node.destroy(); } catch(_) {}
		}
		var bgNode = cc.find('bg', this.node);
		if (bgNode) { try { bgNode.active = false; } catch(_) {} }
		if (SZModel.isUnionCreate()) {
			let myScore = SZModel.getCurScoreByChairID(SZModel.getMyChairID());
			let lookCard = SZModel.getLookCardByChairID(SZModel.getMyChairID());
			let curScore = SZModel.getCurScore() * (lookCard? 2:1);
		}
		// ========== 异步比牌 Invite: 发邀请, 等待后端 Push CompareInvite 再由被比方 Reply ==========
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gameCompareInviteNotify(chairID));
		this.node.active = false;
		var addBtns = cc.find('Layout/AddScorex1/AddBtns', this.node);
		if (addBtns) { try { addBtns.active = false; } catch(_) {} }
	},

	cancelCompare: function () {
		this._clearTempCompare();
		while (this.compareNodeArray && this.compareNodeArray.length > 0) {
			let node = this.compareNodeArray.pop();
			try { node.destroy(); } catch(_) {}
		}
		var bgNode = cc.find('bg', this.node);
		if (bgNode) { try { bgNode.active = false; } catch(_) {} }
	},

	onCuopaiClick: function () {
		var myChair = SZModel.getMyChairID();
		console.log('[SZOperate.CLICK CUOPAI(看牌)] chair=' + myChair + ', uid=' + SZModel.getMyUid());
		Global.AudioManager.playCommonSoundClickButton();
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gameLookCardsNotify(true));
	},

	onGenzhuClick: function () {
		// ========== 规则 L67-152: 跟注传"目标档位" = CurScore(闷基准), 由服务端自动按差额 paid ==========
		//   不再 ×mult, 也不再整额扣除; 前端按差额显示给用户, 后端校验实际筹码.
		var myChair = SZModel.getMyChairID();
		var curMeng = SZModel.getCurScore() || 0;
		var score   = curMeng;     // 目标档位 = 达到当前水平 (差额补码)
		var looked  = !!SZModel.getLookCardByChairID(myChair);
		var mult    = looked ? 2 : 1;
		var prevMeng = SZModel.getMyTargetLevel() || 0;
		var paidEstimate = Math.max(0, score - prevMeng) * mult;
		// ========== 操作日志 (问题3): 跟注点击 ==========
		console.log('[SZOperate.CLICK GENZHU(CALL)] chair=' + myChair + ', uid=' + SZModel.getMyUid()
			+ ', targetMeng=' + score + ', prevMeng=' + prevMeng
			+ ', paidEstimate=' + paidEstimate + ', looked=' + looked);
		if (SZModel.isUnionCreate()) {
			let myScore = SZModel.getCurScoreByChairID(myChair);
			if (myScore - paidEstimate < 0) {
				Global.DialogManager.addTipDialog('下注不能超过自己拥有的金币');
				return;
			}
		}
		// 乐观更新: 本地先把自己档位同步到 CurScore, 避免下一轮(同局内)界面显示错误差额; 服务端 push 后会再次确认
		SZModel.setMyTargetLevel(score);
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gamePourScoreNotify(score, 1));
		this.node.active = false;
		try { cc.find('Layout/AddScorex1/AddBtns', this.node).active = false; } catch(_) {}
	},

	onAddScoreClick: function (event, param) {
		let index = parseInt(param);
		if (!(index > 0)) { index = 1; }
		let myChair = SZModel.getMyChairID();
		let curMeng = SZModel.getCurScore() || 0;
		let lastRaiseDelta = SZModel.getLastRaiseDelta();
		let gameRule = SZModel.getGameRule() || {};
		// ========== 规则 L67-152: 按 lastRaiseDelta 计算新档位, 不传×mult ==========
		//   tgtMeng(闷基准目标档位) = CurMeng + i*Δ
		//   服务端自动: paid = (tgtMeng - TargetLevels[chair]) * mult
		var tgtMeng = curMeng + index * lastRaiseDelta;
		var looked  = !!SZModel.getLookCardByChairID(myChair);
		var mult    = looked ? 2 : 1;
		var prevMeng = SZModel.getMyTargetLevel() || 0;
		var paidEstimate = Math.max(0, tgtMeng - prevMeng) * mult;
		// ========== 操作日志 (问题3): 加注点击 ==========
		console.log('[SZOperate.CLICK JIAZHU(RAISE)] chair=' + myChair + ', uid=' + SZModel.getMyUid()
			+ ', raiseIndex=Add' + index + ', curMeng=' + curMeng
			+ ', lastRaiseDelta=' + lastRaiseDelta + ', tgtMeng=' + tgtMeng
			+ ', prevMeng=' + prevMeng + ', paidEstimate=' + paidEstimate
			+ ', looked=' + looked
			+ ', raiseRoundCount(now/sent-after)=' + SZModel.getRaiseRoundCount() + '/' + (SZModel.getRaiseRoundCount()+1));
		// 双上限: (1) maxPour (2) raiseRoundCount (3) curMeng>maxPour 时才禁止 (严格>; 等于时 Δ=base 仍合法)
		//   ---------- 同步 Client 今日修复: >= → 严格> ----------
		var maxPour = (gameRule.maxScore || 0) * (gameRule.baseScore || 1);
		if (maxPour > 0 && curMeng > maxPour) {
			// curMeng 严格 > maxPour → 任何加注(targetMeng=curMeng+i*Δ) 必然使 targetMeng > maxPour → 被服务端拒
			console.log('[SZOperate.CLICK JIAZHU] BLOCKED: curMeng=' + curMeng + ' >= maxPour=' + maxPour + ' (任何加注都会超封顶)');
			Global.DialogManager.addTipDialog('加注超过最大限制');
			return;
		}
		if (maxPour > 0 && tgtMeng > maxPour) {
			console.log('[SZOperate.CLICK JIAZHU] BLOCKED: tgtMeng=' + tgtMeng + ' > maxPour=' + maxPour);
			Global.DialogManager.addTipDialog('加注超过最大限制');
			return;
		}
		if (SZModel.isRaiseLimitReached()) {
			console.log('[SZOperate.CLICK JIAZHU] BLOCKED: raiseRoundCount=' + SZModel.getRaiseRoundCount() + ' >= max=' + SZModel.getMaxRaiseRound());
			Global.DialogManager.addTipDialog('加注次数已达本轮上限');
			return;
		}
		if (SZModel.isUnionCreate()) {
			let myScore = SZModel.getCurScoreByChairID(myChair);
			if (myScore - paidEstimate < 0) {
				Global.DialogManager.addTipDialog('下注不能超过自己拥有的金币');
				return;
			}
		}
		// 乐观更新: 本地先把档位提升为新档位; 服务端 GAME_POUR_SCORE_PUSH 后会再校正 lastRaiseDelta/raiseRoundCount
		SZModel.setMyTargetLevel(tgtMeng);
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gamePourScoreNotify(tgtMeng, 2));
		this.node.active = false;
		try { cc.find('Layout/AddScorex1/AddBtns', this.node).active = false; } catch(_) {}
	},

	onShowAddBtnsClick: function () {
		var myChair = SZModel.getMyChairID();
		console.log('[SZOperate.CLICK SHOW-ADD-BTNS] chair=' + myChair + ', curMeng=' + SZModel.getCurScore() + ', lastRaiseDelta=' + SZModel.getLastRaiseDelta());
		let looked = !!SZModel.getLookCardByChairID(myChair);
		let mult   = looked ? 2 : 1;
		let addBtns = cc.find('Layout/AddScorex1/AddBtns', this.node);
		addBtns.active = !addBtns.active;
		// ========== 规则 L67-152: 按 lastRaiseDelta (而不是固定 baseScore) 刷新增量 Label ==========
		let delta = SZModel.getLastRaiseDelta();
		for (let i = 1; i <= 4; ++i) {
			let btnLabel = cc.find('Add'+i+'/Background/Label', addBtns);
			if (btnLabel) {
				let showAdd = i * delta * mult;
				btnLabel.getComponent(cc.Label).string = "+"+showAdd;
			}
		}
	},

	onDestroy: function () {
		Global.MessageCallback.removeListener('RoomMessagePush', this);
		Global.MessageCallback.removeListener('GameMessagePush', this);
		Global.MessageCallback.removeListener('ReConnectSuccess', this);
		try {
			if (this._pendingInviteTimer) {
				clearTimeout(this._pendingInviteTimer);
				this._pendingInviteTimer = null;
			}
		} catch(_) {}
	},
});
