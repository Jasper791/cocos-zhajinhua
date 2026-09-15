let roomAPI           = require('../../API/RoomAPI');
var RoomProto         = require('../../API/RoomProto');
var RoomMessageRouter = 'game.gameHandler.roomMessageNotify';
var SZModel           = require('./SZModel');
var enumeration       = require('../../Constant/enumeration');

cc.Class({
	extends: cc.Component,
	properties: {
	},

	onLoad: function () {
		this.itemNode = cc.find('Item', this.node);
		this.content = cc.find('ScrollView/view/content', this.node);
		this.createrNode = cc.find('Creater', this.node);
		let data = this.dialogParameters;
		this.init(data.result, data.winMost, data.loseMost, data.creater);
		// ========== 修复 SZResult 按钮显示规则: ==========
		//   原代码: !isUnionCreate() || curBureau != maxBureau → ButtonContinue 隐藏
		//   含义: 只有"联盟创建房 + 达到最大局数 + 本人在座位上"才显示"继续"(再打一局/回联盟)
		//   但普通创建房主房间 (非联盟) 6/6 结束后, SZResult 上只剩 "返回大厅"(back) 与 "分享"(share), 行为正确.
		//   防御: 当本人 chair 不在有效范围(观战/离房)时, 无论什么规则都隐藏 ButtonContinue, 避免显示了点击却无效.
		let hideContinue = true;
		try {
			hideContinue = (!SZModel.isUnionCreate())
				|| (SZModel.getCurBureau() != SZModel.getMaxBureau())
				|| (SZModel.getMyChairID() == null)
				|| (SZModel.getMyChairID() >= SZModel.getChairCount());
		} catch(e) { hideContinue = true; }
		let btnCont = cc.find('ButtonContinue', this.node);
		if (btnCont) { btnCont.active = !hideContinue; }
		if (data.hongBaoList && data.hongBaoList[SZModel.getMyChairID()] >= 0) {
			Global.DialogManager.createDialog("Game/GameHongBaoDialog", {
				score: data.hongBaoList[SZModel.getMyChairID()],
				hongBaoList: data.hongBaoList,
			});
		}
	},

	init: function (data, winMost, loseMost, creater) {
		// ========== 防御: data 不是数组(例如服务端误传结构/空/undefined)时不再走 for...of 导致 TypeError ==========
		//   这样即使数据格式异常, 至少 SZResult 预制体也能加载出来, 玩家能看到 Creater / Title / 返回按钮.
		var list = [];
		if (Array.isArray(data)) {
			list = data;
		} else if (data && typeof data === 'object') {
			// 兼容: 如果传的是对象 {0:item, 1:item, length:N} (伪数组/JSON反序列化偏差) 也能取到内容
			try {
				if (typeof data.length === 'number' && data.length >= 0) {
					for (var _i = 0; _i < data.length; ++_i) {
						if (data[_i]) { list.push(data[_i]); }
					}
				}
			} catch(_) { list = []; }
		}
		if (!this.content) {
			console.error('[SZResult.init] content node (ScrollView/view/content) not found on prefab, skip render');
		}
		if (!this.itemNode) {
			console.error('[SZResult.init] Item node (item template) not found on prefab, skip render');
		}
		console.log('[SZResult.init] render players=', list.length, 'winMost=', winMost, 'loseMost=', loseMost, 'creater=', creater, 'list',list);
		for (let item of list) {
			if (!item) { continue; }
			let node = null;
			try { node = this.itemNode ? cc.instantiate(this.itemNode) : null; } catch(_) { node = null; }
			if (!node || !this.content) { break; }
			let name = cc.find('name', node);
			let id = cc.find('id', node);
			let head = cc.find('head', node);
			// ========== 防御性: cc.find 和 getComponent 都可能返回 null ==========
			if (name) { let lbl = name.getComponent(cc.Label); if (lbl) lbl.string = item.nickname || ''; }
			if (id)   { let lbl2 = id.getComponent(cc.Label); if (lbl2) lbl2.string = 'ID:'+(item.uid != null ? item.uid : ''); }
			var score = 0;
			if (typeof item.score === 'number') { score = item.score; }
			else if (typeof item.Score === 'number') { score = item.Score; }
			if (score > 0) {
				let label = cc.find('win', node);
				if (label) { let lbl3 = label.getComponent(cc.Label); if (lbl3) lbl3.string = '+'+parseInt(score); }
				let loseNode = cc.find('lose', node);
				if (loseNode) loseNode.active = false;
			}
			else {
				let label = cc.find('lose', node);
				if (label) { let lbl4 = label.getComponent(cc.Label); if (lbl4) lbl4.string = parseInt(score); }
				let winNode = cc.find('win', node);
				if (winNode) winNode.active = false;
			}
			if (head) {
				let sprite = head.getComponent(cc.Sprite);
				if (sprite && item.avatar) { Global.CCHelper.updateSpriteFrame(item.avatar, sprite); }
			}

			// 标注"赢最多 / 输最多": winMost == loseMost (例如所有人都 0 分/单人/平局) 则两者都不标
			if (winMost === loseMost) {
				let wm = cc.find('winmost', node); if (wm) wm.active = false;
				let lm = cc.find('losemost', node); if (lm) lm.active = false;
			}
			else {
				let wm = cc.find('winmost', node);
				if (wm) wm.active = (winMost != null && (String(item.uid) === String(winMost)));
				let lm = cc.find('losemost', node);
				if (lm) lm.active = (loseMost != null && (String(item.uid) === String(loseMost)));
			}
			node.parent = this.content;
			node.active = true;
		}

		// ========== Creater 房主信息: creater 可能是对象 / 纯 uid 字符串 / 三种容错 ==========
		if (this.createrNode) {
			let nickname = null, uid = null, avatar = null;
			if (creater) {
				if (typeof creater === 'object') {
					nickname = creater.nickname || creater.Nickname || null;
					uid = creater.uid || creater.Uid || null;
					avatar = creater.avatar || creater.Avatar || null;
				} else if (typeof creater === 'string' || typeof creater === 'number') {
					uid = String(creater);
				}
			}
			if (uid != null) {
				let nameEl = cc.find('name', this.createrNode);
				let idEl   = cc.find('id',   this.createrNode);
				let headEl = cc.find('head', this.createrNode);
				if (nameEl) { let lbl = nameEl.getComponent(cc.Label); if (lbl) lbl.string = nickname || '房主'; }
				if (idEl)   { let lbl2 = idEl.getComponent(cc.Label);   if (lbl2) lbl2.string = 'ID:'+uid; }
				if (headEl && avatar) {
					let sprite = headEl.getComponent(cc.Sprite);
					if (sprite) { Global.CCHelper.updateSpriteFrame(avatar, sprite); }
				}
				this.createrNode.active = true;
			} else {
				this.createrNode.active = false;
			}
		}
	},

	onButtonClick: function (event, param) {
        Global.AudioManager.playCommonSoundClickButton();
		if (param == 'back') {
			// ========== 修复"结算面板点返回大厅, 却没退出房间 / 没回到 Hall / 卡在游戏场景不动" ==========
			// 原代码结构:
			//   if (UNION) {
			//       if (roomDismissReason != UNION_OWNER_DISMISS) {
			//           → 只发 userLeaveRoomNotify + SZModel.onDestroy
			//           → *** 完全漏调用 this.dialogParameters.enterHall() ***
			//       } else {  // 盟主解散
			//           this.dialogParameters.enterHall();   // 这条分支正确
			//       }
			//   } else {
			//       this.dialogParameters.enterHall();       // 普通房正确
			//   }
			// 触发条件（也是最常见的总结算场景）:
			//   UNION 创建房 + 6/6 局自然打完 → ROOM_DISMISS_PUSH reason=BUREAU_FINISHED(=1)
			//   → roomDismissReason != UNION_OWNER_DISMISS(=3) → 命中漏调用分支
			//   → 服务端收到 leaveNotify 删了玩家, 但客户端:
			//       * 没 destroyDialog(SZMainDialog)  → 还停在游戏主界面
			//       * 没 createDialog(Hall/UnionMain) → 不进入任何大厅界面
			//       * 没清 Global.UserModel.roomID    → 后续 checkJoinRoom 逻辑也乱
			//   → 玩家"困在"空游戏场景, 牌桌空的, 所有按钮没反应.
			//
			// 修复: 所有情况统一走 SZMainDialog.bind 过来的 enterHall()
			//   SZMainDialog.enterHall() 已包含完整闭环:
			//     A) gameInited=true 或 仍保留 roomID/isInRoom → 发 userLeaveRoomNotify 对齐服务端(幂等)
			//     B) try 清理 SZModel / roomUserModel 本地残留 + 主动清 Global.UserModel.roomID
			//     C) destroyDialog(SZMainDialog) 关游戏主界面
			//     D) UNION 房 → createDialog(UnionMainDialog), 普通房 → createDialog(HallDialog)
			//   即使服务端已因解散/结束清理过房间, 也有双重幂等保护, 不会出错.
			//
			// ========== 诊断日志: 玩家点返回大厅的完整链路追踪 ==========
			var curRoom = null;
			try { curRoom = (Global && Global.UserModel) ? (Global.UserModel.roomID || null) : null; } catch(_) { curRoom = null; }
			var curBureau = null, maxBureau = null, isUnion = null;
			try {
				curBureau = SZModel.getCurBureau();
				maxBureau = SZModel.getMaxBureau();
				isUnion = SZModel.isUnionCreate && SZModel.isUnionCreate();
			} catch(_) {}
			console.log('[SZResult.back] CLICK 返回大厅'
				+ ' | roomID=' + JSON.stringify(curRoom)
				+ ' | bureau=' + curBureau + '/' + maxBureau
				+ ' | isUnion=' + isUnion
				+ ' | UserModel.isInRoom=' + ((Global && Global.UserModel && typeof Global.UserModel.isInRoom==='function') ? Global.UserModel.isInRoom() : 'N/A'));
			Global.DialogManager.destroyDialog('Game/Sanzhang/SZResult');
			console.log('[SZResult.back] → 已销毁 SZResult 预制体');

			var enterHallFn = null;
			try {
				enterHallFn = this.dialogParameters && this.dialogParameters.enterHall;
			} catch(_) { enterHallFn = null; }
			console.log('[SZResult.back] → enterHallFn = ' + (typeof enterHallFn));
			if (typeof enterHallFn === 'function') {
				try {
					console.log('[SZResult.back] → 调用 enterHallFn() (主流程, 含 leaveNotify + clean + destroyMainDialog + createHall)');
					enterHallFn();
					console.log('[SZResult.back] → enterHallFn 返回 (异步动作仍在运行中: 创建大厅/销毁主界面回调)');
				} catch (e) {
					console.error('[SZResult.back] enterHall callback threw:', e);
					// 兜底: enterHall 内部抛错也让玩家至少能看到大厅, 别卡死
					console.warn('[SZResult.back] → 进入 EXCEPTION-FALLBACK 路径: 直接 destroyDialog(SZMainDialog) + createDialog(HallDialog)');
					try { Global.DialogManager.destroyDialog('Game/Sanzhang/SZMainDialog'); } catch(_) {}
					try { SZModel.onDestroy(); } catch(_) {}
					try {
						if (Global && Global.UserModel) {
							try { Global.UserModel.roomID = ''; } catch(_) {}
						}
					} catch(_) {}
					try { Global.DialogManager.createDialog('UI/Hall/HallDialog', null, function(){ Global.DialogManager.removeLoadingCircle(); }); } catch(_) {}
				}
			} else {
				// 极端兜底: SZResult 被其他代码打开但没传 enterHall 参数
				console.warn('[SZResult.back] dialogParameters.enterHall missing (typeof=' + (typeof enterHallFn) + '); fallback to direct HallDialog');
				// 尝试先发一次 leaveNotify, 然后关主界面, 然后开大厅
				var notifySent = false;
				try {
					if (typeof roomAPI !== 'undefined' && roomAPI && roomAPI.roomMessageNotify && typeof RoomProto !== 'undefined' && RoomProto.userLeaveRoomNotify) {
						roomAPI.roomMessageNotify(RoomProto.userLeaveRoomNotify());
						notifySent = true;
					} else if (typeof Global.NetworkManager !== 'undefined' && Global.NetworkManager && Global.NetworkManager.notify) {
						Global.NetworkManager.notify(RoomMessageRouter, RoomProto.userLeaveRoomNotify());
						notifySent = true;
					}
				} catch(_) { notifySent = false; }
				console.log('[SZResult.back] → FALLBACK: manual leaveNotify sent=' + notifySent + ' → destroy SZModel.onDestroy → destroy SZMainDialog → create HallDialog');
				try { SZModel.onDestroy(); } catch(_) {}
				try { Global.DialogManager.destroyDialog('Game/Sanzhang/SZMainDialog'); } catch(_) {}
				try {
					if (Global && Global.UserModel) {
						try { Global.UserModel.roomID = ''; } catch(_) {}
					}
				} catch(_) {}
				try { Global.DialogManager.createDialog('UI/Hall/HallDialog', null, function(){ Global.DialogManager.removeLoadingCircle(); }); } catch(_) {}
				// fallback 路径已经清过, 下面的 SZModel.onDestroy 不重复调用
				try {
					var afterRoom = null;
					try { afterRoom = (Global && Global.UserModel) ? (Global.UserModel.roomID || null) : null; } catch(_) {}
					console.log('[SZResult.back] → FALLBACK DONE. UserModel.roomID=' + JSON.stringify(afterRoom));
				} catch(_) {}
				return;
			}

			// 最后: 移除 SZModel 的 MessageCallback 监听, 防止后续残留消息穿透 (enterHall 里也有 try 清理 model, 这里是额外补一次监听移除)
			try {
				console.log('[SZResult.back] → 额外补一次 SZModel.onDestroy() 监听移除 (幂等, 不重复报错)');
				SZModel.onDestroy();
			} catch(e) { console.warn('[SZResult.back] SZModel.onDestroy err:', e); }
			try {
				var afterRoom2 = null;
				try { afterRoom2 = (Global && Global.UserModel) ? (Global.UserModel.roomID || null) : null; } catch(_) {}
				console.log('[SZResult.back] → BACK-BTN 流程完毕. UserModel.roomID=' + JSON.stringify(afterRoom2));
			} catch(_) {}
		}
		else if(param == 'share') {
			let imgPath = Global.CCHelper.capScreen(this.node);
			Global.PlatformHelper.wxShareImg(imgPath, 0);
		}
		else if(param == 'continue') {
			Global.DialogManager.destroyDialog('Game/Sanzhang/SZResult'); 
			roomAPI.roomMessageNotify(RoomProto.getRoomSceneInfoNotify()); 
		}
	},
});


