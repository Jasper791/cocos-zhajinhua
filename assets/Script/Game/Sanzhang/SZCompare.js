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
		/**
		 * 比牌界面应该给玩家"看清双方牌型+胜负"的时间.
		 * 之前 showBoom 使用 delay1.5+delay1.5 = 总共 3s, 再加上服务端立刻推 GAME_RESULT_PUSH 会弹 SZResult/SZReview
		 *
		 * 两人看牌比牌:
		 *   - 牌面累计 10 秒完整展示
		 *   - 闪电 + 爆炸特效 1.5s 内结束 (boom/shandian 内部逻辑保持不变)
		 *   - loser 红叉在爆炸一结束 (1.5s 时间点) 就立即挂上
		 *   - 之后牌面 + loser 状态继续显示约 8.5 秒 (累计 ≥ 10s)
		 *   - 最后才自动关闭
		 * 所以这里 compareTotalSeconds 统一改为 10.
		 *
		 * 外部可访问的接口:
		 *   isCompareShowing()         -> 当前比牌是否仍在显示
		 *   compareRemainingSeconds()  -> 剩余显示秒数
		 *   waitCompareDone(cb)        -> 比牌完全结束关闭后再回调 cb (SZResult/SZReview 做弹窗互斥用)
		 */
		compareTotalSeconds: {
			default: 10,
		},
	},

	onLoad: function () {
		this.node.active = false;
		this._showing = false;
		this._doneCallbacks = [];
		this._showStartedAt = 0;
		// ====== 构建版本指纹: 打开 vConsole 立刻能确认"浏览器是否加载了新代码" ======
		//   如果清缓存后仍然打印 BUILD-OLD 或其他旧指纹 → 说明缓存没清干净.
		this.__BUILD_FP = 'SZCOMPARE-BUILD-20260824-0305-V3-ANIM-TWEEN';
		try {
			console.log('%c[SZCompare.onLoad] ' + this.__BUILD_FP + ' | node=' + (this.node ? (this.node.name || '?') : 'NULL'),
				'background:#5b2c7a;color:#fff;font-weight:bold;padding:2px 6px;border-radius:3px');
		} catch(_) {
			console.log('[SZCompare.onLoad] ' + this.__BUILD_FP + ' | node=' + (this.node ? (this.node.name || '?') : 'NULL'));
		}
		Global.MessageCallback.addListener('RoomMessagePush', this);
		Global.MessageCallback.addListener('GameMessagePush', this);
		Global.MessageCallback.addListener('ReConnectSuccess', this);
	},

	// ========== 和 SZMainDialog 同款工具: 防止 msg.data/user 对象循环引用打断流程 ==========
	// 修复点:
	//   - 2.4.x 的 cc.Node 原型链上: node._parent / node._children 互相引用,
	//     而且 SZMainDialog 对 msg.data 可能附加了 node 句柄, 导致 JSON.stringify 直接抛 TypeError.
	//   - 之前 seen.indexOf(val) >= 0 会对数组/对象做一次全量匹配, 但在 replacer 里 depth 是全局递增的
	//     且 seen.indexOf(val) 会对 cc.Class 实例的 [Circular] 分支 miss, 直接走原生 JSON 走到 parent 环死循环抛错.
	//   - 修复: 1) 先用 Map 去重, 2) 显式拦截 cc.Node / 含 _parent/_id/_objFlags 的 Cocos 对象,
	//     3) 把 replacer 里的 per-key 重置 depth 避免 depth>maxDepth 立刻触发.
	_safeStringify: function (obj, maxDepth) {
		try {
			if (obj === null) { return 'null'; }
			if (obj === undefined) { return 'undefined'; }
			if (typeof obj !== 'object' && typeof obj !== 'function') { return String(obj); }
			maxDepth = Number(maxDepth) || 5;
			var seen = new Map();
			function walk(value, depth) {
				if (depth > maxDepth) { return '[DEPTH>' + maxDepth + ']'; }
				if (value === null) { return null; }
				if (typeof value === 'function') { return '[Function]'; }
				if (typeof value === 'undefined') { return 'undefined'; }
				if (typeof value !== 'object') { return value; }
				// Cocos 节点/组件: 跳过避免 parent-children 环
				if (value instanceof cc.Node) {
					return '{cc.Node name=' + (value.name || '') + ' active=' + value.active + ' w=' + value.width + ' h=' + value.height + '}';
				}
				if (value instanceof cc.Component) {
					return '{cc.Component ' + (value.name || '') + '}';
				}
				if (seen.has(value)) { return seen.get(value); }
				var marker = '[Circular]';
				// 数组分支
				if (Array.isArray(value)) {
					var arrTag = '[Circular-Array]';
					seen.set(value, arrTag);
					var out = [];
					for (var i = 0; i < value.length; i++) {
						try { out.push(walk(value[i], depth + 1)); } catch (_) { out.push('[WalkErr]'); }
					}
					seen.set(value, out);
					return out;
				}
				// 对象分支: 如果包含 _parent / _id / _objFlags (典型 Cocos 类), 输出摘要而不是深钻
				try {
					var isCocosObj = (typeof value._objFlags !== 'undefined' && typeof value._id !== 'undefined');
					if (isCocosObj && (typeof value._parent !== 'undefined' || Array.isArray(value._children))) {
						var summary = '{Obj';
						try { if (value.__type__) summary += ' t=' + String(value.__type__); } catch(_) {}
						try { if (value._name) summary += ' name=' + String(value._name); } catch(_) {}
						try { summary += ' _id=' + String(value._id).slice(0, 8); } catch(_) {}
						summary += '}';
						seen.set(value, summary);
						return summary;
					}
				} catch (_) {}
				var objTag = '[Circular-Obj]';
				seen.set(value, objTag);
				var keys = Object.keys(value);
				var outObj = {};
				for (var j = 0; j < keys.length; j++) {
					var k = keys[j];
					try { outObj[k] = walk(value[k], depth + 1); } catch (_) { outObj[k] = '[WalkErr]'; }
				}
				seen.set(value, outObj);
				return outObj;
			}
			var cleaned = walk(obj, 0);
			return JSON.stringify(cleaned);
		} catch (e) {
			return '[SAFE-STRINGIFY-ERR:' + String((e && e.message) || e) + ']';
		}
	},

	/** 给外部(如 SZMainDialog 的 SZResult/SZReview 弹窗)做互斥: 比牌未结束时先别急着盖结果遮罩 */
	isCompareShowing: function () {
		if (!this._showing) { return false; }
		var elapsed = (Date.now() - this._showStartedAt) / 1000;
		return elapsed < this.compareTotalSeconds;
	},
	/** 返回剩余秒数 (0 表示已经可以弹结果) */
	compareRemainingSeconds: function () {
		if (!this._showing) { return 0; }
		var left = this.compareTotalSeconds - (Date.now() - this._showStartedAt) / 1000;
		return left > 0 ? left : 0;
	},
	/** 比牌彻底关闭(active=false) 后调用 cb; 如果当前没在比牌则立即调用. */
	waitCompareDone: function (cb) {
		if (!cb) { return; }
		if (!this.isCompareShowing()) { cb(); return; }
		this._doneCallbacks.push(cb);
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

	setCards: function (cards, node) {
		for (let i = 0; i < cards.length; ++i) {
			let url = 'Game/Cards/'+cards[i];
			if (cards[i] == 0) { url = this.getCard0Url(); }
			let sprite = node.getChildByName('card'+(i+1)).getComponent(cc.Sprite);
			Global.CCHelper.updateSpriteFrame(url, sprite);
		}
	},

	/**
	 * 极简降级渲染: 当 compare() 主流程因任何异常(循环引用/节点缺失/子节点挂错)中断时,
	 * 只做最低限度的事情保证"比牌结果能被玩家看到":
	 *   1. 激活并全屏根节点 + zIndex>=9000
	 *   2. 渲染双方牌面(左 from, 右 to)
	 *   3. 在输方位置立即挂上红叉
	 *   4. scheduleOnce 5s 后关闭 (不再依赖任何动画/子节点回调)
	 */
	_minimalCompareRender: function (fromChairID, toChairID, loseChairID) {
		try {
			var W = (cc.winSize && cc.winSize.width) ? cc.winSize.width : 1920;
			var H = (cc.winSize && cc.winSize.height) ? cc.winSize.height : 1080;
			if (this.node) {
				try { this.node.active = true; } catch(_) {}
				try {
					this.node.setAnchorPoint(0.5, 0.5);
					if (this.node.width < 300 || this.node.height < 300) { this.node.setContentSize(W, H); }
					this.node.setPosition(0, 0);
					this.node.setScale(1, 1);
				} catch(_) {}
				try { this.node.zIndex = Math.max(this.node.zIndex || 0, 9500); } catch(_) {}
				// 如果挂在 Operate(尺寸小或会隐藏) 下 → 强行上移
				try {
					var p = this.node.parent;
					if (p && p.name === 'Operate' && p.parent) {
						p.removeChild(this.node, false);
						p.parent.addChild(this.node);
						this.node.setPosition(0, 0);
					}
				} catch(_) {}
			}
			// 牌面
			try {
				var leftCards = SZModel.getHandCardsByChairID(fromChairID);
				var rightCards = SZModel.getHandCardsByChairID(toChairID);
				var lcn = cc.find('cardsleft', this.node);
				var rcn = cc.find('cardsright', this.node);
				if (lcn && Array.isArray(leftCards)) { this.setCards(leftCards, lcn); }
				if (rcn && Array.isArray(rightCards)) { this.setCards(rightCards, rcn); }
			} catch(_) {}
			// 昵称/头像
			try {
				var leftUser = SZModel.getUserByChairID(fromChairID);
				var rightUser = SZModel.getUserByChairID(toChairID);
				var nl = cc.find('nameleft', this.node);
				if (nl) { var l = nl.getComponent(cc.Label); if (l) l.string = (leftUser && leftUser.userInfo ? leftUser.userInfo.nickname : '') || ''; }
				var nr = cc.find('nameright', this.node);
				if (nr) { var r = nr.getComponent(cc.Label); if (r) r.string = (rightUser && rightUser.userInfo ? rightUser.userInfo.nickname : '') || ''; }
				var hl = cc.find('headleft', this.node);
				if (hl) { var hs = hl.getComponent(cc.Sprite); if (hs) Global.CCHelper.updateSpriteFrame((leftUser && leftUser.userInfo && leftUser.userInfo.avatar) || 'Game/Common/morentouxiang', hs); }
				var hr = cc.find('headright', this.node);
				if (hr) { var hrs = hr.getComponent(cc.Sprite); if (hrs) Global.CCHelper.updateSpriteFrame((rightUser && rightUser.userInfo && rightUser.userInfo.avatar) || 'Game/Common/morentouxiang', hrs); }
			} catch(_) {}
			// 立即显示输方红叉
			try {
				var ll = cc.find('loseleft', this.node); if (ll) ll.active = (fromChairID == loseChairID);
				var lr = cc.find('loseright', this.node); if (lr) lr.active = (toChairID   == loseChairID);
			} catch(_) {}
			// 关闭任何残留的闪电/爆炸
			try {
				var sd = cc.find('shandian', this.node); if (sd) sd.active = false;
				var fd = cc.find('failed', this.node);
				if (fd) {
					var bm = fd.getChildByName('VSSprite') || fd.getChildByName('bom');
					if (bm) bm.active = false;
					fd.active = false;
				}
			} catch(_) {}
			this._showing = true;
			this._showStartedAt = Date.now();
			var self = this;
			// 5 秒后一定关闭, 不依赖 scheduleOnce 主流程是否被中断
			try {
				this.unscheduleAllCallbacks();
				this.scheduleOnce(function () { self._finishCompare(); }, 5);
			} catch(_) {
				setTimeout(function () { try { self._finishCompare(); } catch(_) {} }, 5000);
			}
			console.warn('[SZCompare._minimalCompareRender] FALLBACK DISPLAY 已渲染 from=' + fromChairID + ' vs to=' + toChairID + ' lose=' + loseChairID + ' (5s后自动关闭)');
		} catch (outerFatal) {
			console.error('[SZCompare._minimalCompareRender] 降级渲染也失败:', outerFatal);
			// 最后一道保险: 3 秒后回调所有挂起的完成回调, 避免 SZResult/SZReview 永远等不到
			try {
				var list = this._doneCallbacks || [];
				this._doneCallbacks = [];
				for (var i = 0; i < list.length; i++) { try { list[i] && list[i](); } catch(_) {} }
			} catch(_) {}
		}
	},

	compare: function (fromChairID, toChairID, loseChairID) {
		// ========== 防重入 guard (修复"两个玩家头像/比牌坐标叠加"): ==========
		//   GAME_COMPARE_PUSH 一条消息会触发两次 compare():
		//     1) SZCompare.messageCallbackHandler 自己监听 GameMessagePush → this.compare()
		//     2) SZMainDialog 的兜底分支 → cmp.compare()
		//   第二次调用会在第一次动画播放到一半时 stopAllActions + 重启动画:
		//     - 根节点 action 被停了, 但 shandian/failed/VSSprite 等子节点上的 tween/animation 残留
		//     - 新旧两套动画叠加 → 头像/坐标位置错乱, "比牌失败"出现两份
		//   规则: 正在显示中(_showing=true)的重复触发直接忽略;
		//   超时保险: _showing 卡死超过 2*compareTotalSeconds+5 秒 → 允许强制重置重新显示.
		try {
			if (this._showing) {
				var guardElapsed = (Date.now() - (this._showStartedAt || 0)) / 1000;
				var guardMax = Math.max(3, Number(this.compareTotalSeconds) || 5) * 2 + 5;
				if (guardElapsed < guardMax) {
					console.warn('[SZCompare.compare] 重复触发被忽略 (showing ' + guardElapsed.toFixed(1) + 's < max ' + guardMax + 's) from=' + fromChairID + ' to=' + toChairID + ' lose=' + loseChairID);
					return;
				}
				console.warn('[SZCompare.compare] _showing 疑似卡死(' + guardElapsed.toFixed(1) + 's > max ' + guardMax + 's) → 强制重置重新显示');
			}
		} catch (guardErr) { console.warn('[SZCompare.compare] guard err:', guardErr); }
		// ========== 最终极硬保护: 整个 compare 函数用 try/catch 完整包住,
		//            任何子步骤 (诊断日志/_safeStringify/子节点查找/setCards/动画) 抛错,
		//            都降级到 _minimalCompareRender(), 保证"比牌结果 UI 一定出现".
		// ========== (这是修复"点击比牌看不到 Compare 节点效果"的核心补丁)
		try {
			// ========== 比牌显示修复 #1: 函数入口立即激活根节点, 避免 showShandian/showBoom 之前节点处于 active=false ==========
			try { this.node.active = true; } catch(e) { console.error('[SZCompare.compare] set active true err:', e); }
			// ========== 修复: 当根节点尺寸异常或挂错父节点时, 强制全屏纠正 ==========
			try {
				var W = (cc.winSize && cc.winSize.width) ? cc.winSize.width : 1920;
				var H = (cc.winSize && cc.winSize.height) ? cc.winSize.height : 1080;
				var tryFixParent = false;
				if (this.node.parent && this.node.parent.name && this.node.parent.name === 'Operate') { tryFixParent = true; }
				if (this.node.width < 300 || this.node.height < 300) {
					console.warn('[SZCompare.compare] 尺寸异常 ' + this.node.width + 'x' + this.node.height + ', 强制全屏 ' + W + 'x' + H);
					this.node.setAnchorPoint(0.5, 0.5);
					this.node.setContentSize(W, H);
					this.node.setScale(1, 1);
					tryFixParent = true;
				}
				if (tryFixParent) {
					var canvasNd = (cc.director && cc.director.getScene && cc.director.getScene()) ? cc.director.getScene() : null;
					var targetParent = null;
					try {
						var p = this.node.parent;
						if (p && p.parent) { targetParent = p.parent; }
						if (!targetParent && canvasNd) { targetParent = canvasNd.getChildByName('Canvas') || canvasNd; }
					} catch(_) {}
					if (targetParent) {
						var curP = this.node.parent;
						if (curP && curP !== targetParent) {
							console.warn('[SZCompare.compare] reparent from=' + (curP ? curP.name : '?') + ' → ' + (targetParent.name || 'Canvas'));
							curP.removeChild(this.node, false);
							targetParent.addChild(this.node);
						}
					}
					this.node.setAnchorPoint(0.5, 0.5);
					this.node.setPosition(0, 0);
				}
				try { this.node.zIndex = Math.max(this.node.zIndex || 0, 9100); } catch(_) {}
			} catch(fixErr) { console.warn('[SZCompare.compare] 尺寸/父级兜底修复 err:', fixErr); }
			// ========== 诊断日志 (比牌链路): 输入参数+节点状态+父级激活链 ==========
			//   重要: 单独 try/catch → 即使这里 _safeStringify 因任何环境问题再抛(例如不同 realm 的 cc.Node instanceof 失效),
			//         也只影响诊断, 不阻断后续真实渲染.
			try {
				var nodeInfo = {};
				try {
					nodeInfo = {
						valid: !!this.node,
						active_self: this.node ? this.node.active : null,
						parent_valid: this.node && this.node.parent,
						parent_active: this.node && this.node.parent ? this.node.parent.active : null,
						parent_name: this.node && this.node.parent ? (this.node.parent.name || '') : '',
						zIndex: this.node ? this.node.zIndex : null,
						w: this.node ? this.node.width : null,
						h: this.node ? this.node.height : null,
						x: this.node ? this.node.x : null,
						y: this.node ? this.node.y : null,
						name: this.node ? (this.node.name || '') : '',
					};
				} catch(_) {}
				var leftCardsSnap = null, rightCardsSnap = null;
				try { leftCardsSnap = SZModel.getHandCardsByChairID(fromChairID) || null; } catch(_) {}
				try { rightCardsSnap = SZModel.getHandCardsByChairID(toChairID) || null; } catch(_) {}
				var luOK = false, ruOK = false;
				try { luOK = !!SZModel.getUserByChairID(fromChairID); } catch(_) {}
				try { ruOK = !!SZModel.getUserByChairID(toChairID); } catch(_) {}
				console.log('[SZCompare.compare] ENTER from='+fromChairID+' to='+toChairID+' lose='+loseChairID
					+ ' | node=' + this._safeStringify(nodeInfo, 2)
					+ ' | leftUser=' + (luOK ? 'OK' : 'NULL')
					+ ' rightUser=' + (ruOK ? 'OK' : 'NULL')
					+ ' leftCards=' + this._safeStringify(leftCardsSnap, 2)
					+ ' rightCards=' + this._safeStringify(rightCardsSnap, 2));
			} catch (logErr) {
				// 诊断日志抛错 → 只输出纯文本, 不再做任何序列化
				console.warn('[SZCompare.compare] 诊断日志抛错(不影响显示) logErr=', logErr && logErr.message ? logErr.message : logErr);
				try { console.log('[SZCompare.compare] (safe basic) from=' + fromChairID + ' to=' + toChairID + ' lose=' + loseChairID); } catch(_) {}
			}
			// 防御: 关键子节点存在性预检查 (不命中就打 warn, 不阻断后续)
			try {
				var checkList = ['cardsleft','cardsright','nameleft','nameright','headleft','headright','loseleft','loseright','failed','shandian'];
				var missing = [];
				for (var ci=0; ci<checkList.length; ++ci) {
					try { if (!cc.find(checkList[ci], this.node)) { missing.push(checkList[ci]); } } catch(_) {}
				}
				if (missing.length > 0) { console.warn('[SZCompare.compare] 缺少 ' + missing.length + ' 个子节点(可能降级显示): ' + missing.join(',')); }
			} catch(_) {}
			// ====== 清理上一次未播完的动画 / schedule ======
			try {
				this.node.stopAllActions();
				this.unscheduleAllCallbacks();
				// ========== 新增: 递归停止所有子孙节点的 action ==========
				//   之前只 stopAllActions 根节点, shandian/failed/VSSprite 子节点上 tween 残留,
				//   与新一轮动画叠加 → 坐标/头像位置错乱 (问题1根因之一)
				var _stopDeepActions = function (nd, depth) {
					if (!nd || depth > 6) { return; }
					try { nd.stopAllActions(); } catch(_) {}
					var kids = nd.children || [];
					for (var qi = 0; qi < kids.length; ++qi) { _stopDeepActions(kids[qi], depth + 1); }
				};
				_stopDeepActions(this.node, 0);
				var shandianNode = cc.find('shandian', this.node);
				var failedNode   = cc.find('failed',   this.node);
				if (shandianNode) {
					var sAnim = shandianNode.getComponent(cc.Animation);
					// 修复: stop('shandian') 依赖 clip 名, 名字不匹配时停不掉 → 改为 stop() 全停
					if (sAnim) { try { sAnim.stop(); } catch(_) {} }
					shandianNode.active = false;
				}
				if (failedNode) {
					var bomNode = failedNode.getChildByName('VSSprite') || failedNode.getChildByName('bom');
					if (bomNode) {
						var bAnim = bomNode.getComponent(cc.Animation);
						// 修复: 同上, stop('boom') → stop() 全停
						if (bAnim) { try { bAnim.stop(); } catch(_) {} }
						bomNode.active = false;
					}
					failedNode.active = false;
				}
			} catch(e) { console.warn('[SZCompare.compare] cleanup phase err:', e); }

			let leftCards = null, leftUser = null, rightCards = null, rightUser = null;
			try { leftCards = SZModel.getHandCardsByChairID(fromChairID); } catch(_) {}
			try { leftUser  = SZModel.getUserByChairID(fromChairID); } catch(_) {}
			try { rightCards = SZModel.getHandCardsByChairID(toChairID); } catch(_) {}
			try { rightUser  = SZModel.getUserByChairID(toChairID); } catch(_) {}
			let leftCardsNode = null, rightCardsNode = null;
			try { leftCardsNode  = cc.find('cardsleft',  this.node); } catch(_) {}
			try { rightCardsNode = cc.find('cardsright', this.node); } catch(_) {}
			if (leftCardsNode && Array.isArray(leftCards)) {
				try { this.setCards(leftCards, leftCardsNode); }
				catch(e) { console.error('[SZCompare.compare] setCards(left) err:', e); }
			} else {
				console.warn('[SZCompare.compare] leftCards missing: node='+!!leftCardsNode+' cards='+Array.isArray(leftCards));
			}
			if (rightCardsNode && Array.isArray(rightCards)) {
				try { this.setCards(rightCards, rightCardsNode); }
				catch(e) { console.error('[SZCompare.compare] setCards(right) err:', e); }
			} else {
				console.warn('[SZCompare.compare] rightCards missing: node='+!!rightCardsNode+' cards='+Array.isArray(rightCards));
			}

			// 昵称/头像
			try {
				var nameLeftNode = cc.find('nameleft', this.node);
				var nameRightNode = cc.find('nameright', this.node);
				if (nameLeftNode) {
					var lblLeft = nameLeftNode.getComponent(cc.Label);
					if (lblLeft) { lblLeft.string = (leftUser && leftUser.userInfo ? leftUser.userInfo.nickname : '') || ''; }
				}
				if (nameRightNode) {
					var lblRight = nameRightNode.getComponent(cc.Label);
					if (lblRight) { lblRight.string = (rightUser && rightUser.userInfo ? rightUser.userInfo.nickname : '') || ''; }
				}
				let leftAvatar = (leftUser && leftUser.userInfo ? leftUser.userInfo.avatar : '') || '';
				let rightAvatar = (rightUser && rightUser.userInfo ? rightUser.userInfo.avatar : '') || '';
				if (!leftAvatar || leftAvatar.length == 0) { leftAvatar = "Game/Common/morentouxiang"; }
				if (!rightAvatar || rightAvatar.length == 0) { rightAvatar = "Game/Common/morentouxiang"; }
				var headLeftNode = cc.find('headleft', this.node);
				var headRightNode = cc.find('headright', this.node);
				if (headLeftNode) {
					var hlSprite = headLeftNode.getComponent(cc.Sprite);
					if (hlSprite) { Global.CCHelper.updateSpriteFrame(leftAvatar, hlSprite); }
				}
				if (headRightNode) {
					var hrSprite = headRightNode.getComponent(cc.Sprite);
					if (hrSprite) { Global.CCHelper.updateSpriteFrame(rightAvatar, hrSprite); }
				}
			} catch(e) { console.warn('[SZCompare.compare] name/avatar err (降级跳过):', e); }

			// 先把上次输赢红叉 关闭
			try {
				var loseLeftNode = cc.find('loseleft', this.node);
				var loseRightNode = cc.find('loseright', this.node);
				if (loseLeftNode) { loseLeftNode.active = false; }
				if (loseRightNode) { loseRightNode.active = false; }
			} catch(_) {}

			var pos = null;
			try {
				if (leftCardsNode) { pos = leftCardsNode.getPosition(); }
				if (loseChairID == toChairID && rightCardsNode) { pos = rightCardsNode.getPosition(); }
			} catch(e) { console.warn('[SZCompare.compare] read pos err:', e); }
			try {
				let failedNode2 = cc.find('failed', this.node);
				if (failedNode2 && pos) { failedNode2.setPosition(pos); }
			} catch(_) {}

			// ====== 标记开始时间 ======
			this._showing = true;
			this._showStartedAt = Date.now();
			var total = Math.max(3, Number(this.compareTotalSeconds) || 5);
			console.log('[SZCompare.compare] START display total=' + total + 's, loseChair=' + loseChairID
				+ ' leftCardsCount=' + (Array.isArray(leftCards)?leftCards.length:0)
				+ ' rightCardsCount=' + (Array.isArray(rightCards)?rightCards.length:0));

			// ========== ✨ 新增: 动画前'节点基线快照'日志 + 牌面入场动画 + VS 图标飞入 + 红叉淡入 ==========
			//   这样就不是"只有层显示"了, 而是:
			//     0.0 ~ 0.25s  左右双方牌面 scale(0) → scale(1) 飞入(左从-左, 右从+右)
			//     0.15 ~ 0.30s VS/BI 图标从屏幕上方飞入居中闪烁
			//     0.40 ~ 0.90s 闪电 + 闪光抖动 + 音效
			//     0.50 ~ 2.00s 爆炸冲击波 + 帧动画 + 音效
			//     2.00s 红叉淡入放大到输方牌面
			//   全程在 try/catch 内, 失败降级不阻断主流程
			try {
				// ---- 打印所有关键子节点基线 ----
				var snapNames = ['shandian','failed','loseleft','loseright','cardsleft','cardsright','nameleft','nameright','headleft','headright'];
				var snap = [];
				for (var si = 0; si < snapNames.length; si++) {
					try {
						var snd = cc.find(snapNames[si], this.node);
						if (snd) {
							snap.push(snapNames[si]+'{active='+snd.active+' w='+snd.width+' h='+snd.height+' x='+snd.x+' y='+snd.y+' p='+(snd.parent?snd.parent.name:'NULL')+'}');
						} else {
							snap.push(snapNames[si]+'{NULL}');
						}
					} catch(_) { snap.push(snapNames[si]+'{ERR}'); }
				}
				console.log('[SZCompare.compare] 📸 动画前节点基线快照: ' + snap.join(' | '));

				// ---- 查找 VS/BI 图标 (可能挂在 Compare 根下任意名字, 兜底查找) ----
				var vsNode = null;
				try {
					var allCandidates = [];
					if (this.node && this.node.children) {
						for (var nci = 0; nci < this.node.children.length; ++nci) {
							var cn = this.node.children[nci];
							var n = (cn && cn.name) ? String(cn.name).toLowerCase() : '';
							if (n.indexOf('vs') >= 0 || n.indexOf('sz_vs') >= 0 || n.indexOf('bipai') >= 0) { allCandidates.push(cn); }
							if (n.indexOf('bi') >= 0 || n.indexOf('sz_bi') >= 0 || n.indexOf('compare') >= 0) { allCandidates.push(cn); }
						}
					}
					vsNode = cc.find('sz_vs', this.node) || cc.find('VS', this.node) || cc.find('vs', this.node);
					if (!vsNode) vsNode = cc.find('sz_bi', this.node) || cc.find('BI', this.node);
					if (!vsNode && allCandidates.length > 0) vsNode = allCandidates[0];
				} catch(_) { vsNode = null; }
				console.log('[SZCompare.compare] VS/BI 图标节点: ' + (vsNode ? vsNode.name+'('+vsNode.x+','+vsNode.y+') active='+vsNode.active : 'NOT_FOUND'));
				if (vsNode) {
					try {
						vsNode.active = true; vsNode.opacity = 0; vsNode.scale = 0.2;
						if (typeof cc.tween === 'function') {
							cc.tween(vsNode)
								.to(0.28, { opacity: 255, scale: 1.2, y: vsNode.y + 40 }, { easing: 'backOut' })
								.to(0.08, { scale: 0.95 })
								.to(0.1,  { scale: 1.05 })
								.to(0.1,  { scale: 1.0 })
								.start();
						} else if (vsNode.runAction) {
							var origY = vsNode.y;
							vsNode.runAction(cc.sequence(
								cc.spawn(cc.fadeIn(0.28), cc.scaleTo(0.28, 1.2), cc.moveBy(0.28, 0, 40)).easing(cc.easeBackOut()),
								cc.scaleTo(0.08, 0.95),
								cc.scaleTo(0.1, 1.05),
								cc.scaleTo(0.1, 1.0)
							));
						}
						console.log('[SZCompare.compare] 🆚 VS图标飞入动画已启动 (fadeIn + scale 0.2→1.2→1 + y+40)');
					} catch(vsErr) { console.warn('[SZCompare.compare] VS图标动画抛错:', vsErr); }
				}

				// ---- 牌面入场动画 (cardsleft/cardsright + name/head 同组) ----
				var tryRunTweenOrAct = function (target, tweenSteps, actSeq) {
					if (!target) return false;
					try {
						if (typeof cc.tween === 'function') {
							var tw = cc.tween(target);
							for (var ti = 0; ti < tweenSteps.length; ti++) { tw = tw.to.apply(tw, tweenSteps[ti]); }
							tw.start();
							return true;
						} else if (target.runAction) {
							target.runAction(actSeq);
							return true;
						}
					} catch(_) {}
					return false;
				};
				var leftCardsNodeL = null, rightCardsNodeR = null;
				try { leftCardsNodeL  = leftCardsNode; }  catch(_) {}
				try { rightCardsNodeR = rightCardsNode; } catch(_) {}
				var leftGroupNodes = [leftCardsNodeL,
					cc.find('nameleft', this.node),
					cc.find('headleft', this.node)];
				var rightGroupNodes = [rightCardsNodeR,
					cc.find('nameright', this.node),
					cc.find('headright', this.node)];
				for (var gi = 0; gi < leftGroupNodes.length; gi++) {
					var ln = leftGroupNodes[gi];
					if (!ln) continue;
					var origXL = ln.x;
					try { ln.opacity = 0; ln.x = origXL - 220; ln.scale = 0.4; } catch(_) {}
					tryRunTweenOrAct(ln,
						[[0.22, { opacity: 255, x: origXL + 18, scale: 1.08 }, { easing: 'backOut' }],
						 [0.05, { x: origXL - 6, scale: 0.98 }],
						 [0.05, { x: origXL + 2, scale: 1.01 }],
						 [0.03, { x: origXL, scale: 1.0 }]],
						cc.sequence(
							cc.spawn(cc.fadeIn(0.22), cc.moveTo(0.22, origXL + 18, ln.y), cc.scaleTo(0.22, 1.08)).easing(cc.easeBackOut()),
							cc.spawn(cc.moveTo(0.05, origXL - 6, ln.y), cc.scaleTo(0.05, 0.98)),
							cc.spawn(cc.moveTo(0.05, origXL + 2, ln.y), cc.scaleTo(0.05, 1.01)),
							cc.spawn(cc.moveTo(0.03, origXL, ln.y), cc.scaleTo(0.03, 1.0))
						)
					);
				}
				for (var gj = 0; gj < rightGroupNodes.length; gj++) {
					var rn = rightGroupNodes[gj];
					if (!rn) continue;
					var origXR = rn.x;
					try { rn.opacity = 0; rn.x = origXR + 220; rn.scale = 0.4; } catch(_) {}
					tryRunTweenOrAct(rn,
						[[0.22, { opacity: 255, x: origXR - 18, scale: 1.08 }, { easing: 'backOut' }],
						 [0.05, { x: origXR + 6, scale: 0.98 }],
						 [0.05, { x: origXR - 2, scale: 1.01 }],
						 [0.03, { x: origXR, scale: 1.0 }]],
						cc.sequence(
							cc.spawn(cc.fadeIn(0.22), cc.moveTo(0.22, origXR - 18, rn.y), cc.scaleTo(0.22, 1.08)).easing(cc.easeBackOut()),
							cc.spawn(cc.moveTo(0.05, origXR + 6, rn.y), cc.scaleTo(0.05, 0.98)),
							cc.spawn(cc.moveTo(0.05, origXR - 2, rn.y), cc.scaleTo(0.05, 1.01)),
							cc.spawn(cc.moveTo(0.03, origXR, rn.y), cc.scaleTo(0.03, 1.0))
						)
					);
				}
				console.log('[SZCompare.compare] 🃏 双方牌面+昵称+头像 飞入动画已启动 (左从-220, 右从+220, 0.22s+回弹)');

				// ---- 把"爆炸前牌面抖动"挂到 showBoom 的 ~0.6s 时刻 (通过 scheduleOnce) ----
				var winChairID = (fromChairID === loseChairID) ? toChairID : fromChairID;
				var loseCardsNd = (loseChairID === fromChairID) ? leftCardsNodeL : rightCardsNodeR;
				var winCardsNd  = (winChairID  === fromChairID) ? leftCardsNodeL : rightCardsNodeR;
				this.scheduleOnce(function () {
					// 输方牌面: 1.2 倍放大 + 红色闪烁 + 抖动 (准备爆炸)
					if (loseCardsNd && loseCardsNd.active) {
						try {
							loseCardsNd.stopAllActions && loseCardsNd.stopAllActions();
							if (typeof cc.tween === 'function') {
								cc.tween(loseCardsNd)
									.to(0.1, { scale: 1.18, x: loseCardsNd.x - 5 }, { easing: 'backOut' })
									.to(0.08, { x: loseCardsNd.x + 5 })
									.to(0.08, { x: loseCardsNd.x - 4 })
									.to(0.08, { x: loseCardsNd.x + 3 })
									.to(0.06, { x: loseCardsNd.x, scale: 1.05 })
									.start();
							} else if (loseCardsNd.runAction) {
								var lx = loseCardsNd.x;
								loseCardsNd.runAction(cc.sequence(
									cc.spawn(cc.scaleTo(0.1, 1.18), cc.moveBy(0.1, -5, 0)).easing(cc.easeBackOut()),
									cc.moveBy(0.08, 10, 0), cc.moveBy(0.08, -9, 0), cc.moveBy(0.08, 7, 0),
									cc.spawn(cc.moveTo(0.06, lx, loseCardsNd.y), cc.scaleTo(0.06, 1.05))
								));
							}
						} catch(_) {}
					}
					// 赢方牌面: 轻微回弹放大 (象征获胜前一帧的"亮牌蓄力")
					if (winCardsNd && winCardsNd.active && typeof winCardsNd.runAction === 'function') {
						try {
							winCardsNd.stopAllActions && winCardsNd.stopAllActions();
							if (typeof cc.tween === 'function') {
								cc.tween(winCardsNd)
									.to(0.14, { scale: 1.08 }, { easing: 'sineOut' })
									.to(0.1, { scale: 1.0 })
									.start();
							} else {
								winCardsNd.runAction(cc.sequence(
									cc.scaleTo(0.14, 1.08).easing(cc.easeSineOut()),
									cc.scaleTo(0.1, 1.0)
								));
							}
						} catch(_) {}
					}
					console.log('[SZCompare.compare] 💫 爆炸前牌面蓄力抖动已启动 (lose=shake+放大1.18 / win=回弹1.08)');
				}, 0.38);
				console.log('[SZCompare.compare] ✨ 入场/VS 图标/蓄力动画 全部已调度');
			} catch (animSetErr) {
				console.warn('[SZCompare.compare] 入场动画调度抛错(不阻断后续闪电/爆炸):', animSetErr);
			}

			// ====== 闪电 + 爆炸 按原顺序播放, 但爆炸结束立即显示 loser 标记 ======
			try { this.showShandian(); } catch(e) { console.warn('[SZCompare.compare] showShandian err (降级跳过闪电):', e); }
			try {
				var selfAnim = this;
				this.showBoom(() => {
					try {
						var llNode = cc.find('loseleft', selfAnim.node);
						var lrNode = cc.find('loseright', selfAnim.node);
						var leftLose  = (fromChairID == loseChairID);
						var rightLose = (toChairID   == loseChairID);
						if (llNode) {
							// 红叉淡入放大 tween
							try {
								llNode.stopAllActions && llNode.stopAllActions();
								llNode.active = true; llNode.opacity = 0; llNode.scale = 0.3;
								if (typeof cc.tween === 'function') {
									cc.tween(llNode)
										.to(0.3, { opacity: 255, scale: 1.25 }, { easing: 'backOut' })
										.to(0.1, { scale: 0.95 })
										.to(0.1, { scale: 1.05 })
										.to(0.1, { scale: 1.0 })
										.start();
								} else if (llNode.runAction) {
									llNode.runAction(cc.sequence(
										cc.spawn(cc.fadeIn(0.3), cc.scaleTo(0.3, 1.25)).easing(cc.easeBackOut()),
										cc.scaleTo(0.1, 0.95), cc.scaleTo(0.1, 1.05), cc.scaleTo(0.1, 1.0)
									));
								}
								if (!leftLose) { setTimeout(function(){ try { llNode.active = false; } catch(_) {} }, 50); }
							} catch(_) { llNode.active = !!leftLose; }
						}
						if (lrNode) {
							try {
								lrNode.stopAllActions && lrNode.stopAllActions();
								lrNode.active = true; lrNode.opacity = 0; lrNode.scale = 0.3;
								if (typeof cc.tween === 'function') {
									cc.tween(lrNode)
										.to(0.3, { opacity: 255, scale: 1.25 }, { easing: 'backOut' })
										.to(0.1, { scale: 0.95 })
										.to(0.1, { scale: 1.05 })
										.to(0.1, { scale: 1.0 })
										.start();
								} else if (lrNode.runAction) {
									lrNode.runAction(cc.sequence(
										cc.spawn(cc.fadeIn(0.3), cc.scaleTo(0.3, 1.25)).easing(cc.easeBackOut()),
										cc.scaleTo(0.1, 0.95), cc.scaleTo(0.1, 1.05), cc.scaleTo(0.1, 1.0)
									));
								}
								if (!rightLose) { setTimeout(function(){ try { lrNode.active = false; } catch(_) {} }, 50); }
							} catch(_) { lrNode.active = !!rightLose; }
						}
						console.log('[SZCompare.compare] 💥 boom end → loser 红叉淡入放大动画已启动 leftLose=' + leftLose + ' rightLose=' + rightLose);
						// 赢方牌面额外"胜利金光"回弹一下
						var wCards = (fromChairID === loseChairID) ? rightCardsNodeR : leftCardsNodeL;
						if (wCards) {
							try {
								if (typeof cc.tween === 'function') {
									wCards.stopAllActions && wCards.stopAllActions();
									cc.tween(wCards)
										.to(0.14, { scale: 1.12 }, { easing: 'backOut' })
										.to(0.18, { scale: 1.0 })
										.start();
								} else if (wCards.runAction) {
									wCards.runAction(cc.sequence(cc.scaleTo(0.14, 1.12).easing(cc.easeBackOut()), cc.scaleTo(0.18, 1.0)));
								}
							} catch(_) {}
						}
					} catch(e) { console.warn('[SZCompare.compare] boom callback err:', e); }
				});
			} catch(e) {
				// 爆炸抛错 → 立即显示红叉, 保证不输信息
				console.warn('[SZCompare.compare] showBoom err (立即降级显示红叉):', e);
				try {
					var llN2 = cc.find('loseleft', this.node);
					var lrN2 = cc.find('loseright', this.node);
					if (llN2) { llN2.active = (fromChairID == loseChairID); }
					if (lrN2) { lrN2.active = (toChairID   == loseChairID); }
				} catch(_) {}
			}

			var self = this;
			this.scheduleOnce(function () { self._finishCompare(); }, total);
			console.log('[SZCompare.compare] 主流程执行完成 OK (含入场/闪电/爆炸/红叉/胜利 全链路动画)');
		} catch (topLevelErr) {
			// ========== 核心兜底: 任何主流程异常 → 立即调用最小渲染函数 ==========
			console.error('[SZCompare.compare] 主流程抛错 → 启动 FALLBACK _minimalCompareRender. err=', topLevelErr);
			try { this._minimalCompareRender(fromChairID, toChairID, loseChairID); }
			catch (fbErr) {
				console.error('[SZCompare.compare] _minimalCompareRender 也失败:', fbErr);
				// 最后保险: 5s 后 flush 所有 callbacks
				var self2 = this;
				setTimeout(function () {
					try {
						var list = self2._doneCallbacks || [];
						self2._doneCallbacks = [];
						for (var j = 0; j < list.length; j++) { try { list[j] && list[j](); } catch(_) {} }
						self2._showing = false;
						if (self2.node) { self2.node.active = false; }
					} catch(_) {}
				}, 5000);
			}
		}
	},

	/** 关闭比牌界面 + flush 所有 waitCompareDone 的回调 */
	_finishCompare: function () {
		try {
			this.node.stopAllActions();
			this.unscheduleAllCallbacks();
			this.node.active = false;
			var shandianNode = cc.find('shandian', this.node);
			var failedNode   = cc.find('failed',   this.node);
			if (shandianNode) {
				var sAnim = shandianNode.getComponent(cc.Animation);
				if (sAnim) { try { sAnim.stop('shandian'); } catch(_) {} }
				shandianNode.active = false;
			}
			if (failedNode) {
				// 场景中节点名为 VSSprite (原代码用 bom, 现已改为查找场景已有节点)
				var bomNode = failedNode.getChildByName('VSSprite') || failedNode.getChildByName('bom');
				if (bomNode) {
					var bAnim = bomNode.getComponent(cc.Animation);
					if (bAnim) { try { bAnim.stop('boom'); } catch(_) {} }
					bomNode.active = false;
				}
				failedNode.active = false;
			}
			var llNode2 = cc.find('loseleft', this.node); if (llNode2) { llNode2.active = false; }
			var lrNode2 = cc.find('loseright', this.node); if (lrNode2) { lrNode2.active = false; }
		} catch(_) {}
		this._showing = false;
		// flush all callbacks
		var list = this._doneCallbacks || [];
		this._doneCallbacks = [];
		for (var i = 0; i < list.length; ++i) {
			try { list[i] && list[i](); } catch(_) {}
		}
	},

	messageCallbackHandler: function(router, msg) {
		// ========== 修复: 顶层统一 try/catch, 避免 msg.data 循环引用或子节点缺失抛错阻断回调链 ==========
		try {
			if (!SZModel.getGameInited()) { return; }
			if(router === 'GameMessagePush') {
				if(msg.type === SZProto.GAME_COMPARE_PUSH) {
					console.log('[SZCompare.messageCallbackHandler] 收到 GAME_COMPARE_PUSH(405), data=' + this._safeStringify(msg.data, 4));
					try {
						var f = Number(msg.data.fromChairID);
						var t = Number(msg.data.toChairID);
						var l = Number(msg.data.loseChairID);
						this.compare(f, t, l);
					} catch (e) {
						console.error('[SZCompare.messageCallbackHandler] compare() threw:', e, 'msg=', msg);
					}
				}
			}
		} catch (outerE) {
			console.error('[SZCompare.messageCallbackHandler] outer try/catch caught:', outerE);
		}
	},

	/**
	 * 播放爆炸特效 (8 帧 boom_eff_01~08.png + bipai_bomb 音效 + 爆炸冲击波 tween + 1.5s 结束 cb).
	 * 完整闭环追踪: 节点 → 组件 → 资源 → clip → play → 停止 → cb. 失败均打印明确 REASON.
	 */
	showBoom: function (cb) {
		var STEP = '[SZCompare.showBoom]';
		console.log(STEP + ' ===== 爆炸动画开始 ===== cb=' + (typeof cb));
		var self = this;
		try { if (this.node) { this.node.active = true; } } catch(_) {}
		var failedNode = null;
		try { failedNode = cc.find('failed', this.node); } catch(_) { failedNode = null; }
		if (!failedNode) {
			console.error(STEP + ' ❌ REASON=FAILED_NODE(failed): cc.find("failed") 返回 null → 1.5s 后仅执行 cb');
			try { this.scheduleOnce(function(){ cb && cb(); }, 1.5); } catch(_) {}
			return;
		}
		var bomNode = null;
		try { bomNode = failedNode.getChildByName('VSSprite') || failedNode.getChildByName('bom'); } catch(_) { bomNode = null; }
		if (!bomNode) {
			// 兜底: 遍历 failed 下所有子节点, 取尺寸最大的当作爆炸节点
			console.warn(STEP + ' ⚠️ VSSprite/bom 都没找到, 遍历 failed 所有子节点兜底找爆炸节点');
			var kids = failedNode.children || [];
			var cand = null;
			for (var kk = 0; kk < kids.length; kk++) {
				if (!kids[kk]) continue;
				var sz = (kids[kk].width || 0) * (kids[kk].height || 0);
				if (!cand || sz > cand._sz) { cand = kids[kk]; cand._sz = sz; }
			}
			if (cand) { bomNode = cand; console.log(STEP + ' 兜底选中爆炸节点: ' + bomNode.name + ' ' + bomNode.width + 'x' + bomNode.height); }
		}
		if (!bomNode) {
			console.error(STEP + ' ❌ REASON=FAILED_NODE(bom): failed 下无 VSSprite/bom/兜底候选 → 1.5s 后仅执行 cb');
			try { this.scheduleOnce(function(){ cb && cb(); }, 1.5); } catch(_) {}
			return;
		}
		console.log(STEP + ' 📋 节点基线: failed.name=' + failedNode.name + ' w=' + failedNode.width + ' h=' + failedNode.height
			+ ' pos=(' + failedNode.x + ',' + failedNode.y + ') active=' + failedNode.active
			+ ' | bom.name=' + bomNode.name + ' w=' + bomNode.width + ' h=' + bomNode.height
			+ ' pos=(' + bomNode.x + ',' + bomNode.y + ') parent=' + (bomNode.parent?bomNode.parent.name:'NULL')
			+ ' parentActive=' + (bomNode.parent?bomNode.parent.active:'NULL'));
		failedNode.active = true;
		bomNode.active = true;
		try { bomNode.opacity = 255; bomNode.scale = 0.5; } catch(_) {}
		// 组件获取 + 兜底添加
		var spr = null;
		try { spr = bomNode.getComponent(cc.Sprite); } catch(_) { spr = null; }
		if (!spr) {
			try { spr = bomNode.addComponent(cc.Sprite); } catch(_) { spr = null; }
			console.log(STEP + ' bom Sprite 组件缺失 → 动态 add ' + (spr?'OK':'FAIL'));
		}
		var anim = null;
		try { anim = bomNode.getComponent(cc.Animation); } catch(_) { anim = null; }
		if (!anim) {
			console.log(STEP + ' bom Animation 组件缺失 → 动态 addComponent');
			try { anim = bomNode.addComponent(cc.Animation); }
			catch (acErr) { console.error(STEP + ' ❌ REASON=FAILED_ANIM: addComponent 抛错:', acErr); anim = null; }
		}
		var hasBoomClip = false;
		if (anim) {
			try { hasBoomClip = anim.getClips().some(function(c){ return c && c.name === 'boom'; }); } catch(_) {}
			console.log(STEP + ' Animation clips=' + (anim.getClips?anim.getClips().length:'?') + ' 已有 boom clip=' + hasBoomClip);
		}
		// 爆炸冲击波 tween (独立于帧动画, 视觉更有力)
		try {
			if (bomNode && typeof cc.tween === 'function') {
				bomNode.stopAllActions && bomNode.stopAllActions();
				cc.tween(bomNode)
					.to(0.08, { scale: 1.6 }, { easing: 'backOut' })
					.to(0.12, { scale: 1.1 })
					.to(0.25, { scale: 1.35 })
					.delay(0.55)
					.to(0.5, { opacity: 0 })
					.start();
				console.log(STEP + ' 💥 冲击波 cc.tween 已启动 scale 0.5→1.6→1.1→1.35→fadeOut');
			} else if (bomNode && bomNode.runAction) {
				var seq = cc.sequence(
					cc.scaleTo(0.08, 1.6).easing(cc.easeBackOut()),
					cc.scaleTo(0.12, 1.1),
					cc.scaleTo(0.25, 1.35),
					cc.delayTime(0.55),
					cc.fadeOut(0.5)
				);
				bomNode.runAction(seq);
				console.log(STEP + ' 💥 冲击波 runAction 已启动 (兼容无 cc.tween 环境)');
			}
		} catch (twErr) { console.warn(STEP + ' tween/runAction 失败(不影响帧动画):', twErr); }
		// 统一"播放完成" → 1.5s 后 cb + 清理
		var playBoomDone = function () {
			console.log(STEP + ' ▶️  爆炸帧命令已发出, 1.5s 后执行 cb + 清理');
			self.scheduleOnce(function () {
				try {
					if (anim) { try { anim.stop('boom'); } catch(_) {} }
					if (bomNode) { bomNode.active = false; bomNode.opacity = 255; bomNode.scale = 1; }
					if (cb) { cb(); console.log(STEP + ' ✅ 爆炸 1.5s 结束 → 调用 cb(显示输方红叉)'); }
				} catch(e) { console.warn(STEP + ' 1.5s 结束清理 err:', e); }
			}, 1.5);
		};
		if (anim && !hasBoomClip) {
			var urls = [];
			for (var bi = 1; bi <= 8; ++bi) { urls.push('Game/Sanzhang/SZCompare/boom_eff_0' + bi); }
			console.log(STEP + ' 📥 动态加载爆炸帧资源:', urls);
			try {
				cc.loader.loadResArray(urls, cc.SpriteFrame, function (err, frames) {
					if (err) {
						console.error(STEP + ' ❌ REASON=FAILED_LOAD: boom_eff 资源加载失败 err=', err);
						playBoomDone();
						return;
					}
					var fc = Array.isArray(frames) ? frames.length : 0;
					console.log(STEP + ' ✅ boom_eff 帧加载成功 count=' + fc);
					if (fc === 0) { console.warn(STEP + ' ⚠️ frames 为空, 跳过帧动画(但冲击波 tween 仍执行)'); playBoomDone(); return; }
					var clip = null;
					try {
						clip = cc.AnimationClip.createWithSpriteFrames(frames, 10);
						clip.name = 'boom';
						clip.speed = 0.5;
						anim.addClip(clip);
						console.log(STEP + ' 🎞️  boom clip 创建 OK  name=' + clip.name + ' duration=' + clip.duration + 's speed=' + clip.speed);
					} catch (cErr) {
						console.error(STEP + ' ❌ REASON=FAILED_CLIP: createWithSpriteFrames 抛错:', cErr);
						playBoomDone();
						return;
					}
					try { anim.play('boom'); } catch (pErr) { console.error(STEP + ' ❌ REASON=FAILED_PLAY: play("boom")抛错:', pErr); }
					playBoomDone();
				});
			} catch (loadErr) {
				console.error(STEP + ' ❌ REASON=FAILED_LOAD(try): 进入 loadResArray 前抛错:', loadErr);
				playBoomDone();
			}
		} else if (anim && hasBoomClip) {
			console.log(STEP + ' boom clip 已存在 → 直接 play');
			try { anim.play('boom'); } catch(pErr) { console.error(STEP + ' ❌ REASON=FAILED_PLAY(已有clip):', pErr); }
			playBoomDone();
		} else {
			console.error(STEP + ' ❌ REASON=FAILED_ANIM(null): Animation 组件始终未获取到 → 仅按时执行 cb + 冲击波 tween');
			playBoomDone();
		}
		try { Global.AudioManager.playSound('Game/Sanzhang/Audio/bipai_bomb'); }
		catch (aErr) { console.warn(STEP + ' 音效 bipai_bomb 播放失败:', aErr); }
		console.log(STEP + ' ===== 爆炸动画命令全部发出 =====');
	},

	/**
	 * 播放闪电特效 (6 帧 shandian_01~06.png + bipai_power 音效 + 0.5s 闪完隐藏).
	 * 完整闭环追踪: 节点 → 组件 → 资源 → clip → play → 停止. 失败均打印明确 REASON.
	 */
	showShandian: function () {
		var STEP = '[SZCompare.showShandian]';
		console.log(STEP + ' ===== 闪电动画开始 =====');
		var self = this;
		var sandianNode = null;
		try { sandianNode = cc.find('shandian', this.node); } catch(_) { sandianNode = null; }
		if (!sandianNode) {
			console.error(STEP + ' ❌ REASON=FAILED_NODE: cc.find("shandian") 返回 null → 跳过闪电特效');
			return;
		}
		var parentAct = sandianNode.parent ? sandianNode.parent.active : null;
		console.log(STEP + ' 📋 节点基线: name=' + sandianNode.name
			+ ' w=' + sandianNode.width + ' h=' + sandianNode.height
			+ ' pos=(' + sandianNode.x + ',' + sandianNode.y + ')'
			+ ' selfActive=' + sandianNode.active + ' parent=' + (sandianNode.parent?sandianNode.parent.name:'NULL')
			+ ' parentActive=' + parentAct);
		try { sandianNode.active = true; sandianNode.opacity = 255; sandianNode.scale = 1; } catch(_) {}
		// 兜底 Sprite 组件 (Animation 帧依赖 Sprite 渲染)
		var spr = null;
		try { spr = sandianNode.getComponent(cc.Sprite); } catch(_) { spr = null; }
		if (!spr) {
			try { spr = sandianNode.addComponent(cc.Sprite); } catch(_) { spr = null; }
			console.log(STEP + ' shandian Sprite 组件缺失 → 动态 add ' + (spr?'OK':'FAIL'));
		}
		var anim = null;
		try { anim = sandianNode.getComponent(cc.Animation); } catch(_) { anim = null; }
		if (!anim) {
			console.log(STEP + ' shandian Animation 组件缺失 → 动态 addComponent');
			try { anim = sandianNode.addComponent(cc.Animation); }
			catch (acErr) { console.error(STEP + ' ❌ REASON=FAILED_ANIM: addComponent 抛错:', acErr); anim = null; }
			if (!anim) { console.error(STEP + ' ❌ REASON=FAILED_ANIM: addComponent 返回 null'); return; }
		}
		var hasClip = false;
		try { hasClip = anim.getClips().some(function(c){ return c && c.name === 'shandian'; }); } catch(_) {}
		var clipsN = (anim.getClips ? anim.getClips().length : '?');
		console.log(STEP + ' Animation clips=' + clipsN + ' 已有 shandian clip=' + hasClip);
		if (!hasClip) {
			var urls = [];
			for (var i = 1; i <= 6; ++i) { urls.push('Game/Sanzhang/SZCompare/shandian_0' + i); }
			console.log(STEP + ' 📥 动态加载 shandian 帧资源:', urls);
			try {
				cc.loader.loadResArray(urls, cc.SpriteFrame, function (err, frames) {
					if (err) {
						console.error(STEP + ' ❌ REASON=FAILED_LOAD: shandian 资源加载失败 err=', err, ' urls=' + urls.join(','));
						return;
					}
					var fc = Array.isArray(frames) ? frames.length : 0;
					console.log(STEP + ' ✅ shandian 帧加载成功 count=' + fc);
					if (fc === 0) {
						console.error(STEP + ' ❌ REASON=FAILED_LOAD: frames 为空数组 (0 帧)');
						return;
					}
					var clip = null;
					try {
						clip = cc.AnimationClip.createWithSpriteFrames(frames, 12);
						clip.name = 'shandian';
						clip.wrapMode = cc.WrapMode.Loop;
						clip.speed = 1.4;
						anim.addClip(clip);
						console.log(STEP + ' 🎞️  clip 创建 OK  name=' + clip.name + ' duration=' + clip.duration + 's wrap=' + clip.wrapMode + ' speed=' + clip.speed);
					} catch (ccErr) {
						console.error(STEP + ' ❌ REASON=FAILED_CLIP: createWithSpriteFrames/addClip 抛错:', ccErr);
						return;
					}
					try { anim.play('shandian'); } catch (pErr) { console.error(STEP + ' ❌ REASON=FAILED_PLAY: play 抛错:', pErr); return; }
					console.log(STEP + ' ▶️  已调用 play("shandian") currentClip=' + (anim.currentClip ? anim.currentClip.name : 'NULL'));
					// 闪电独立"闪光抖动" tween 叠加, 视觉更像雷击
					try {
						if (sandianNode && typeof cc.tween === 'function') {
							cc.tween(sandianNode)
								.to(0.04, { scale: 1.25 }, { easing: 'sineOut' })
								.to(0.06, { scale: 0.9 })
								.to(0.1,  { scale: 1.15 })
								.to(0.1,  { scale: 1.0 })
								.start();
							console.log(STEP + ' ⚡ 闪光抖动 tween 已启动 scale 1→1.25→0.9→1.15→1');
						} else if (sandianNode && sandianNode.runAction) {
							var sa = cc.sequence(
								cc.scaleTo(0.04, 1.25),
								cc.scaleTo(0.06, 0.9),
								cc.scaleTo(0.1, 1.15),
								cc.scaleTo(0.1, 1.0)
							);
							sandianNode.runAction(sa);
							console.log(STEP + ' ⚡ 闪光抖动 runAction 已启动');
						}
					} catch(_) {}
					// 0.5s 后停止动画并隐藏 (闪电一闪而过)
					try {
						self.scheduleOnce(function () {
							try {
								if (anim) { try { anim.stop('shandian'); } catch(_) {} }
								if (sandianNode) { sandianNode.opacity = 0; sandianNode.active = false; }
								console.log(STEP + ' ⏹  闪电播放结束, 已隐藏');
							} catch(_) {}
						}, 0.5);
					} catch(_) {}
					try { Global.AudioManager.playSound('Game/Sanzhang/Audio/bipai_power'); }
					catch (aErr) { console.warn(STEP + ' 音效 bipai_power 播放失败:', aErr); }
				});
			} catch (loadErr) {
				console.error(STEP + ' ❌ REASON=FAILED_LOAD(try): 进入 loadResArray 前抛错:', loadErr);
			}
		} else {
			console.log(STEP + ' shandian clip 已存在 → 直接 play');
			try {
				sandianNode.opacity = 255; sandianNode.active = true;
				anim.play('shandian');
				try { Global.AudioManager.playSound('Game/Sanzhang/Audio/bipai_power'); } catch(_) {}
				self.scheduleOnce(function () {
					try { anim.stop('shandian'); } catch(_) {}
					try { sandianNode.opacity = 0; sandianNode.active = false; } catch(_) {}
				}, 0.5);
			} catch (pErr) {
				console.error(STEP + ' ❌ REASON=FAILED_PLAY(已有clip): play 抛错:', pErr);
			}
		}
		console.log(STEP + ' ===== 闪电动画命令已发出 =====');
	},

	onDestroy: function () {
		Global.MessageCallback.removeListener('RoomMessagePush', this);
		Global.MessageCallback.removeListener('GameMessagePush', this);
		Global.MessageCallback.removeListener('ReConnectSuccess', this);
	},
});
