/*
 * 三张主场景
 * author: sfmy
 */
var SZModel           = require('./SZModel');
let roomAPI           = require('../../API/RoomAPI');
var SZProto           = require('./SZProto');
var SZPourScore       = require('./SZPourScore');
var RoomProto         = require('../../API/RoomProto');
var HallApi           = require('../../API/HallAPI');
var RoomAPI           = require('../../API/RoomAPI');
var enumeration       = require('../../Constant/enumeration');
var RoomMessageRouter = 'game.gameHandler.roomMessageNotify';
var GameMessageRouter = 'game.gameHandler.gameMessageNotify';

cc.Class({
	extends: cc.Component,
	properties: {
		readyButton:       cc.Node,
		lookCardsButton:   cc.Node,
		roomIdLabel:       cc.Label,
		bureauLabel:       cc.Label,
		roundLabel:        cc.Label,
		cuopaiPrefab:      cc.Prefab,
		chatAnim:          cc.Prefab,
	},

	onLoad: function () {
		console.log('[SZ GAME] SZMainDialog.onLoad 开始; gameType=', enumeration && enumeration.gameType && enumeration.gameType.SZ);
		this.headNodeArray = [];
		this.cardsNodeArray = [];
		// ========== 同步 Client 今日修复: SZResult 双创建 guard 初始化 ==========
		//   (414/405 创建后再收到 409 不再重复创建; enterHall 会重置, 下一局游戏可再创建)
		this._szFinalSettlementShown = false;

		SZModel.init(); /* 保存数据 */ 
		Global.MessageCallback.addListener('RoomMessagePush', this);
		Global.MessageCallback.addListener('GameMessagePush', this);
		Global.MessageCallback.addListener('ReConnectSuccess', this);
        Global.MessageCallback.addListener('GAME_EVENT', this);
        Global.MessageCallback.addListener('UpdateGameBg', this);
        // ========== 修复"设置弹窗里点退出游戏, 只是关掉引擎循环(cc.game.end), 没有真正返回大厅" ==========
        //   SettingDialog.js 是通用设置弹窗(大厅/联盟/游戏共用), 不适合直接耦合 SZModel/房间协议,
        //   所以改成: 用户在 SettingDialog 里确认退出后, 只发一条全局消息, 由当前打开的
        //   SZMainDialog 自己决定"能不能直接退/要不要走解散申请"并真正执行离开房间的闭环。
        Global.MessageCallback.addListener('SettingRequestExitGame', this);
		console.log('[SZ GAME] 消息回调监听注册完成');

		// ========== 修复问题3: 点击比牌看不到比牌界面组件 =====
		// 根因: Game/Sanzhang/SZCompare.prefab 资源不存在, 且 SZMainDialog 内也没有挂 SZCompare 节点,
		//       导致 SZCompare.js 永远不会被 addComponent → onLoad → Global.MessageCallback.addListener,
		//       GAME_COMPARE_PUSH 消息到达时没人去打开"左边头像+牌 vs 右边头像+牌 + 闪电爆炸"的比牌动画.
		// 修复: 在 SZMainDialog.onLoad 时动态创建一整个 SZCompare 根节点(包含所需的全部子节点结构),
		//       然后 addComponent('SZCompare'), 让 SZCompare.js 的 onLoad 正确挂上监听器.
		try { this.ensureSZCompareNode(); } catch (e) { console.error('[SZ GAME] ensureSZCompareNode err:', e); }

		/* 获取场景 */
        this.scheduleOnce(function () {
			console.log('[SZ GAME] 0.2s 后请求 roomSceneInfo');
			RoomAPI.roomMessageNotify(RoomProto.getRoomSceneInfoNotify()); 
        }, 0.2);
		this.updateBgSprite();
		if (cc.sys.localStorage.getItem('gameMusic') == "gameMusic2") {
			Global.AudioManager.startPlayBgMusic("Game/Common/Audio/game_bg_2");
		}
		else {
			Global.AudioManager.startPlayBgMusic("Game/Common/Audio/game_bg_1");
		}
		console.log('[SZ GAME] SZMainDialog.onLoad 全部执行成功 ✅');
	},

	start: function () {
		console.log('[SZ GAME] SZMainDialog.start 执行');
	},

	/**
	 * 动态创建 SZCompare 所需的完整节点树, 并挂上 SZCompare 组件.
	 * 这样即使 Game/Sanzhang/SZCompare.prefab 资源缺失, 比牌界面也能正确显示.
	 * 需要的子节点结构(与 SZCompare.js 中 cc.find 一一对应):
	 *   this.node (SZCompareRoot, zIndex=9999, 全屏覆盖)
	 *   ├─ cardsleft/            : 左边 3 张牌容器
	 *   │   ├─ card1 / card2 / card3 : 每张牌(带 cc.Sprite)
	 *   ├─ cardsright/           : 右边 3 张牌容器
	 *   │   ├─ card1 / card2 / card3 : 每张牌(带 cc.Sprite)
	 *   ├─ nameleft / nameright  : 双方昵称(cc.Label)
	 *   ├─ headleft / headright  : 双方头像(cc.Sprite)
	 *   ├─ loseleft / loseright  : "失败"水印(纯 Sprite/texture)
	 *   ├─ failed/               : 失败特效容器 (含定位)
	 *   │   ├─ bom               : 爆炸贴图节点
	 *   │   └─ [内部通过 loadResArray 动态生成 boom_eff_* 帧序列, 不需预置 SpriteFrame]
	 *   └─ shandian              : 闪电特效节点
	 */
	// ========== 通用工具: 避免循环引用/undefined 打断业务逻辑 ==========
	//   safeStringify: msg.data / user 等对象常含循环引用 (gameRule↔roomUsers, user.parent 等),
	//                  直接 JSON.stringify 抛 TypeError 中断整个回调, 导致 UI/比牌不渲染.
	//   safeFindActive: 旧代码 cc.find('xxx', this.node).active = xxx, 当节点不存在时抛 TypeError,
	//                   gameInit 中任何一个节点缺失都会打断 gameInit 使按钮不显示.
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
				if (value instanceof cc.Node) {
					return '{cc.Node name=' + (value.name || '') + ' active=' + value.active + ' w=' + value.width + ' h=' + value.height + ' z=' + value.zIndex + '}';
				}
				if (value instanceof cc.Component) {
					return '{cc.Component ' + (value.name || '') + '}';
				}
				if (seen.has(value)) { return seen.get(value); }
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
	_safeFindActive: function (name, parent, fallbackValue) {
		try {
			var node = cc.find(name, parent);
			if (!node) { return null; }
			node.active = !!fallbackValue;
			return node;
		} catch(_) { return null; }
	},

	ensureSZCompareNode: function () {
		console.log('[SZMainDialog.ensureSZCompareNode] ENTER');
		// ====== 关键修复 (prefab 存在两个同名 Compare 节点): ======
		//   1) Operate 目录下有一个"假 Compare" (101x100 小图标 Sprite, children=[]).
		//   2) SZMainDialog 直接子节点才是"真 Compare" (1280x720 scale=1.5 → 约 2000x1200, 含 cardsleft/cardsright/headleft/...).
		//   原代码: cc.find('Compare', this.node) 可能因为遍历顺序先命中 1) → 获取到的 cmpRoot 只有 101x100,
		//            children 为空, 没有任何 cards/head/name/shandian/failed, 于是整套比牌显示完全空白, 看起来"没显示".
		//   修复: 自己遍历 direct children, 按 (大小 + 子节点数) 筛选"真 Compare", 找不到时再兜底 cc.find,
		//         同时对"挂在 Operate 下"的 Compare 做 reparent 纠正.
		var W = (this.node && this.node.width) || 1920;
		var H = (this.node && this.node.height) || 1080;
		var compareNode = null;
		try {
			var childrenArr = (this.node && this.node.children) ? this.node.children : [];
			var foundList = [];
			for (var ci = 0; ci < childrenArr.length; ci++) {
				var nd = childrenArr[ci];
				if (!nd || nd.name !== 'Compare') { continue; }
				try {
					foundList.push({
						node: nd,
						direct: true,
						w: nd.width || 0,
						h: nd.height || 0,
						sz: (nd.width || 0) * (nd.height || 0),
						childCount: (nd.children ? nd.children.length : 0),
					});
				} catch(_) {}
			}
			if (foundList.length === 0) {
				try {
					var fb = cc.find('Compare', this.node);
					if (fb) {
						foundList.push({
							node: fb, direct: false,
							w: fb.width || 0, h: fb.height || 0,
							sz: (fb.width||0)*(fb.height||0),
							childCount: (fb.children ? fb.children.length : 0),
						});
					}
				} catch(_) {}
			}
			console.log('[SZMainDialog.ensureSZCompareNode] Compare candidates=' + foundList.length
				+ ' details=' + foundList.map(function(x){return '{direct='+x.direct+' w='+x.w+' h='+x.h+' children='+x.childCount+'}';}).join(','));
			foundList.sort(function(a, b){ return b.sz - a.sz; });
			var good = null;
			for (var k = 0; k < foundList.length; k++) {
				if (foundList[k].w >= 300 && foundList[k].h >= 200 && foundList[k].childCount >= 6) { good = foundList[k].node; break; }
			}
			if (!good && foundList.length > 0) { good = foundList[0].node; }
			compareNode = good;
		} catch (topErr) {
			console.error('[SZMainDialog.ensureSZCompareNode] candidate scan err:', topErr);
			try { compareNode = cc.find('Compare', this.node); } catch(_) { compareNode = null; }
		}
		console.log('[SZMainDialog.ensureSZCompareNode] 筛选后节点: ' + (compareNode
			? ('FOUND active=' + compareNode.active + ' w=' + compareNode.width + ' h=' + compareNode.height
				+ ' children=' + (compareNode.children ? compareNode.children.length : 0)
				+ ' parent=' + (compareNode.parent ? compareNode.parent.name : 'null'))
			: 'NOT FOUND'));
		if (!compareNode) {
			console.warn('[SZMainDialog.ensureSZCompareNode] 场景中未找到 Compare 节点, 使用动态创建兜底');
			this._ensureSZCompareNodeFallback();
			return;
		}
		// 小尺寸 (101x100 假节点) 纠正: 即使筛选没滤掉, 也强制全屏化
		try {
			if (compareNode.width < 500 || compareNode.height < 400) {
				console.warn('[SZMainDialog.ensureSZCompareNode] Compare 尺寸异常 ' + compareNode.width + 'x' + compareNode.height + ', 强制全屏 1920x1080');
				compareNode.setAnchorPoint(0.5, 0.5);
				compareNode.setContentSize(W, H);
				compareNode.setPosition(0, 0);
				compareNode.setScale(1, 1);
			}
		} catch(_) {}
		// 挂在 Operate 下的 Compare → 必须上移, 否则 Operate.active=false 时 Compare 永远不显示
		try {
			var p = compareNode.parent;
			if (p && p !== this.node && p && p.name === 'Operate') {
				console.warn('[SZMainDialog.ensureSZCompareNode] Compare 挂在 Operate 下 → 强制 reparent 到 SZMainDialog');
				p.removeChild(compareNode, false);
				this.node.addChild(compareNode);
				compareNode.setAnchorPoint(0.5, 0.5);
				compareNode.setPosition(0, 0);
			}
		} catch(reparentErr) {
			console.warn('[SZMainDialog.ensureSZCompareNode] reparent err:', reparentErr);
		}
		// 组件挂载 (prefab 上可能忘勾 SZCompare → 组件全空 → GAME_COMPARE_PUSH 虽然有 cmpRoot 但 compare() 不存在)
		var compareComp = null;
		try { compareComp = compareNode.getComponent(require('./SZCompare')); } catch(_) { compareComp = null; }
		if (!compareComp) { try { compareComp = compareNode.getComponent('SZCompare'); } catch(_) { compareComp = null; } }
		console.log('[SZMainDialog.ensureSZCompareNode] SZCompare 组件已存在? ' + !!compareComp);
		if (!compareComp) {
			console.warn('[SZMainDialog.ensureSZCompareNode] SZCompare 组件缺失 → addComponent 动态挂载');
			try {
				compareNode.addComponent(require('./SZCompare'));
				try { compareComp = compareNode.getComponent(require('./SZCompare')); } catch(_) { compareComp = null; }
				if (!compareComp) { try { compareComp = compareNode.getComponent('SZCompare'); } catch(_) { compareComp = null; } }
				console.log('[SZMainDialog.ensureSZCompareNode] addComponent 后 cmp=' + (compareComp ? 'OK' : 'NULL'));
			} catch(ace) {
				console.error('[SZMainDialog.ensureSZCompareNode] addComponent 失败:', ace);
			}
		}
		compareNode.active = false;
		this._szCompareRoot = compareNode;
		try { compareNode.zIndex = Math.max(compareNode.zIndex || 0, 9000); } catch(_) {}
		console.log('[SZMainDialog.ensureSZCompareNode] 完成: zIndex=' + compareNode.zIndex
			+ ' size=' + compareNode.width + 'x' + compareNode.height
			+ ' pos=(' + compareNode.x + ',' + compareNode.y + ')'
			+ ' parent=' + (compareNode.parent ? compareNode.parent.name : 'null'));
	},

	/** 兜底: 动态创建 Compare 节点 (场景中没有时使用) */
	_ensureSZCompareNodeFallback: function () {
		var existing = cc.find('SZCompareRoot', this.node);
		if (existing) { this._szCompareRoot = existing; return; }
		var root = new cc.Node('SZCompareRoot');
		root.setAnchorPoint(0.5, 0.5);
		root.setPosition(0, 0);
		root.zIndex = 9999;
		root.parent = this.node;
		var W = this.node.width || 1920;
		var H = this.node.height || 1080;
		root.setContentSize(W, H);
		// 子节点: cardsleft
		var cardsleft = new cc.Node('cardsleft');
		cardsleft.parent = root; cardsleft.setAnchorPoint(0.5, 0.5);
		cardsleft.setPosition(-W*0.28, 0);
		cardsleft.setContentSize(360, 200);
		for (var i = 1; i <= 3; ++i) {
			var c = new cc.Node('card'+i);
			c.parent = cardsleft; c.setAnchorPoint(0.5, 0.5);
			c.setContentSize(100, 140);
			c.x = (i-2)*120; c.y = 0;
			c.addComponent(cc.Sprite);
		}
		// 子节点: cardsright
		var cardsright = new cc.Node('cardsright');
		cardsright.parent = root; cardsright.setAnchorPoint(0.5, 0.5);
		cardsright.setPosition(W*0.28, 0);
		cardsright.setContentSize(360, 200);
		for (var i = 1; i <= 3; ++i) {
			var c2 = new cc.Node('card'+i);
			c2.parent = cardsright; c2.setAnchorPoint(0.5, 0.5);
			c2.setContentSize(100, 140);
			c2.x = (i-2)*120; c2.y = 0;
			c2.addComponent(cc.Sprite);
		}
		// 昵称 + 头像
		var headleft = new cc.Node('headleft');
		headleft.parent = root; headleft.setAnchorPoint(0.5,0.5);
		headleft.setPosition(-W*0.28, 150); headleft.setContentSize(80,80);
		headleft.addComponent(cc.Sprite);
		var headright = new cc.Node('headright');
		headright.parent = root; headright.setAnchorPoint(0.5,0.5);
		headright.setPosition(W*0.28, 150); headright.setContentSize(80,80);
		headright.addComponent(cc.Sprite);
		var nameleft = new cc.Node('nameleft');
		nameleft.parent = root; nameleft.setAnchorPoint(0.5,0.5);
		nameleft.setPosition(-W*0.28, 220); nameleft.setContentSize(220,40);
		var nll = nameleft.addComponent(cc.Label); nll.fontSize = 28;
		nll.lineHeight = 40; nll.horizontalAlign = cc.Label.HorizontalAlign.CENTER;
		nll.string = '';
		var nameright = new cc.Node('nameright');
		nameright.parent = root; nameright.setAnchorPoint(0.5,0.5);
		nameright.setPosition(W*0.28, 220); nameright.setContentSize(220,40);
		var nrl = nameright.addComponent(cc.Label); nrl.fontSize = 28;
		nrl.lineHeight = 40; nrl.horizontalAlign = cc.Label.HorizontalAlign.CENTER;
		nrl.string = '';
		// loseleft/loseright
		var loseleft = new cc.Node('loseleft'); loseleft.parent = root;
		loseleft.setAnchorPoint(0.5,0.5); loseleft.setPosition(-W*0.28, 0);
		loseleft.setContentSize(180,180); loseleft.active = false;
		var s1 = loseleft.addComponent(cc.Sprite); s1.type = cc.Sprite.Type.SIMPLE;
		var loseright = new cc.Node('loseright'); loseright.parent = root;
		loseright.setAnchorPoint(0.5,0.5); loseright.setPosition(W*0.28, 0);
		loseright.setContentSize(180,180); loseright.active = false;
		var s2 = loseright.addComponent(cc.Sprite); s2.type = cc.Sprite.Type.SIMPLE;
		// failed → VSSprite (与场景节点名保持一致)
		var failed = new cc.Node('failed'); failed.parent = root;
		failed.setAnchorPoint(0.5,0.5); failed.setPosition(0,0);
		failed.setContentSize(1,1); failed.active = false;
		var vsSprite = new cc.Node('VSSprite'); vsSprite.parent = failed;
		vsSprite.setAnchorPoint(0.5,0.5); vsSprite.setPosition(0,0);
		vsSprite.setContentSize(200,200); vsSprite.active = false;
		vsSprite.addComponent(cc.Sprite);
		// shandian
		var shandian = new cc.Node('shandian'); shandian.parent = root;
		shandian.setAnchorPoint(0.5,0.5); shandian.setPosition(0, 0);
		shandian.setContentSize(W, H); shandian.active = false;
		shandian.addComponent(cc.Sprite);
		// 挂 SZCompare 组件
		root.addComponent(require('./SZCompare'));
		this._szCompareRoot = root;
		console.log('[SZMainDialog.ensureSZCompareNode] 兜底动态创建 SZCompare UI OK');
	},

	/*
	 * 游戏初始化
	 * 断线重连
	 */
	gameInit () {
		console.log("SZMainDialog gameInit");
		try {
			this.headNodeArray = [];
			this.cardsNodeArray = [];
			this.setHeadAndCard();
			this.roomIdLabel.string = '房号：'+SZModel.getRoomID();
			this.bureauLabel.string = '局数：'+SZModel.getCurBureau()+'/'+SZModel.getMaxBureau();
			this.roundLabel.string = '轮数：'+SZModel.getCurRound()+'/'+SZModel.getMaxRound();

			// ========== 修复问题3: 准备按钮显示/隐藏统一收口到 updateReadyButton() ==========
			this.updateReadyButton();
			// ========== 看牌按钮: 统一收口到 updateLookCardsButton() =============================
			this.updateLookCardsButton();
			// ========== 修复 TypeError: 所有 cc.find().active 全部用 _safeFindActive, 缺节点不抛错打断 gameInit ==========
			this._safeFindActive('Tuoguan',   this.node, SZModel.getTrustByChairID(SZModel.getMyChairID()));
			this.updatePangguan();
			/* 托管按钮: 只有本人仍在本局(未弃/未输) + 游戏已开始(非NONE等待阶段)时才允许点击托管 */
			this.updateTrustButton();
			var curBureauForBtn = 0;
			try { curBureauForBtn = SZModel.getCurBureau() | 0; } catch(_) { curBureauForBtn = 0; }
			this._safeFindActive('copy',     this.node, curBureauForBtn === 0);
			this._safeFindActive('invite',   this.node, curBureauForBtn === 0);
			this._safeFindActive('backhall', this.node, curBureauForBtn === 0);
			// ========== L229 原: cc.find('Voice', this.node).active = SZModel.getGameRule().yuyin ==========
			//   SZModel.getGameRule() 返回 undefined 时访问 .yuyin 抛 TypeError,
			//   或 Voice 节点缺失时 .active 抛 TypeError. 两边都做双层防御.
			var yuyinEnabled = false;
			try {
				var rule = SZModel.getGameRule && SZModel.getGameRule();
				if (rule && typeof rule.yuyin !== 'undefined') { yuyinEnabled = !!rule.yuyin; }
			} catch(_) { yuyinEnabled = false; }
			this._safeFindActive('Voice', this.node, yuyinEnabled);
			console.log('[SZMainDialog.gameInit] yuyin enabled=' + yuyinEnabled);

			// ===== 聊天/回放按钮按房规显隐 (isChat/isReview 为 false 才隐藏, 缺省显示以兼容老房间) =====
			try {
				var szRuleForBtn = SZModel.getGameRule && SZModel.getGameRule();
				var chatOn = !(szRuleForBtn && szRuleForBtn.isChat === false);
				var reviewOn = !(szRuleForBtn && szRuleForBtn.isReview === false);
				this._safeFindActive('ChatNode', this.node, chatOn);
				this._safeFindActive('Setting/Layout/HuikanButton', this.node, reviewOn);
			} catch(e) {
				console.error('[SZMainDialog.gameInit] chat/review rule sync err', e);
			}

			// ===== 修复聊天/语音默认显示 + 5s 自动隐藏 =====
			// ① ChatNode: 刚进房间没有发送过聊天时, 聊天输入面板 bg/Panel 必须完全隐藏, 只留触发按钮
			//    (SZChat.onLoad 里也做了同样的默认隐藏, 这里在 gameInit 断线重连也重新重置一次)
			try {
				let chatNode = cc.find('ChatNode', this.node);
				if (chatNode) {
					let bgNd    = cc.find('bg', chatNode);
					let panelNd = cc.find('Panel', chatNode);
					let btnNd   = cc.find('Button', chatNode);
					if (bgNd)    { bgNd.active    = false; }
					if (panelNd) { panelNd.active = false; }
					if (btnNd)   { btnNd.active   = true;  }
				}
			} catch(e) {
				console.error('[SZMainDialog.gameInit] hide ChatNode panel err', e);
			}
			// ② 每个玩家头顶的聊天气泡 (text + Label + emotion) 进入/重连房间时一律清空并隐藏, 只在 GAME_CHAT_PUSH 广播后短暂显示 5s
			if (Array.isArray(this.headNodeArray)) {
				for (let i = 0; i < this.headNodeArray.length; ++i) {
					let headNode = this.headNodeArray[i];
					if (!headNode || !headNode.isValid) { continue; }
					try {
						let txtNd = cc.find('text', headNode);
						if (!txtNd) { continue; }
						txtNd.stopAllActions();
						txtNd.active = false;
						let lbl = cc.find('Label', txtNd);
						if (lbl) { lbl.active = false; }
						let emo = cc.find('emotion', txtNd);
						if (emo) { emo.destroy(); }
					} catch(_) {}
					let headComp = headNode.getComponent('SZHead');
					if (headComp && headComp._hideChatBubble) {
						try { headComp.unschedule(headComp._hideChatBubble); } catch(_) {}
					}
				}
			}

			this.verifyZuobi(SZModel.getUserByChairID(SZModel.getMyChairID()));

			// 修复: 创建房间成为房主后, 首帧看不到房主头像/座位.
			// SZHead.messageCallbackHandler 顶层 if(!SZModel.getGameInited()) return 的守卫可能跳过头帧刷新.
			if (Array.isArray(this.headNodeArray)) {
				for (let i = 0; i < this.headNodeArray.length; ++i) {
					let headNode = this.headNodeArray[i];
					if (!headNode || !headNode.isValid) { continue; }
					let comp = headNode.getComponent('SZHead');
					if (comp && typeof comp.gameInit === 'function') {
						try { comp.gameInit(); } catch (e) {
							console.error('[SZMainDialog.gameInit] refresh head err index='+i, e);
						}
					}
				}
			}

			// 修复: 同步刷新所有 SZCards 节点, 确保玩家进入房间时能看到其他玩家的牌背/状态水印.
			if (Array.isArray(this.cardsNodeArray)) {
				for (let i = 0; i < this.cardsNodeArray.length; ++i) {
					let cardsNode = this.cardsNodeArray[i];
					if (!cardsNode || !cardsNode.isValid) { continue; }
					let comp = cardsNode.getComponent('SZCards');
					if (comp && typeof comp.gameInit === 'function') {
						try { comp.gameInit(); } catch (e) {
							console.error('[SZMainDialog.gameInit] refresh cards err index='+i, e);
						}
					}
				}
			}

			// ========== 初始化 SZPourScore 筹码动画组件 ==========
			this._initPourScore();
		} catch (gameInitErr) {
			// ========== 修复: gameInit 内部任何 TypeError (如之前 L229 的 .yuyin undefined)
			//   都不应打断初始化或阻止后续 GAME_COMPARE_PUSH 渲染. 打详细错误 + 给玩家一个 Tip 提示.
			console.error('[SZMainDialog.gameInit] FATAL TypeError, 已安全捕获不中断流程:', gameInitErr);
			try {
				Global.DialogManager.addTipDialog('初始化警告: ' + String((gameInitErr && gameInitErr.message) || '部分功能可能异常, 请尝试重连房间'));
			} catch(_) {}
		} finally {
			console.log('[SZMainDialog.gameInit] DONE (无论是否异常都执行完成, 确保 gameInited=true 对后续消息生效)');
		}
	},

	_initPourScore: function () {
		try {
			// 查找或创建 PourGolds 节点
			var pourRoot = cc.find('PourGolds', this.node);
			if (!pourRoot) {
				pourRoot = new cc.Node('PourGolds');
				pourRoot.parent = this.node;
				pourRoot.setPosition(cc.v2(0, 0));
			}
			// 确保有 area 子节点 (筹码飞行目标区域)
			var areaNode = cc.find('area', pourRoot);
			if (!areaNode) {
				areaNode = new cc.Node('area');
				areaNode.parent = pourRoot;
			}
			// 确保有 pool/Label 子节点 (金池总额显示)
			var poolNode = cc.find('pool', pourRoot);
			if (!poolNode) {
				poolNode = new cc.Node('pool');
				poolNode.parent = pourRoot;
				var labelNode = new cc.Node('Label');
				labelNode.parent = poolNode;
				var labelComp = labelNode.addComponent(cc.Label);
				labelComp.string = '金池：0';
				labelComp.fontSize = 24;
				labelNode.setPosition(cc.v2(0, 0));
			}
			// 添加或获取 SZPourScore 组件
			var pourComp = pourRoot.getComponent('SZPourScore');
			if (!pourComp) {
				pourComp = pourRoot.addComponent(SZPourScore);
			}
			// 确保 onLoad 已执行 (addComponent 会自动调用)
			if (typeof pourComp.gameInit === 'function') {
				pourComp.gameInit();
			}
		} catch(e) {
			console.error('[SZMainDialog] _initPourScore err:', e);
		}
	},

	/**
	 * 比牌界面 & 结果弹窗(SZResult/SZReview)互斥辅助.
	 * 如果当前 SZCompare 还在显示中, 就先等它完全关闭(默认 5s 后 _finishCompare) 再执行 fn,
	 * 避免结果弹窗立刻盖住比牌动画, 让用户根本看不清谁赢谁输.
	 */
	_runAfterCompareIfNeeded: function(fn, extraWaitSec) {
		if (!fn) { return; }
		try {
			var cmpRoot = this._szCompareRoot || cc.find('SZCompareRoot', this.node);
			var cmp = cmpRoot && (cmpRoot.getComponent(require('./SZCompare')) || cmpRoot.getComponent('SZCompare'));
			if (cmp && typeof cmp.isCompareShowing === 'function' && cmp.isCompareShowing()) {
				var left = Number(cmp.compareRemainingSeconds()) || 0;
				var extra = Number(extraWaitSec) || 0.3;
				cmp.waitCompareDone(function () {
					try {
						setTimeout(function(){ try { fn(); } catch(e){ console.error('[SZMainDialog._runAfterCompareIfNeeded] fn() err (async):', e); } }, Math.floor((left>0?0:left) + extra*1000) );
					} catch(_) { try { fn(); } catch(e){ console.error('[SZMainDialog._runAfterCompareIfNeeded] fn() err (fallback):', e); } }
				});
				return;
			}
		} catch(e) {
			console.warn('[SZMainDialog._runAfterCompareIfNeeded] fallback err:', e);
		}
		try { fn(); } catch(e){ console.error('[SZMainDialog._runAfterCompareIfNeeded] fn() err (sync):', e); }
	},

	/**
	 * ========== 问题2兜底: 最后一局总结算看门狗 ==========
	 * 现象: 局数打满 (例 6/6) 后, 服务端应推 GAME_END_PUSH(409) 弹 SZResult 总结算,
	 *       但旧版本服务端/推送丢失时客户端永远卡在牌桌画面.
	 * 方案: 最后一局 GAME_RESULT_PUSH(单局结算) 到达时启动 15s 定时器:
	 *       - 期间收到 409/414/405 → _disarmFinalSettlementWatchdog 解除
	 *       - 超时仍未弹总结算 → 客户端本地组装数据兜底弹 SZResult (数据来自 SZModel.totalWinScores 累计)
	 */
	_armFinalSettlementWatchdog: function () {
		var selfWd = this;
		try {
			var curB = 0, maxB = 0;
			try { curB = Number(SZModel.getCurBureau()) || 0; } catch(_) {}
			try { maxB = Number(SZModel.getMaxBureau()) || 0; } catch(_) {}
			// 未到最大局数, 不需要看门狗
			if (!(maxB > 0 && curB >= maxB)) { return; }
			// 已弹过总结算 / 已有看门狗在跑 → 不重复挂
			if (this._szFinalSettlementShown) { return; }
			if (this._szSettleWatchdogTimer != null) { return; }
			var WAIT_SEC = 15;
			console.log('[SZMainDialog] 最后一局(' + curB + '/' + maxB + ')单局结算已到, 启动总结算看门狗 ' + WAIT_SEC + 's (期间无 409/414/405 则客户端兜底)');
			this._szSettleWatchdogTimer = setTimeout(function () {
				try { selfWd._szSettleWatchdogTimer = null; } catch(_) {}
				try {
					if (selfWd._szFinalSettlementShown) { return; }
					// 双重确认: 期间没有开新局 (resetGame 后 curBureau 仍应 >= maxBureau 才兜底)
					var curB2 = 0, maxB2 = 0;
					try { curB2 = Number(SZModel.getCurBureau()) || 0; } catch(_) {}
					try { maxB2 = Number(SZModel.getMaxBureau()) || 0; } catch(_) {}
					if (!(maxB2 > 0 && curB2 >= maxB2)) {
						console.log('[SZMainDialog] 总结算看门狗触发但局数已重置(' + curB2 + '/' + maxB2 + ') → 取消兜底');
						return;
					}
					console.warn('[SZMainDialog] 总结算看门狗触发: ' + curB2 + '/' + maxB2 + ' 未收到 GAME_END_PUSH → 客户端兜底弹 SZResult');
					selfWd._szFinalSettlementShown = true;
					selfWd._hideAllCards();
					// 兜底数据: 优先服务端曾下发的 result (非数组结构不适用), 否则本地累计组装
					var arr = selfWd._buildFallbackSummaryFromModel();
					if (Array.isArray(arr) && arr.length > 0) {
						var payloadWd = {
							result:    arr,
							winMost:   selfWd._pickMostUid(arr, true),
							loseMost:  selfWd._pickMostUid(arr, false),
							creater:   (typeof SZModel.getRoomCreator === 'function') ? (SZModel.getRoomCreator() || null) : null
						};
						payloadWd.enterHall = selfWd.enterHall.bind(selfWd);
						Global.DialogManager.createDialog('Game/Sanzhang/SZResult', payloadWd, function () {
							Global.DialogManager.removeLoadingCircle();
						});
					} else {
						// 连兜底数据都没有 → 直接回大厅, 不卡 UI
						console.warn('[SZMainDialog] 总结算看门狗: 无兜底数据 → enterHall');
						selfWd.enterHall();
					}
				} catch (wdErr) {
					console.error('[SZMainDialog] 总结算看门狗异常 → enterHall 兜底:', wdErr);
					try { selfWd.enterHall(); } catch(_) {}
				}
			}, WAIT_SEC * 1000);
		} catch (e) {
			console.warn('[SZMainDialog] _armFinalSettlementWatchdog err:', e);
		}
	},

	_disarmFinalSettlementWatchdog: function () {
		try {
			if (this._szSettleWatchdogTimer != null) {
				console.log('[SZMainDialog] 总结算看门狗解除 (已收到正式总结算推送)');
				clearTimeout(this._szSettleWatchdogTimer);
				this._szSettleWatchdogTimer = null;
			}
		} catch(_) {}
	},

	/** 用 SZModel.totalWinScores(跨局累计) + 房间用户列表组装最小总结算列表 [{uid,nickname,avatar,score}] */
	_buildFallbackSummaryFromModel: function () {
		var list = [];
		try {
			// 优先用收到的 409 result (标准数组结构) —— 理论不会走到 (有 409 就不需要兜底), 保险保留
			var svcResult = null;
			try { svcResult = SZModel.getResult ? SZModel.getResult() : null; } catch(_) { svcResult = null; }
			if (Array.isArray(svcResult) && svcResult.length > 0 && svcResult[0] && svcResult[0].uid != null) {
				return svcResult;
			}
			var chairCount = 6;
			try { chairCount = SZModel.getChairCount() || 6; } catch(_) {}
			var totals = null;
			try { totals = (Array.isArray(SZModel.totalWinScores) ? SZModel.totalWinScores : null); } catch(_) { totals = null; }
			for (var c = 0; c < chairCount; ++c) {
				var u = null;
				try { u = SZModel.getUserByChairID(c); } catch(_) { u = null; }
				if (!u || !u.userInfo) { continue; }
				list.push({
					uid:      u.userInfo.uid != null ? u.userInfo.uid : u.UserInfo_Uid,
					nickname: u.userInfo.nickname || '',
					avatar:   u.userInfo.avatar || 'Game/Common/morentouxiang',
					score:    (totals && typeof totals[c] === 'number') ? totals[c] : 0
				});
			}
		} catch (fbErr) { console.warn('[SZMainDialog] _buildFallbackSummaryFromModel err:', fbErr); }
		return list;
	},

	/** 本地计算累计赢最多/输最多 uid (mostWin=true 取最大, false 取最小; 全 0/并列返回 null 避免 SZResult 误标) */
	_pickMostUid: function (arr, mostWin) {
		try {
			if (!Array.isArray(arr) || arr.length === 0) { return null; }
			var best = arr[0], tie = false;
			for (var i = 1; i < arr.length; ++i) {
				var s = arr[i].score || 0, b = best.score || 0;
				if (mostWin ? (s > b) : (s < b)) { best = arr[i]; tie = false; }
				else if (s === b) { tie = true; }
			}
			if (tie) { return null; }
			return best.uid;
		} catch(_) { return null; }
	},

	/**
	 * 遍历所有 SZCards 组件, 强制刷新 state 图片 (比牌失败/弃牌/看牌等状态)
	 * 用于 GAME_COMPARE_PUSH / GAME_RESULT_PUSH 后确保 UI 与 SZModel 同步
	 */
	_refreshAllCardsState: function () {
		try {
			if (!this.cardsNodeArray) { return; }
			for (let i = 0; i < this.cardsNodeArray.length; ++i) {
				let node = this.cardsNodeArray[i];
				if (!node || !node.isValid) { continue; }
				let sc = node.getComponent('SZCards') || node.getComponent(require('./SZCards'));
				if (sc && typeof sc.updateStateSprite === 'function') {
					sc.updateStateSprite();
				}
			}
		} catch (e) {
			console.error('[SZMainDialog._refreshAllCardsState] err:', e);
		}
	},

	/**
	 * 遍历所有 SZCards 组件, 隐藏玩家手牌 (cards + cardType)
	 * 用于 GAME_END_PUSH 闭牌阶段
	 */
	_hideAllCards: function () {
		try {
			if (!this.cardsNodeArray) { return; }
			for (let i = 0; i < this.cardsNodeArray.length; ++i) {
				let node = this.cardsNodeArray[i];
				if (!node || !node.isValid) { continue; }
				let sc = node.getComponent('SZCards') || node.getComponent(require('./SZCards'));
				if (sc && typeof sc.hideCards === 'function') {
					sc.hideCards();
				}
			}
		} catch (e) {
			console.error('[SZMainDialog._hideAllCards] err:', e);
		}
	},

	/**
	 * 修复问题3: 统一收口准备按钮显示/隐藏逻辑
	 * 显示条件 (必须同时满足):
	 *  1) SZModel 已初始化
	 *  2) 游戏状态 = NONE (等待阶段/回合间)
	 *  3) 自己的 userStatus 还没带 READY 位 (未准备)
	 *  4) 自己不是观战者 (isSpectator=false)
	 *  5) 还没打到最大局数 (curBureau < maxBureau)
	 *  6) 当前用户仍在房间内 (chairID 有效 & 未被踢)
	 * 任何一条不满足 → 隐藏 (游戏进行中 / 已准备 / 到最大局数 / 观战(中途加入等待下一局))
	 */
	updateReadyButton: function () {
		if (!this.readyButton) { return; }
		try {
			// SZModel 尚未完成初始化, 暂不显示
			if (!SZModel.getGameInited()) {
				this.readyButton.active = false;
				return;
			}
			// ========== 修复中途观战: 本人是观战者时永远不显示准备按钮 ==========
			// 包括两种情况: 1) 超座位观战; 2) 游戏进行中加入, 等本局结束进入 NONE 才能准备
			// 注意: 进入 NONE 阶段后 isSpectator 会返回 false, 准备按钮自然出现
			if (SZModel.isSpectator && typeof SZModel.isSpectator === 'function' && SZModel.isSpectator()) {
				this.readyButton.active = false;
				return;
			}
			let myChairID = SZModel.getMyChairID();
			if (myChairID == null) {
				this.readyButton.active = false;
				return;
			}
			// 观战 (chairID >= chairCount) → 永远不显示准备按钮 (上面 isSpectator 已覆盖, 保留兜底)
			if (myChairID >= SZModel.getChairCount()) {
				this.readyButton.active = false;
				return;
			}
			let user = SZModel.getUserByChairID(myChairID);
			if (!user) {
				this.readyButton.active = false;
				return;
			}
			// 已到最大局数 → 准备按钮隐藏 (会走 GAME_END_PUSH 显示总结算/回大厅)
			let curB = SZModel.getCurBureau() || 0;
			let maxB = SZModel.getMaxBureau() || 0;
			if (maxB > 0 && curB >= maxB) {
				this.readyButton.active = false;
				return;
			}
			let gs = SZModel.getGameStatus();
			let isReady = !!(user.userStatus & RoomProto.userStatusEnum.READY);
			// NONE + 未准备 + 有效座位 → 显示, 其它情况全部隐藏
			let show = (gs == SZProto.gameStatus.NONE) && !isReady && (myChairID < SZModel.getChairCount());
			this.readyButton.active = !!show;
			console.log('[SZMainDialog.updateReadyButton] show='+show+' gs='+gs+' ready='+isReady+' chair='+myChairID+' curB='+curB+' maxB='+maxB);
		} catch (e) {
			console.error('[SZMainDialog.updateReadyButton] err', e);
			this.readyButton.active = false;
		}
	},

	/**
	 * 统一收口「旁观」节点显示/隐藏逻辑。
	 * 规则 (调用 SZModel.isSpectator 统一判定, 避免与按钮显隐判定分叉):
	 *   - 玩家在房间中有合法 chairID 且是本局 BureauPlayer (0 ~ chairCount-1, 且 snapshot 匹配) → 隐藏 Pangguan
	 *   - 玩家是观众 (chairID 越界 / null, 或游戏进行中加入不是本局 BureauPlayer) → 显示 Pangguan
	 *   - 游戏状态切换时也必须重新评估, 确保 NONE 阶段中途加入者能隐藏旁观水印, 开始准备下一局
	 */
	updatePangguan: function () {
		try {
			let isSpec = false;
			if (SZModel.isSpectator && typeof SZModel.isSpectator === 'function') {
				isSpec = !!SZModel.isSpectator();
			} else {
				// 兜底 (SZModel 版本过旧时): 退回旧的 chairID 范围判断
				let myChair = SZModel.getMyChairID();
				let chairCount = SZModel.getChairCount();
				isSpec = (myChair == null || myChair >= chairCount);
			}
			let pn = cc.find('Pangguan', this.node);
			if (pn) { pn.active = isSpec; }
		} catch (e) {
			console.error('[SZMainDialog.updatePangguan] err', e);
		}
	},

	/**
	 * 统一收口「看牌按钮」显示/隐藏逻辑 (独立于 SZOperate 的回合计)。
	 * 根据游戏规则：看牌不必等自己的回合，只要 POUR_SCORE 阶段 + 本人未出局 + 未看过牌 + 过了闷牌轮数 就能看。
	 * 这匹配后端 onGameLook 的权限判定 (未判断 curChairID, 只判断 gameStatus==PourScore + LookCards==0 + 闷牌轮数)
	 */
	updateLookCardsButton: function () {
		if (!this.lookCardsButton) { return; }
		try {
			let show = false;
			do {
				if (!SZModel.getGameInited()) { break; }
				// ========== 修复中途观战: 本人是观战者绝对不允许看牌 ==========
				if (SZModel.isSpectator && typeof SZModel.isSpectator === 'function' && SZModel.isSpectator()) { break; }
				let gs = SZModel.getGameStatus();
				// 只允许在下注阶段显示看牌按钮(发牌/结算/等待阶段都隐藏)
				// ===== 规则修复1: 游戏"已经开牌 / 已经摊牌 / 已进入结果阶段" → 看牌按钮立刻隐藏
				//   - RESULT: 结算阶段, 没有看牌
				//   - SHOWDOWN: showdownState!=null 表示已经摊牌全员亮牌 → 不允许再点看牌
				//   - PENDING_COMPARE: 已经有未完成比牌邀请 → 等待回复/对比, 看牌按钮不应该再显示
				//   - 本人已是 loser (比牌失败出局): 不能看牌
				if (gs == SZProto.gameStatus.RESULT) { break; }
				if (SZModel.getShowdownState && typeof SZModel.getShowdownState === 'function') {
					var sd = SZModel.getShowdownState();
					if (sd) { break; }
				}
				if (SZModel.getPendingCompare && typeof SZModel.getPendingCompare === 'function') {
					var pend = SZModel.getPendingCompare();
					if (pend && (pend.fromChairID != null || pend.toChairID != null)) { break; }
				}
				// 比牌有结果的推送 (GAME_COMPARE_PUSH / GAME_COMPARE_REPLY_PUSH accept) 已经把 发起方/被比方 都标记为 looked=1,
				// 所以只要 POUR_SCORE 不再进行 (例如当前进入 RESULT/SHOWDOWN 之前, 仍挂 PourScore 状态但其实进入 showdownDelay),
				// 也需要立刻隐藏. 这里再双重保险: 只要本人已经是 loser / 全员仅剩 1 名存活, 都隐藏.
				// 另加兜底: 只要 SZModel.result 已存在 (RESULT Push 之后), 一律隐藏
				if (SZModel.getResult && typeof SZModel.getResult === 'function' && SZModel.getResult()) { break; }
				if (gs != SZProto.gameStatus.POUR_SCORE) { break; }
				let myChair = SZModel.getMyChairID();
				if (myChair == null || myChair >= SZModel.getChairCount()) { break; }
				let user = SZModel.getUserByChairID(myChair);
				if (!user) { break; }
				let userStatus = SZModel.getUserStatusByChairID(myChair);
				// 本人已出局 → 不允许看牌
				if ((userStatus & SZProto.userStatus.ABANDON) > 0) { break; }
				if ((userStatus & SZProto.userStatus.TIMEOUTABANDON) > 0) { break; }
				if ((userStatus & SZProto.userStatus.LOSE) > 0) { break; }
				// 已经看过牌 → 按钮不再显示
				if ((userStatus & SZProto.userStatus.LOOK) > 0) { break; }
				let lookCard = SZModel.getLookCardByChairID(myChair);
				if (lookCard == 1) { break; }
				// 闷牌轮数限制: Men1(=1)→ 第1轮闷, 从 round=2 开始允许看
				let gameRule = SZModel.getGameRule() || {};
				let men = gameRule.gameFrameType || 0;
				let curRound = SZModel.getCurRound() || 0;
				if (men > 0 && curRound <= men) { break; }
				show = true;
			} while (false);
			this.lookCardsButton.active = !!show;
			console.log('[SZMainDialog.updateLookCardsButton] show='+show+' (gs='+SZModel.getGameStatus()+' myChair='+SZModel.getMyChairID()+' sd='+(SZModel.getShowdownState? !!SZModel.getShowdownState():'-')+' looked='+SZModel.getLookCardByChairID(SZModel.getMyChairID())+')');
		} catch (e) {
			console.error('[SZMainDialog.updateLookCardsButton] err', e);
			this.lookCardsButton.active = false;
		}
	},

	/**
	 * 统一收口「托管按钮」(Setting/Layout/TuoButton) 的显示与可用:
	 *  - 游戏尚未开始 (NONE 等待阶段/准备中) 或 本人已出局 或 观战 → 禁用(隐藏)托管
	 *  - 本人在本局中 + 游戏进行中 → 允许使用
	 */
	updateTrustButton: function () {
		try {
			let btn = cc.find('Setting/Layout/TuoButton', this.node);
			if (!btn) { return; }
			let show = false;
			do {
				let szTrustRule = SZModel.getGameRule && SZModel.getGameRule();
				if (!szTrustRule || !szTrustRule.canTrust) { break; } /* 创建房间未勾选"托管", 不显示托管按钮 */
				if (!SZModel.getGameInited()) { break; }
				// ========== 修复中途观战: 本人是观战者绝对不允许托管 ==========
				if (SZModel.isSpectator && typeof SZModel.isSpectator === 'function' && SZModel.isSpectator()) { break; }
				let gs = SZModel.getGameStatus();
				// 只有 POUR_SCORE 阶段, 或者发牌阶段, 托管按钮才生效
				if (gs != SZProto.gameStatus.POUR_SCORE && gs != SZProto.gameStatus.SEND_CARDS) { break; }
				let myChair = SZModel.getMyChairID();
				if (myChair == null || myChair >= SZModel.getChairCount()) { break; }
				// 已经在托管中 → 隐藏托管按钮 (由 Tuoguan 节点接管显示)
				if (SZModel.getTrustByChairID(myChair)) { break; }
				let userStatus = SZModel.getUserStatusByChairID(myChair);
				if ((userStatus & SZProto.userStatus.ABANDON) > 0) { break; }
				if ((userStatus & SZProto.userStatus.TIMEOUTABANDON) > 0) { break; }
				if ((userStatus & SZProto.userStatus.LOSE) > 0) { break; }
				show = true;
			} while (false);
			btn.active = !!show;
		} catch (e) {
			console.error('[SZMainDialog.updateTrustButton] err', e);
		}
	},

	addHeadClickEvent: function (node) {
		// ========== 修复"房间内信息点击没有反应" ==========
		//   根因1: node(msgbg) 为 null 时 node.on(...) 直接抛异常, 且本函数是在 setHeadAndCard
		//          的 for 循环里被调用的, 循环体没有 try/catch, 一旦某个座位异常就会中断循环,
		//          导致后面所有座位都没能注册点击监听 —— 表现为"点头像完全没反应".
		//   根因2: 点击回调内部 user / logic 为 null 时(座位数据还没同步到, 或找不到 SZHead
		//          组件)直接访问 user.userInfo.xxx 会抛未捕获异常, createDialog 根本走不到,
		//          界面上没有任何提示, 只有控制台一条报错.
		//   修复: node 为空直接 return(不抛异常, 不中断外层循环); 回调整体包 try/catch,
		//         并在拿到 logic/user 后做空值判断, 拿不到就给提示或静默跳过而不是崩溃.
		if (!node) {
			console.error('[SZMainDialog.addHeadClickEvent] msgbg 节点不存在, 跳过绑定点击事件');
			return;
		}
		node.on(cc.Node.EventType.TOUCH_START, () => {
			try {
				let myChair = SZModel.getMyChairID();
				if (myChair == null || myChair >= SZModel.getChairCount()) {
					Global.DialogManager.addTipDialog('观战玩家无法查看详细信息');
					return;
				}
				if (node.lastClick && Date.now()-node.lastClick < 500) { /* 防止重复点击 */ 
					return;
				}
				node.lastClick = Date.now();
				let logic = node.parent && node.parent.getComponent('SZHead');
				if (!logic) {
					console.error('[SZMainDialog.addHeadClickEvent] 找不到 SZHead 组件, 无法查看详情');
					return;
				}
				let user = SZModel.getUserByChairID(logic.getChairID());
				if (!user || !user.userInfo) {
					console.log('[SZMainDialog.addHeadClickEvent] 该座位暂无玩家数据, chairID=' + logic.getChairID());
					return;
				}
				// 坐标 JSON 现存于 userInfo.location (服务端 location 列); userInfo.address 是 0x 钱包地址, 不能用来取坐标
				let coordinates = null;
				try { coordinates = JSON.parse(user.userInfo.location); } catch(e) {}
				let params = {
					fromChairID: SZModel.getMyChairID(),
					toChairID: logic.getChairID(),
					avatar: user.userInfo.avatar,
					id: user.userInfo.uid,
					ip: user.userInfo.lastLoginIP,
					location: user.userInfo.location,
					x: coordinates? coordinates.x:'未知',
					y: coordinates? coordinates.y:'未知',
					gold: user.userInfo.score,
					name: user.userInfo.nickname,
				};
				Global.DialogManager.createDialog('Chat/HeadDetail', params);
			} catch (e) {
				console.error('[SZMainDialog.addHeadClickEvent] 点击头像查看详情出错', e);
			}
		}, this);
	},

	messageCallbackHandler: function(router, msg) {
		// 注意: GET_ROOM_SCENE_INFO_PUSH 即使 gameInited=false 也要放行。
		// 这条消息会触发 SZModel.setEntryRoomData, 才会把 gameInited 置 true,
		// 如果外层统一 return, 房间信息组件(房号/局数/准备按钮/返回大厅按钮)永远不初始化.
		if (router === 'RoomMessagePush' && msg.type === RoomProto.GET_ROOM_SCENE_INFO_PUSH) {
			this.gameInit();
			return;
		}
		if (!SZModel.getGameInited()) { return; }
		if (router === 'RoomMessagePush') {
			if(msg.type === RoomProto.USER_LEAVE_ROOM_RESPONSE) {
				if(msg.data.chairID === SZModel.getMyChairID()) {
					Global.DialogManager.removeLoadingCircle();
				}
			}
			else if(msg.type === RoomProto.OTHER_USER_ENTRY_ROOM_PUSH) {
				// ========== 修复问题2: 他人进入房间 → 强刷所有 Head/Cards gameInit, 保证房主能看到新进来的玩家头像 =====
				// 只 showHeadNode 空函数没用, 实际显示依赖 SZHead.shouldRenderChair → gameInit() 执行.
				// 所以这里对所有挂在 SZHead/SZCards 上的 component 统一调 gameInit 立即刷新 UI.
				if (Array.isArray(this.headNodeArray)) {
					for (let i = 0; i < this.headNodeArray.length; ++i) {
						try {
							let head = this.headNodeArray[i].getComponent('SZHead');
							if (head && typeof head.gameInit === 'function') { head.gameInit(); }
						} catch (e) { console.error('[SZMainDialog] OTHER_USER_ENTRY head refresh err', e); }
					}
				}
				if (Array.isArray(this.cardsNodeArray)) {
					for (let i = 0; i < this.cardsNodeArray.length; ++i) {
						try {
							let cards = this.cardsNodeArray[i].getComponent('SZCards');
							if (cards && typeof cards.gameInit === 'function') { cards.gameInit(); }
						} catch (e) { console.error('[SZMainDialog] OTHER_USER_ENTRY cards refresh err', e); }
					}
				}
				this.verifyZuobi(msg.data.roomUserInfo);
			}
			else if(msg.type === RoomProto.USER_LEAVE_ROOM_PUSH) {
				// 用 uid 判断是否是自己离房。chairID 在未初始化 / 离房兜底 push 时可能为 -1 或 null
				var isMyLeave = false;
				var leaveInfoUid = null, leaveInfoChair = null, myUidSafe = null;
				try { myUidSafe = Global && Global.UserModel ? Global.UserModel.uid : null; } catch(_) { myUidSafe = null; }
				try {
					var infoUid = msg.data.roomUserInfo.userInfo.uid;
					leaveInfoUid = infoUid;
					leaveInfoChair = msg.data.roomUserInfo.chairID;
					isMyLeave = (String(infoUid) === String(myUidSafe)) ||
						(msg.data.roomUserInfo.chairID != null && SZModel.getMyChairID && msg.data.roomUserInfo.chairID == SZModel.getMyChairID());
				} catch(e) { isMyLeave = false; }
				if(isMyLeave) {
					console.log('[SZMainDialog] USER_LEAVE_ROOM_PUSH(自己) → enterHall. infoUid=' + this._safeStringify(leaveInfoUid, 2) + ' chair=' + this._safeStringify(leaveInfoChair, 2) + ' myUid=' + this._safeStringify(myUidSafe, 2));
					this.enterHall();
				} else {
					console.log('[SZMainDialog] USER_LEAVE_ROOM_PUSH(其他玩家) chair=' + this._safeStringify(leaveInfoChair, 2) + ' uid=' + this._safeStringify(leaveInfoUid, 2) + ' → hideHeadNode');
					this.hideHeadNode(msg.data.roomUserInfo.chairID);
				}
			}
			else if(msg.type === RoomProto.USER_READY_PUSH) {
				// ========== 修复问题3: 任一玩家准备推送都刷自己的准备按钮状态(防漏藏) ==========
				this.userReadyPush(msg.data.chairID);
				this.updateReadyButton();
			}
			// ========== 修复: ROOM级别GAME_END_PUSH(414)/ROOM_DISMISS_PUSH(405) 之前空实现导致 STUCK UI ==========
			//   — 同步 Client 今日修复 (三断流: guard + create SZResult + enterHall 兜底)
			else if(msg.type === RoomProto.GAME_END_PUSH) {
				// ========== 问题2: 房间级总结算 414 已到 → 解除看门狗 ==========
				this._disarmFinalSettlementWatchdog();
				this._closeDismissDialog('GAME_END_PUSH');
				if (this._szFinalSettlementShown) { return; }
				try {
					// 3 级 fallback 取结算数组 (兼容不同服务端字段名)
					var arr = null;
					if (msg && msg.data) {
						if (Array.isArray(msg.data.result)    && msg.data.result.length > 0)    { arr = msg.data.result; }
						else if (Array.isArray(msg.data.resout) && msg.data.resout.length > 0) { arr = msg.data.resout; }
					}
					if (!arr || arr.length === 0) {
						var szRes = null; try { if (typeof SZModel.getResult === 'function') { szRes = SZModel.getResult(); } } catch(_) {}
						if (Array.isArray(szRes) && szRes.length > 0) { arr = szRes; }
					}
					if (arr && arr.length > 0) {
						this._szFinalSettlementShown = true;
						var payload = (msg.data || {}); payload.result = arr;
						payload.enterHall = this.enterHall.bind(this);
						this._hideAllCards();
						Global.DialogManager.createDialog('Game/Sanzhang/SZResult', payload, function (dialog) {
							Global.DialogManager.removeLoadingCircle();
						});
					} else {
						console.warn('[SZMainDialog] 414 无结算数据 → 兜底 enterHall');
						this.enterHall();
					}
				} catch (e) {
					console.error('[SZMainDialog] 414 异常 → 兜底 enterHall:', e && e.message);
					this.enterHall();
				}
			}
			else if(msg.type === RoomProto.ROOM_DISMISS_PUSH) {
				// ========== 问题2: 房间解散 405 已到 → 解除看门狗 (无论自然结束还是强踢都有后续处理) ==========
				this._disarmFinalSettlementWatchdog();
				this._closeDismissDialog('ROOM_DISMISS_PUSH');
				// dismissReason: 0=RDR_NONE(自然结束/局满) 1=BUREAU_FINISHED 2=OWNER_ASK 3=LOW_SCORE…
				//   RDR_NONE(0)/BUREAU_FINISHED → 必须弹 SZResult 总结算, 否则回大厅
				var reason = (msg && msg.data && (msg.data.reason != null)) ? msg.data.reason : -1;
				var RDR_NONE = 0;
				var needSettle = (reason === RDR_NONE) || (reason === 1 /* BUREAU_FINISHED */);
				if (this._szFinalSettlementShown) {
					// 已经创建过 SZResult, 除非是强制解散否则什么都不做
					if (!needSettle) { this.enterHall(); }
					return;
				}
				try {
					if (needSettle) {
						// 取 SZModel.getResult() 作为结算数据 (因为 ROOM_DISMISS_PUSH 本身不挂 result 数组)
						var arr2 = null;
						try { if (typeof SZModel.getResult === 'function') { arr2 = SZModel.getResult(); } } catch(_) {}
						if (Array.isArray(arr2) && arr2.length > 0) {
							this._szFinalSettlementShown = true;
							this._hideAllCards();
							var payload2 = {
								result:    arr2,
								winMost:   (msg && msg.data) ? msg.data.winMost : null,
								loseMost:  (msg && msg.data) ? msg.data.loseMost : null,
								creater:   (msg && msg.data) ? msg.data.creater  : null,
								enterHall: this.enterHall.bind(this)
							};
							Global.DialogManager.createDialog('Game/Sanzhang/SZResult', payload2, function (dialog) {
								Global.DialogManager.removeLoadingCircle();
							});
						} else {
							console.warn('[SZMainDialog] 405 自然结束但 SZModel.getResult 空 → enterHall 兜底');
							this.enterHall();
						}
					} else {
						// 非自然结束 (玩家/盟主强踢, 低分清场等) → 直接回大厅
						console.log('[SZMainDialog] 405 reason=' + reason + ' → enterHall');
						this.enterHall();
					}
				} catch (e) {
					console.error('[SZMainDialog] 405 异常 → 兜底 enterHall:', e && e.message);
					this.enterHall();
				}
			}
			else if(msg.type === RoomProto.ASK_FOR_DISMISS_PUSH) {
				// ========== 排查"发起解散申请后, 其他玩家没弹出投票弹窗": 之前这里完全没有日志 ==========
				//   加日志后, 复现时看其他玩家控制台有没有这几行, 就能区分:
				//   - 完全没出现 → 推送没到客户端(先查服务端有没有广播给房间内所有人, 而不是只回给发起人)
				//   - 出现了 "忽略: gameInited=false" → 客户端顶层 guard 把消息吞了
				//   - 出现了 "isDialogExit=true, 跳过" → DialogManager 状态判断有问题, 弹窗被跳过创建
				//   - 出现了 "→ createDialog" 但用户依然看不到弹窗 → Game/DismissNode 预制体/UI层级本身的问题
				if (!SZModel.getGameInited()) {
					console.log('[SZMainDialog] ASK_FOR_DISMISS_PUSH 忽略: gameInited=false, data=' + this._safeStringify(msg.data, 2));
					return;
				}
				var dismissAlreadyExist = Global.DialogManager.isDialogExit('Game/DismissNode');
				console.log('[SZMainDialog] ASK_FOR_DISMISS_PUSH 收到 myChairID=' + this._safeStringify(SZModel.getMyChairID(), 2)
					+ ' isDialogExit(Game/DismissNode)=' + dismissAlreadyExist
					+ ' data=' + this._safeStringify(msg.data, 2));
				if (!dismissAlreadyExist) {
					msg.data.myChairID = SZModel.getMyChairID();
					Global.DialogManager.createDialog('Game/DismissNode', msg.data, function (dialog) {
						console.log('[SZMainDialog] ASK_FOR_DISMISS_PUSH → createDialog(Game/DismissNode) 完成, dialog=' + !!dialog);
						Global.DialogManager.removeLoadingCircle();
					});
				} else {
					console.log('[SZMainDialog] ASK_FOR_DISMISS_PUSH 跳过: Game/DismissNode 已存在');
				}
			}
			else if(msg.type === RoomProto.USER_CHANGE_SEAT_PUSH) {
				// ========== 修复问题3: 换座后重新按状态决定准备按钮显示/隐藏 ==========
				this.updateReadyButton();
				this.updatePangguan();
			}
			else if(msg.type === RoomProto.USER_CHAT_PUSH) {
				this.onChat(msg.data.fromChairID, msg.data.toChairID, msg.data.msg);
			}
			else if(msg.type === (RoomProto.USER_CHAT_REJECT_PUSH != null ? RoomProto.USER_CHAT_REJECT_PUSH : 421)) {
				// ========== 新增: 处理 UserChatRejectPush(421) ==========
				//   服务端对聊天做了限流, 判定本次发送被拒绝时只会推给发起人自己(不会广播给房间里其他人)。
				//   之前客户端完全没监听这个协议号, 消息被静默丢弃: 玩家点了发送, 服务端没转发,
				//   界面上却什么反馈都没有, 玩家会以为发出去了。这里补上处理, 给发起人一个明确提示,
				//   并打日志方便和客户端本地的 chatCool 冷却做交叉验证(排查两边冷却时间是否一致)。
				console.log('[SZMainDialog] USER_CHAT_REJECT_PUSH(421) 收到, 服务端拒绝了本次聊天发送. data=' + this._safeStringify(msg.data, 2));
				Global.DialogManager.addTipDialog(`聊天太频繁，请${Global.Constant.chatCool}秒后再发！`);
			}
		}
		else if(router === 'GameMessagePush') {
			if(msg.type === SZProto.GAME_BUREAU_PUSH) {
				this.bureauLabel.string = '局数：'+SZModel.getCurBureau()+'/'+SZModel.getMaxBureau();
				// ========== 问题2: 新一局已开始(服务端仍在推进) → 解除总结算看门狗, 防残留误触发 ==========
				this._disarmFinalSettlementWatchdog();
				// ========== 修复问题3: 达到最大局数时, 立即隐藏准备按钮 (即使后续 NONE 也不应再开) ==========
				this.updateReadyButton();
			}
			else if(msg.type === SZProto.GAME_ROUND_PUSH) {
				this.roundLabel.string = '轮数：'+SZModel.getCurRound()+'/'+SZModel.getMaxRound();
			}
			else if(msg.type === SZProto.GAME_STATUS_PUSH) {
				if (msg.data.gameStatus != SZProto.gameStatus.SHOW_CARDS) {
					this.lookCardsButton.active = false;
				} 
				// ========== 修复问题3: 游戏状态变化时(开始/发牌/下注/结算/NONE) 严格按状态刷新准备按钮 ==========
				this.updateReadyButton();
				this.updateLookCardsButton();
				this.updateTrustButton();
				this.updatePangguan();
				if (SZModel.getGameStatus() == SZProto.gameStatus.NONE) {
					this.roundLabel.string = '轮数：'+SZModel.getCurRound()+'/'+SZModel.getMaxRound();
				}
				cc.find('copy', this.node).active = (SZModel.getCurBureau() == 0);
				cc.find('invite', this.node).active = (SZModel.getCurBureau() == 0);
				cc.find('backhall', this.node).active = (SZModel.getCurBureau() == 0);
			}
			else if(msg.type === SZProto.GAME_LOOK_PUSH) {
				let user = SZModel.getUserByChairID(msg.data.chairID);
				let audio = 'Game/Sanzhang/Audio/woman/view';
				if (user && user.userInfo.sex == 0) {
					audio = audio.replace(/woman/, "man");
				}
				Global.AudioManager.playSound(audio);
				if (msg.data.chairID == SZModel.getMyChairID()) {
					this.updateLookCardsButton();
					this.updateTrustButton();
					if (msg.data.cuopai) {
						let params = {
							card: SZModel.getHandCardsByChairID(SZModel.getMyChairID())[2],
							cb: () => { 
								let cardLogic = this.getCardsNodeByChairID(SZModel.getMyChairID()).getComponent('SZCards');
								cardLogic.sendCards();
								cardLogic.showType(true);
								cardLogic.updateStateSprite();
							},
						};
						let node = cc.instantiate(this.cuopaiPrefab);
						node.parent = cc.find('CuopaiNode', this.node);
						node.y = 20;
						node.getComponent('CuopaiNode').init(params.card, params.cb);
					}
				}
			}
			else if(msg.type === SZProto.GAME_CHAT_PUSH) {
				// ========== 聊天/表情广播到达 (GAME_CHAT_PUSH=410) ==========
				// 真正渲染玩家头顶 5s 气泡/表情的是 SZHead.gameChat() (每个 SZHead 节点自己监听 GameMessagePush)
				// 这里只做主控诊断日志, 便于排查 "我这端有没有收到 Push / Push data 对不对"
				console.log('[SZMainDialog] GAME_CHAT_PUSH(410) 收到. data=' + this._safeStringify(msg.data, 4));
			}
			else if(msg.type === SZProto.GAME_CHAT_REJECT_PUSH) {
				// ========== 新增(占位, 未与后端确认): GAME_CHAT_REJECT_PUSH(421) ==========
				//   SZProto.js 里这个协议号是按 RoomProto.USER_CHAT_REJECT_PUSH 的思路补的猜测值,
				//   还没跟后端对齐过, 上线前务必确认协议号和 data 字段。这里先接住并给发起人提示,
				//   避免真上线后又出现"服务端拒了但客户端毫无反应"的情况。
				console.log('[SZMainDialog] GAME_CHAT_REJECT_PUSH(421) 收到, 游戏内聊天被服务端限流拒绝. data=' + this._safeStringify(msg.data, 2));
				Global.DialogManager.addTipDialog(`聊天太频繁，请${Global.Constant.chatCool}秒后再发！`);
			}
			else if(msg.type === SZProto.GAME_COMPARE_INVITE_PUSH) {
				// 比牌邀请弹出来后: 所有玩家暂停下注阶段其他操作, 尤其被比方只应该处理"接受/弃牌", 不允许再主动点"看牌/加注/比牌"
				// 所以立刻刷新"看牌按钮" (pendingCompare 非空就隐藏)
				console.log('[SZMainDialog] GAME_COMPARE_INVITE_PUSH(418) 收到, hide lookCardsBtn. data=' + this._safeStringify(msg.data, 3));
				this.updateLookCardsButton();
				this.updateTrustButton();
			}
			else if(msg.type === SZProto.GAME_COMPARE_REPLY_PUSH) {
				// 比牌回复结果 (accept 或 target_abandon): 无论哪一种, pendingCompare 都已清空,
				// 且 accept=true 情况下服务端已经 markLookedAndPush(from/to chair),
				// 这里刷新按钮以显示/隐藏最新看牌按钮
				console.log('[SZMainDialog] GAME_COMPARE_REPLY_PUSH(419) 收到, refresh lookCardsBtn. data=' + this._safeStringify(msg.data, 3));
				this.updateLookCardsButton();
				this.updateTrustButton();
			}
			else if(msg.type === SZProto.GAME_SHOWDOWN_PUSH) {
				// 进入摊牌: 存活玩家全员亮牌, 所有客户端立刻隐藏"看牌/加注/比牌"按钮
				console.log('[SZMainDialog] GAME_SHOWDOWN_PUSH(408) 收到, 强制隐藏 lookCardsBtn. data=' + this._safeStringify({handCardsLen: Array.isArray(msg.data.handCards)? msg.data.handCards.length : '-', potsLen: Array.isArray(msg.data.pots)? msg.data.pots.length : '-'}, 3));
				this.updateLookCardsButton();
				this.updateTrustButton();
				// 遍历 SZCards 节点, 强制重刷"已看牌"水印 (GAME_LOOK_PUSH 已经分别广播, 这里双保险立即重刷避免状态滞后)
				try {
					if (typeof this._refreshAllCardsState === 'function') { this._refreshAllCardsState(); }
				} catch(e) { console.warn('[SZMainDialog] GAME_SHOWDOWN_PUSH _refreshAllCardsState err:', e); }
			}
			else if(msg.type === SZProto.GAME_END_PUSH) {
				// ========== 问题2: 正式总结算 409 已到 → 解除看门狗, 防止客户端兜底重复弹 ==========
				this._disarmFinalSettlementWatchdog();
				// ========== 防重复创建 guard (同步 Client 今日修复): 414/405 已先创建过 SZResult 时本分支直接 return ==========
				if (this._szFinalSettlementShown) { return; }
				this._szFinalSettlementShown = true;
				// ===== 修复: 闭牌阶段 - 先隐藏所有玩家手牌, 再弹出结算 =====
				this._hideAllCards();
				var selfEnd = this;
				selfEnd._runAfterCompareIfNeeded(function () {
					// ========== 修复"到 6/6 不弹 SZResult": ==========
					//   旧代码判断 msg.data.result.length > 0,
					//   但旧服务端传的是 *GameResult 结构体 (不是数组), length=undefined → false,
					//   走到 else selfEnd.enterHall() 把用户直接踢回大厅 → 永远看不到结算界面.
					//   新服务端传的是真正数组 []EndPlayerSummary, 这里必须用 Array.isArray + length 双保险.
					//   如果未来出现非数组但非空的其他兜底格式, 也允许弹 SZResult (内部容错) 而不是直接进入大厅.
					var haveResult = false;
					try {
						if (Array.isArray(msg.data.result)) {
							haveResult = (msg.data.result.length > 0);
						} else if (msg.data.result != null) {
							// 兼容未知格式: 只要有 result 对象就先尝试弹 SZResult
							haveResult = true;
						}
					} catch(_) { haveResult = false; }
					console.log('[SZMainDialog] GAME_END_PUSH received, haveResult=', haveResult,
						'isArray=', Array.isArray(msg.data.result),
						'len=', Array.isArray(msg.data.result) ? msg.data.result.length : 'N/A',
						'winMost=', selfEnd._safeStringify(msg.data.winMost, 3),
						'loseMost=', selfEnd._safeStringify(msg.data.loseMost, 3),
						'hasCreater=', !!(msg.data.creater && msg.data.creater.uid));
					if (haveResult) {
						msg.data.enterHall = selfEnd.enterHall.bind(selfEnd);
						Global.DialogManager.createDialog('Game/Sanzhang/SZResult', msg.data, function (dialog) {
							Global.DialogManager.removeLoadingCircle();
						});
					}
					else {
						// 兜底: 连玩家列表都空的异常总结算 → 直接回大厅, 不卡 UI
						selfEnd.enterHall();
					}
				}, 0.3);
			}
			else if(msg.type === SZProto.GAME_TURN_PUSH) {
				this.updateLookCardsButton();
				this.updateTrustButton();
				if (msg.data.curChairID == SZModel.getMyChairID()) {
					let userStatus = SZModel.getUserStatusByChairID(SZModel.getMyChairID());
					if ((userStatus&SZProto.userStatus.LOOK) == 0) {
						let men = SZModel.getGameRule().gameFrameType;
						// 注意: 此处不再直接操作 lookCardsButton.active, 因为 updateLookCardsButton() 已经统一处理
						// 保留这两个变量读取只是为了兼容旧代码结构的断点理解
						void men;
					}
				}
				else {
					// ========== 修复: cc.find 可能取不到 CuopaiNode (节点被提前销毁/时序问题),
					//            直接 .children 会抛 TypeError 且未被捕获, 中断后续消息处理 ==========
					try {
						var cuopaiNodeTurn = cc.find('CuopaiNode', this.node);
						if (cuopaiNodeTurn) {
							for (let node of cuopaiNodeTurn.children) {
								node.destroy();
							}
						} else {
							console.warn('[SZMainDialog] GAME_TURN_PUSH: CuopaiNode 未找到, 跳过清理');
						}
					} catch (e) {
						console.error('[SZMainDialog] GAME_TURN_PUSH 清理 CuopaiNode 异常:', e);
					}
				}
			}
			else if(msg.type === SZProto.GAME_TRUST_PUSH) {
				if (msg.data.chairID == SZModel.getMyChairID()) {
					cc.find('Tuoguan', this.node).active = msg.data.trust;
					this.updateTrustButton();
				}
			}
			else if(msg.type === SZProto.GAME_ABANDON_PUSH) {
				// 任何玩家弃牌都要重算按钮(例如比牌可选对象可能变化); 本人弃牌要全部隐藏
				this.updateLookCardsButton();
				this.updateTrustButton();
			}
			else if(msg.type === SZProto.GAME_COMPARE_PUSH) {
				this.updateLookCardsButton();
				this.updateTrustButton();
				// ========== 修复: 之前 JSON.stringify(msg.data) 在 try 外面, msg.data 含循环引用(房间内对象互指) 会抛 TypeError
				//            导致整个回调中断, 后续 fallback compare / SZCompare.compare 全部不执行 → 比牌界面永远不显示.
				//            现在改用 this._safeStringify, 失败也返回字符串不抛错.
				var szCompareRootSnap = 'NULL';
				try {
					if (this._szCompareRoot) {
						szCompareRootSnap = this._szCompareRoot.name + '(active=' + this._szCompareRoot.active + ')';
					}
				} catch(_) {}
				console.log('[SZMainDialog] GAME_COMPARE_PUSH(405) 收到. data=' + this._safeStringify(msg.data, 4)
					+ ' this._szCompareRoot=' + szCompareRootSnap);
				// ===== 修复: SZMainDialog 层兜底调用 SZCompare.compare() 打开比牌动画 =====
				// ===== 关键修复: 之前只找 SZCompareRoot, 漏掉了"场景已有 Compare"的根节点名 Compare =====
				try {
					var cmpRoot = this._szCompareRoot
						|| cc.find('SZCompareRoot', this.node)
						|| cc.find('Compare', this.node);
					var cmpRootInfo = 'NULL';
					try {
						if (cmpRoot) {
							cmpRootInfo = cmpRoot.name + '(active=' + cmpRoot.active + ',z=' + cmpRoot.zIndex + ',w=' + cmpRoot.width + ',h=' + cmpRoot.height + ',x=' + cmpRoot.x + ',y=' + cmpRoot.y + ')';
						}
					} catch(_) {}
					console.log('[SZMainDialog] GAME_COMPARE_PUSH cmpRoot=' + cmpRootInfo);
					var cmp = null;
					if (cmpRoot) {
						try { cmp = cmpRoot.getComponent(require('./SZCompare')); } catch(_) { cmp = null; }
						if (!cmp) { try { cmp = cmpRoot.getComponent('SZCompare'); } catch(_) { cmp = null; } }
						// ========== 应急兜底: 根节点 cmpRoot 存在, 但组件挂载失败 (可能 gameInit TypeError 打断 ensureSZCompareNode 时 addComponent 失败)
						//            就立刻 addComponent(require('./SZCompare')) 再取一次, 保证消息能收到.
						if (!cmp) {
							console.warn('[SZMainDialog] GAME_COMPARE_PUSH cmpRoot 存在但 SZCompare 组件未挂载 → 应急动态 addComponent');
							try {
								cmpRoot.addComponent(require('./SZCompare'));
								try { cmp = cmpRoot.getComponent(require('./SZCompare')); } catch(_) { cmp = null; }
								if (!cmp) { try { cmp = cmpRoot.getComponent('SZCompare'); } catch(_) { cmp = null; } }
								console.log('[SZMainDialog] GAME_COMPARE_PUSH 应急 addComponent 后 cmp=' + (cmp ? 'OK' : 'NULL'));
							} catch (addComponentErr) {
								console.error('[SZMainDialog] GAME_COMPARE_PUSH 应急 addComponent 失败:', addComponentErr);
							}
						}
					}
					console.log('[SZMainDialog] GAME_COMPARE_PUSH cmp=' + (cmp ? 'OK(compare=' + (typeof cmp.compare) + ')' : 'NULL') + ' has msg.data=' + (!!msg.data));
					if (cmp && typeof cmp.compare === 'function' && msg.data) {
						// ========== 双保险 (问题1): SZCompare.messageCallbackHandler 自己也会收到同一条
						//            GAME_COMPARE_PUSH 并触发 compare(), 这里兜底调用前先检查是否已在显示中,
						//            避免同一帧双重触发导致动画/坐标叠加 ==========
						var cmpAlreadyShowing = false;
						try { cmpAlreadyShowing = (typeof cmp.isCompareShowing === 'function') && cmp.isCompareShowing(); } catch(_) { cmpAlreadyShowing = false; }
						if (cmpAlreadyShowing) {
							console.log('[SZMainDialog] GAME_COMPARE_PUSH SZCompare 已在显示中 → 跳过兜底 compare() (防双重触发)');
						} else {
						try {
							var f = Number(msg.data.fromChairID);
							var t = Number(msg.data.toChairID);
							var l = Number(msg.data.loseChairID);
							console.log('[SZMainDialog] GAME_COMPARE_PUSH 兜底调用 SZCompare.compare(' + f + ',' + t + ',' + l + ')');
							cmp.compare(f, t, l);
							console.log('[SZMainDialog] GAME_COMPARE_PUSH 兜底调用 SZCompare.compare() 执行成功');
						} catch (innerE) {
							console.error('[SZMainDialog] GAME_COMPARE_PUSH cmp.compare threw:', innerE);
						}
						}
					} else {
						// 二级兜底: 如果整个 SZCompare 组件都没拿到, 至少用 alert/tip 提示 + 强制刷新所有牌面正面(让玩家能看到比牌结果牌型)
						console.warn('[SZMainDialog] GAME_COMPARE_PUSH 没有可用 SZCompare 组件, 降级: 只弹 Tip + 刷新 SZCards 状态');
						try {
							var ff = msg.data ? Number(msg.data.fromChairID) : '?';
							var tt = msg.data ? Number(msg.data.toChairID) : '?';
							var ll = msg.data ? Number(msg.data.loseChairID) : '?';
							Global.DialogManager.addTipDialog('比牌结果: ' + ff + ' vs ' + tt + ', 输方=' + ll);
						} catch(_) {}
						try { if (typeof this._forceAllCardsFaceDownToShowdown === 'function') this._forceAllCardsFaceDownToShowdown(); } catch(_) {}
					}
				} catch (e) {
					console.error('[SZMainDialog] GAME_COMPARE_PUSH fallback compare err:', e, 'msg type=', typeof msg, 'has data=', !!(msg && msg.data));
				}
				// ===== 修复: 比牌完成后强制刷新所有 SZCards 的 state 显示 =====
				// 确保"比牌失败"状态图片能及时显示在失败者的头像旁
				try { this._refreshAllCardsState && this._refreshAllCardsState(); } catch(e) { console.warn('[SZMainDialog] GAME_COMPARE_PUSH _refreshAllCardsState err:', e); }
			}
			else if(msg.type === SZProto.GAME_REVIEW_PUSH) {
				// ====== 修复"比牌看不清" ======
				// 复盘 SZReview 也是全屏弹窗, 如果比牌动画还没结束就立刻弹出, 也会直接盖住比牌过程.
				// 处理同上: 如果还在比牌就先等, 比牌关了再弹.
				var selfReview = this;
				selfReview._runAfterCompareIfNeeded(function () {
					if (msg.data.list.length != 0) {
						Global.DialogManager.createDialog('Game/Sanzhang/SZReview', msg.data);
					}
					else {
						Global.DialogManager.addTipDialog('没有数据');
					}
				}, 0.2);
			}
			else if(msg.type === SZProto.GAME_RESULT_PUSH) {
				// ========== 关键修复: "局数打满后不弹结算弹窗也不退房" 根因 ==========
				//   cc.find('CuopaiNode', this.node) 之前没有判空/try-catch, 一旦此刻取不到该节点
				//   (节点被提前销毁/场景时序问题), .children 会抛出未被捕获的 TypeError,
				//   导致本分支在执行到下面 _armFinalSettlementWatchdog() 之前就整体中断退出——
				//   兜底总结算的看门狗永远不会被挂上, 玩家会卡死在牌桌画面(既无结算弹窗也不回大厅)。
				//   现在判空 + try/catch, 保证即使清理失败也不影响后续结算流程继续执行。
				try {
					var cuopaiNodeResult = cc.find('CuopaiNode', this.node);
					if (cuopaiNodeResult) {
						for (let node of cuopaiNodeResult.children) {
							node.destroy();
						}
					} else {
						console.warn('[SZMainDialog] GAME_RESULT_PUSH: CuopaiNode 未找到, 跳过清理');
					}
				} catch (e) {
					console.error('[SZMainDialog] GAME_RESULT_PUSH 清理 CuopaiNode 异常 (不阻断后续结算流程):', e);
				}
				// ===== 修复: 开牌阶段强制刷新所有 SZCards, 显示手牌正面和牌型 =====
				this._refreshAllCardsState();
				// ========== 问题2兜底: 已打满最大局数时, 最后一局单局结算已到但 409 总结算可能不来
				//            (服务端旧版本/推送丢失) → 启动总结算看门狗, 15s 内无 409/414/405 则客户端兜底弹 SZResult ==========
				try { this._armFinalSettlementWatchdog(); } catch(e) { console.warn('[SZMainDialog] arm final-settlement watchdog err:', e); }
			}
		}
		else if(router === 'ReConnectSuccess' || (router == 'GAME_EVENT' && msg == cc.game.EVENT_SHOW)) {
			var isInRoom = false;
			try { isInRoom = Global.UserModel.isInRoom(); } catch(_) {}
			if(isInRoom) {
				console.log('[SZMainDialog] ReConnectSuccess / SHOW: isInRoom=true, 尝试 joinRoomRequest 重进房间恢复场景');
				Global.API.hall.joinRoomRequest(SZModel.getRoomID(), function() {
					SZModel.setGameInited(false);
					roomAPI.roomMessageNotify(RoomProto.getUserReconnectNotifyData());
					roomAPI.roomMessageNotify(RoomProto.getRoomSceneInfoNotify());
				}, function () {
					// Global.DialogManager.destroyDialog('Game/Sanzhang/SZMainDialog');
					console.log('[SZMainDialog] ReConnectSuccess: joinRoomRequest FAIL (服务端拒绝/房间不存在) → enterHall 回大厅');
					this.enterHall();
				}.bind(this));
			} else {
				// Global.DialogManager.destroyDialog('Game/Sanzhang/SZMainDialog');
				console.log('[SZMainDialog] ReConnectSuccess / SHOW: isInRoom=false, 直接 enterHall 回大厅');
				this.enterHall();
			}
		}
		else if(router == 'UpdateGameBg') {
			this.updateBgSprite();
		}
		else if(router == 'SettingRequestExitGame') {
			// 通用设置弹窗(SettingDialog)里点"退出"确认后发来的请求 → 走和游戏内"退出游戏"按钮一样的真实退房逻辑
			this._leaveOrDismissRoom('SettingRequestExitGame', !!(msg && msg.skipConfirm));
		}
	},

	verifyZuobi: function (roomUserInfo) {
		if (!SZModel.getGameRule().fangzuobi) { return; } 
		if (roomUserInfo.chairID >= SZModel.getGameRule().chairCount) {
			return;
		}
		let add1 = null;
		// 坐标 JSON 现存于 userInfo.location (服务端 location 列); userInfo.address 是 0x 钱包地址, 不能用来取坐标
		try { add1 = JSON.parse(roomUserInfo.userInfo.location); } catch(e) {}
		if (!add1) {
			// Global.DialogManager.addPopDialog(`玩家${roomUserInfo.userInfo.nickname}定位未知！`, function() { });
			return;
		}
		for (let i = 0; i < SZModel.getChairCount(); ++i) {
			let user = SZModel.getUserByChairID(i);
			if (!user || user.chairID == roomUserInfo.chairID) { continue; }
			if (user.userInfo.lastLoginIP == roomUserInfo.userInfo.lastLoginIP) {
				Global.DialogManager.addPopDialog(`玩家${roomUserInfo.userInfo.nickname}与玩家${user.userInfo.nickname}IP地址相同！`, function() { });
			}
			let add2 = null;
			try { add2 = JSON.parse(user.userInfo.location); } catch(e) {}
			if (!add2) { continue; }
			let distance = Global.Utils.getDistance(add1.x, add1.y, add2.x, add2.y);
			if (distance < 0.1) {   
				Global.DialogManager.addPopDialog(`玩家${roomUserInfo.userInfo.nickname}与玩家${user.userInfo.nickname}距离过近！`, function() { }); 
			}   
		}
	},

	updateBgSprite: function () {
		let bgUrl = cc.sys.localStorage.getItem('gameBg');
		let title = (!bgUrl || bgUrl == 'gameBg1')? 'Game/Sanzhang/yingsanzhangdiwen':'Game/Sanzhang/yingsanzhangdiwen1';
		bgUrl = (!bgUrl || bgUrl == 'gameBg1')? 'Game/Common/beijinglan':'Game/Common/beijinglv';
		// ========== 防御性: 节点不存在 (预制体中未创建) 时跳过, 避免 "Cannot read getComponent of null" ==========
		var diwenNode = cc.find('background/diwen', this.node);
		if (diwenNode) {
			var diwenSprite = diwenNode.getComponent(cc.Sprite);
			if (diwenSprite) { Global.CCHelper.updateSpriteFrame(title, diwenSprite); }
		}
		var bgNode = cc.find('background', this.node);
		if (bgNode) {
			var bgSprite = bgNode.getComponent(cc.Sprite);
			if (bgSprite) { Global.CCHelper.updateSpriteFrame(bgUrl, bgSprite); }
		}
	},

	/*
	 * 显示玩家头像
	 */
	showHeadNode: function (chairID) {
		/* this.getHeadNodeByChairID(chairID).active = true; */
	},

	/*
	 * 隐藏玩家头像
	 */
	hideHeadNode: function (chairID) {
		/* this.getHeadNodeByChairID(chairID).active = true; */
		if(chairID === SZModel.getMyChairID()) {
			console.log('[SZMainDialog.hideHeadNode] 隐藏本人(chair=' + chairID + ') → 触发 enterHall 退出房间');
			this.enterHall();
			return;
		}
		// ========== 修复: 玩家离开房间后, 对应座位的 Head/Cards 必须立即 hideAll/active=false,
		//           避免闲家离场后庄家桌面上还残留他的头像牌背.
		try {
			if (Array.isArray(this.headNodeArray)) {
				for (let i = 0; i < this.headNodeArray.length; ++i) {
					let hn = this.headNodeArray[i];
					if (!hn || !hn.isValid) { continue; }
					let comp = hn.getComponent('SZHead');
					if (comp && typeof comp.getChairID === 'function' && comp.getChairID() == chairID) {
						if (typeof comp.hideAll === 'function') { comp.hideAll(); }
						else { hn.active = false; }
						break;
					}
				}
			}
			if (Array.isArray(this.cardsNodeArray)) {
				for (let i = 0; i < this.cardsNodeArray.length; ++i) {
					let cn = this.cardsNodeArray[i];
					if (!cn || !cn.isValid) { continue; }
					let comp = cn.getComponent('SZCards');
					if (!comp) { continue; }
					if (typeof comp.getChairID === 'function' && comp.getChairID() != chairID) { continue; }
					if (typeof comp.hideAll === 'function') { comp.hideAll(); }
					else { cn.active = false; }
					break;
				}
			}
		} catch (e) {
			console.error('[SZMainDialog.hideHeadNode] chair='+chairID+' err:', e);
		}
	},

	/*
	 * 根据chairid获取头像节点
	 * @param chairID 椅子id
	 */
	getHeadNodeByChairID: function (chairID) {
		for (let node of this.headNodeArray) {
			if (node.getComponent('SZHead').getChairID() == chairID) {
				return node;
			}
		}
		return null;
	},

	/*
	 * 根据chairid获取手牌节点
	 * @param chairID 椅子id
	 */
	getCardsNodeByChairID: function (chairID) {
		for (let node of this.cardsNodeArray) {
			if (node.getComponent('SZCards').getChairID() == chairID) {
				return node;
			}
		}
		return null;
	},

	/*
	 * 玩家准备推送
	 */
	userReadyPush: function (chairID) {
		if (chairID == SZModel.getMyChairID()) {
			this.readyButton.active = false;
		}
	},

	onReadyClick: function (event, param) {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		Global.NetworkManager.notify(RoomMessageRouter, RoomProto.userReadyNotify(true));
		this.readyButton.active = false;
	},

	onLookCards: function (event, param) {
		if (!SZModel.getGameInited()) { return; }
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gameLookCardsNotify());
		this.lookCardsButton.active = false;
	},

	onExitClick: function (event, param) {
		if (!SZModel.getGameInited()) {
			console.log('[SZMainDialog.onExitClick] 忽略: SZModel.gameInited=false');
			return;
		}
		Global.AudioManager.playCommonSoundClickButton();
		console.log('[SZMainDialog.onExitClick] param=' + this._safeStringify(param, 2));
		if (param != 'backhall') {
			this.onSwitchClick();
		}
		this._leaveOrDismissRoom('onExitClick backhall');
	},

	// ========== 抽出来的"返回大厅"决策逻辑 (原来写死在 onExitClick 的 'backhall' 分支里) ==========
	//   同时供两处调用:
	//   1) onExitClick(event, 'backhall') —— SZMainDialog 自身设置面板里的"退出游戏"按钮
	//   2) messageCallbackHandler 收到 'SettingRequestExitGame' —— 通用 SettingDialog 弹窗里的"退出"按钮
	//   (之前 SettingDialog 那边点确定只调用 cc.game.end(), 只是停引擎循环, 并不会真正离开房间回大厅,
	//    所以表现为"点确定/弹窗关了, 但游戏没退出")
	_leaveOrDismissRoom: function (logTag, skipConfirm) {
		if (!SZModel.getGameInited()) {
			console.log('[SZMainDialog.' + logTag + '] 忽略: SZModel.gameInited=false');
			return;
		}
		let user = SZModel.getUserByChairID(SZModel.getMyChairID());
		var gameStarted = !!SZModel.getGameStarted();
		var canLeave = !gameStarted || (!user) || ((user.userStatus&RoomProto.userStatusEnum.DISMISS) == 0) || (user && user.chairID >= SZModel.getChairCount());
		console.log('[SZMainDialog.' + logTag + '] gameStarted=' + gameStarted
			+ ' hasUser=' + !!user
			+ ' userStatus=' + (user ? user.userStatus : null)
			+ ' chairID=' + (user ? user.chairID : null)
			+ ' isDismissFlag=' + (user ? ((user.userStatus&RoomProto.userStatusEnum.DISMISS) != 0) : null)
			+ ' decision=' + (canLeave ? 'POP退出游戏确认 / 发 leaveNotify' : 'POP解散申请确认 / 发 askForDismiss'));
		// skipConfirm=true: 调用方(SettingDialog)已经弹过确认框, 这里不能再弹第二个。
		//   原因: 确认回调里紧接着再 addPopDialog, 新弹窗会被上一个弹窗自身的关闭流程一并销毁,
		//   表现就是"点确认只是关了弹窗, 什么都没发生"。所以直接执行动作。
		if (skipConfirm) {
			if (canLeave) {
				console.log('[SZMainDialog.' + logTag + '] skipConfirm → 直接发 UserLeaveRoomNotify');
				Global.NetworkManager.notify(RoomMessageRouter, RoomProto.userLeaveRoomNotify());
			} else {
				console.log('[SZMainDialog.' + logTag + '] skipConfirm → 直接发 askForDismiss(true)');
				Global.NetworkManager.notify(RoomMessageRouter, RoomProto.getAskForDismissNotifyData(true));
			}
			Global.DialogManager.addLoadingCircle();
			return;
		}
		if (canLeave) {
			Global.DialogManager.addPopDialog('确认解散房间?', function() {
				console.log('[SZMainDialog.' + logTag + '] 用户确认退出 → 发 UserLeaveRoomNotify + loading, 等待 USER_LEAVE_ROOM_PUSH 后自然进入 enterHall');
				Global.NetworkManager.notify(RoomMessageRouter, RoomProto.userLeaveRoomNotify());
				Global.DialogManager.addLoadingCircle();
			}, function() { console.log('[SZMainDialog.' + logTag + '] 用户取消"确认退出游戏"弹窗'); });
		}
		else {
			Global.DialogManager.addPopDialog('是否确定发出解散申请？', function() {
				console.log('[SZMainDialog.' + logTag + '] 用户确认申请解散房间 → 发 askForDismiss(true) + loading');
				Global.NetworkManager.notify(RoomMessageRouter, RoomProto.getAskForDismissNotifyData(true));
				Global.DialogManager.addLoadingCircle();
			}, function() { console.log('[SZMainDialog.' + logTag + '] 用户取消"申请解散"弹窗'); });
		}
	},

	/**
	 * 关闭解散投票弹窗 (Game/DismissNode)。
	 * 该弹窗由 ASK_FOR_DISMISS_PUSH 通过 DialogManager.createDialog 独立创建, 不是 SZMainDialog 的子节点,
	 * 销毁 SZMainDialog 不会连带销毁它, 所以在 405/414/退出房间 等收尾路径必须显式关闭。
	 */
	_closeDismissDialog: function (logTag) {
		try {
			if (!Global || !Global.DialogManager) { return; }
			var existed = (typeof Global.DialogManager.isDialogExit === 'function')
				? Global.DialogManager.isDialogExit('Game/DismissNode') : true;
			if (existed) {
				Global.DialogManager.destroyDialog('Game/DismissNode');
				console.log('[SZMainDialog._closeDismissDialog] 关闭解散弹窗 (' + (logTag || '') + ')');
			}
		} catch (e) {
			console.error('[SZMainDialog._closeDismissDialog] err:', e);
		}
	},

	onDestroy: function () {
		// 兜底: 主界面销毁时, 不允许解散弹窗残留在大厅上
		this._closeDismissDialog('onDestroy');
		SZModel.onDestroy();

		// ========== 问题2: 清理总结算看门狗定时器, 防销毁后空引用回调 ==========
		this._disarmFinalSettlementWatchdog();

		Global.MessageCallback.removeListener('RoomMessagePush', this);
		Global.MessageCallback.removeListener('GameMessagePush', this);
		Global.MessageCallback.removeListener('ReConnectSuccess', this);
        Global.MessageCallback.removeListener('GAME_EVENT', this);
        Global.MessageCallback.removeListener('UpdateGameBg', this);
        Global.MessageCallback.removeListener('SettingRequestExitGame', this);
	},

	enterHall: function () {
		// ========== 同步 Client 今日修复: 先重置 SZResult 双创建 guard ==========
		//   (退出当前房间回到大厅 / 再打一局, 下一游戏应该可重新弹总结算)
		try { this._szFinalSettlementShown = false; } catch(_) {}
		// 注意: 此处不能用 !SZModel.getGameInited() 做 return 守卫.
		// - USER_LEAVE_ROOM_PUSH 到来时, SZModel 可能已经调用 onDestroy() 或被其他逻辑改了 gameInited
		// - onExitClick 用户主动点返回大厅后, 也可能因顺序问题卡在 gameInited=false, 永远停留在 loading 圈
		//
		// ========== 闭环流程 (退出房间状态机) ==========
		//   1) 发送 UserLeaveRoomNotify (幂等: 服务端无此玩家记录也不会报错)
		//   2) 清理本地 SZModel 状态 (gameInited/roomID/房间用户数组 等)
		//   3) 主动清空 Global.UserModel.roomID (避免等服务端推送延迟)
		//   4) destroyDialog(SZMainDialog) 关闭游戏主界面
		//   5) isUnion? createDialog(UnionMainDialog) : createDialog(HallDialog)
		//   6) removeLoadingCircle
		// ========== 诊断日志 (退出链路追踪) ==========
		var beforeRoom = null, beforeIsInRoom = null;
		try { beforeRoom = (Global && Global.UserModel) ? (Global.UserModel.roomID || null) : null; } catch(_) { beforeRoom = null; }
		try { beforeIsInRoom = (Global && Global.UserModel && typeof Global.UserModel.isInRoom === 'function') ? Global.UserModel.isInRoom() : null; } catch(_) { beforeIsInRoom = null; }
		var beforeGameInited = null, beforeModelRoomID = null;
		try { beforeGameInited = (SZModel && typeof SZModel.getGameInited==='function') ? SZModel.getGameInited() : null; } catch(_) { beforeGameInited = null; }
		try { beforeModelRoomID = SZModel ? (SZModel.roomID || SZModel.getRoomID && SZModel.getRoomID() || null) : null; } catch(_) { beforeModelRoomID = null; }
		console.log('[SZMainDialog.enterHall] ⚡ ENTER (返回大厅闭环开始)'
			+ ' | UserModel.roomID=' + this._safeStringify(beforeRoom, 2) + ' isInRoom=' + this._safeStringify(beforeIsInRoom, 2)
			+ ' | SZModel.gameInited=' + this._safeStringify(beforeGameInited, 2) + ' SZModel.roomID=' + this._safeStringify(beforeModelRoomID, 2));

		let isUnionCreate = false;
		var roomCreatorInfo = null;
		var needSendLeaveNotify = false;
		try {
			roomCreatorInfo = SZModel && SZModel.getRoomCreator && SZModel.getRoomCreator();
			isUnionCreate = !!(roomCreatorInfo && roomCreatorInfo.creatorType == Global.Enum.roomCreatorType.UNION_CREATE);
			// ========== 修复"返回大厅但服务端仍残留 r.users 记录 / UserModel.roomID 未清空导致 checkJoinRoom 命中旧房间":
			//   原条件: 仅 SZModel.getGameInited()=true 才发 leaveNotify.
			//   问题: 如果已经有 USER_LEAVE_ROOM_PUSH / ROOM_DISMISS_PUSH / GAME_END_PUSH 回调先调用了其他清理
			//         把 gameInited 改成 false, 但 Global.UserModel.roomID 仍非空 / isInRoom() 仍 true,
			//         就会漏发 leaveNotify → 服务端仍残留 → 下次进大厅按钮仍"在房间中"不能加新房间.
			//   修复: 只要 3 种迹象有任一 ("仍在游戏中" OR "模型认为在房间") 就发送 leaveNotify 幂等对齐:
			var signGameInited = !!(SZModel && typeof SZModel.getGameInited === 'function' && SZModel.getGameInited());
			var signUserIsIn  = !!(Global && Global.UserModel && typeof Global.UserModel.isInRoom === 'function' && Global.UserModel.isInRoom());
			var signHasRoomID = false;
			try {
				var szRid = SZModel ? (SZModel.roomID || (SZModel.getRoomID && SZModel.getRoomID()) || '') : '';
				var umRid = (Global && Global.UserModel) ? (Global.UserModel.roomID || '') : '';
				signHasRoomID = !!(szRid && szRid.length > 0) || !!(umRid && umRid.length > 0);
			} catch(_) { signHasRoomID = false; }
			needSendLeaveNotify = signGameInited || signUserIsIn || signHasRoomID;
			console.log('[SZMainDialog.enterHall] needSendLeaveNotify=' + needSendLeaveNotify
				+ ' (signs: gameInited=' + signGameInited + ' UserModel.isInRoom=' + signUserIsIn + ' hasRoomID=' + signHasRoomID + ')'
				+ ' isUnionCreate=' + isUnionCreate + ' unionID=' + ((roomCreatorInfo && roomCreatorInfo.unionID) || null));
		} catch(e) {
			console.warn('[SZMainDialog.enterHall] 解析退出条件异常 (安全降级仍需继续清理):', e);
		}
		// 先移除 loading 圈, 防止 destroy 自身失败后界面继续卡死
		Global.DialogManager.removeLoadingCircle();
		if (needSendLeaveNotify) {
			var notifySent = false;
			var notifyPath = null;
			try {
				if (typeof roomAPI !== 'undefined' && roomAPI && roomAPI.roomMessageNotify && typeof RoomProto !== 'undefined' && RoomProto.userLeaveRoomNotify) {
					roomAPI.roomMessageNotify(RoomProto.userLeaveRoomNotify());
					notifySent = true; notifyPath = 'roomAPI';
				} else if (typeof RoomAPI !== 'undefined' && RoomAPI && RoomAPI.roomMessageNotify && typeof RoomProto !== 'undefined' && RoomProto.userLeaveRoomNotify) {
					RoomAPI.roomMessageNotify(RoomProto.userLeaveRoomNotify());
					notifySent = true; notifyPath = 'RoomAPI';
				} else if (typeof Global.NetworkManager !== 'undefined' && Global.NetworkManager && Global.NetworkManager.notify && typeof RoomMessageRouter !== 'undefined' && typeof RoomProto !== 'undefined' && RoomProto.userLeaveRoomNotify) {
					Global.NetworkManager.notify(RoomMessageRouter, RoomProto.userLeaveRoomNotify());
					notifySent = true; notifyPath = 'NetworkManager';
				} else {
					notifySent = false; notifyPath = 'NO_AVAILABLE_NOTIFIER';
				}
			} catch (leaveNotifyErr) {
				console.error('[SZMainDialog.enterHall] send leave notify err:', leaveNotifyErr);
				notifySent = false; notifyPath = 'EXCEPTION:' + String(leaveNotifyErr && leaveNotifyErr.message || leaveNotifyErr);
			}
			console.log('[SZMainDialog.enterHall] → UserLeaveRoomNotify 发送结果: sent=' + notifySent + ' via=' + notifyPath
				+ ' (幂等: 即使服务端已销毁房间也不报错, 最多只清本地状态)');
		} else {
			console.log('[SZMainDialog.enterHall] → 跳过 UserLeaveRoomNotify (3 个迹象均为 false)');
		}

		// ========== 清理本地残留状态: 防止切到 HallDialog 之后 checkJoinRoom 因 roomUserModel.roomID 还被服务端延迟更新,
		//           或 SZModel.gameInited 仍为 true 导致其他组件逻辑误判.
		var cleanLocalState = 'unknown';
		try {
			if (SZModel && typeof SZModel.clear === 'function') {
				SZModel.clear();
				cleanLocalState = 'SZModel.clear()';
			} else if (SZModel) {
				SZModel.gameInited = false;
				SZModel.roomUserInfoArr = [];
				SZModel.roomID = '';
				cleanLocalState = 'SZModel 手动重置字段';
			} else {
				cleanLocalState = 'SZModel null (无需清理)';
			}
			if (Global && Global.UserModel) {
				// 注意: 这里不立刻清 UserModel.roomID, 要等 destroyDialog 之后才清,
				//       避免在 destroyDialog 过程中有组件触发 isInRoom 检查, 误判为"在房间外"并提前做 joinRoom 等动作.
				//       (等销毁+大厅创建的原子步骤最后才统一清 roomID)
			}
		} catch (cleanErr) {
			console.error('[SZMainDialog.enterHall] local state clean err:', cleanErr);
			cleanLocalState = 'CLEAN-EXCEPTION: ' + String(cleanErr && cleanErr.message || cleanErr);
		}
		console.log('[SZMainDialog.enterHall] → 清理本地状态: ' + cleanLocalState);

		// ========== 修复"返回大厅后, 总结算弹窗(SZResult)/牌面回顾(SZReview)没有关闭":
		//   根因: enterHall() 之前只 destroyDialog('Game/Sanzhang/SZMainDialog') 自己,
		//         从未清理游戏过程中可能仍开着的 SZResult(总结算) / SZReview(牌面回顾) 这两个全屏弹窗
		//         (它们是通过 Global.DialogManager.createDialog 独立创建的, 不是 SZMainDialog 的子节点,
		//          销毁 SZMainDialog 并不会连带销毁它们), 导致这两个弹窗残留悬浮在新打开的大厅界面之上。
		//   修复: 在销毁 SZMainDialog 之前, 统一尝试销毁这两个弹窗 (存在才销毁, 全程 try/catch 兜底,
		//         避免其中任一异常打断整个 enterHall 闭环)。
		var extraDialogsToClose = ['Game/DismissNode', 'Game/Sanzhang/SZResult', 'Game/Sanzhang/SZReview'];
		for (var _i = 0; _i < extraDialogsToClose.length; _i++) {
			var _dlgPath = extraDialogsToClose[_i];
			try {
				var _dlgExisted = (Global && Global.DialogManager && typeof Global.DialogManager.isDialogExit === 'function')
					? Global.DialogManager.isDialogExit(_dlgPath) : null;
				if (_dlgExisted === false) {
					console.log('[SZMainDialog.enterHall] → destroyDialog(' + _dlgPath + ') 跳过 (isDialogExit=false, 未创建)');
					continue;
				}
				Global.DialogManager.destroyDialog(_dlgPath);
				console.log('[SZMainDialog.enterHall] → destroyDialog(' + _dlgPath + ') 已调用 (isDialogExit=' + _dlgExisted + ')');
			} catch (extraDlgErr) {
				console.error('[SZMainDialog.enterHall] destroyDialog(' + _dlgPath + ') err:', extraDlgErr);
			}
		}

		// ========== 关闭游戏主界面 ==========
		var destroyResult = 'skipped';
		try {
			if (Global && Global.DialogManager && typeof Global.DialogManager.isDialogExit === 'function') {
				var existed = Global.DialogManager.isDialogExit('Game/Sanzhang/SZMainDialog');
				console.log('[SZMainDialog.enterHall] → destroyDialog(SZMainDialog): isDialogExit=' + existed);
			}
			Global.DialogManager.destroyDialog('Game/Sanzhang/SZMainDialog');
			destroyResult = 'called';
		} catch(e) {
			destroyResult = 'EXCEPTION: ' + String(e && e.message || e);
			console.error('[SZMainDialog.enterHall] destroyDialog(SZMainDialog) err:', e);
		}
		console.log('[SZMainDialog.enterHall] → 销毁 SZMainDialog: result=' + destroyResult);

		// ========== 关键修复: 主动清空 Global.UserModel.roomID, 不再等服务端 UpdateUserInfoPush("") 延迟覆盖 ==========
		//   服务端正常流程会推送 UpdateUserInfoPush("") 把 roomID 清空, 但有 4 种情况可能收不到或延迟:
		//     (1) leaveNotify 推送服务端但 NATS 路由延迟/掉线
		//     (2) 房间已销毁且服务端幂等分支只回 Push, 但客户端网络抖动暂时丢包
		//     (3) isUnionCreate 且 UnionMainDialog 打开时 roomID 仍残留, 联盟侧 UI 判断错乱
		//     (4) enterHall() 被 USER_LEAVE_ROOM_PUSH(自己) 触发, 服务端先删了记录但 Push 顺序在后面
		//   销毁主界面后才清, 避免中间时序问题 (destroyDialog 会触发组件 onDestroy, 内部可能还检查房间)
		var userModelRoomIDAfter = 'N/A';
		try {
			if (Global && Global.UserModel) {
				try { Global.UserModel.roomID = ''; } catch(_) {}
				try { userModelRoomIDAfter = Global.UserModel.roomID || ''; } catch(_) { userModelRoomIDAfter = 'READ-ERR'; }
			}
		} catch(_) { userModelRoomIDAfter = 'ERROR'; }
		console.log('[SZMainDialog.enterHall] → 主动清空 Global.UserModel.roomID → result=' + this._safeStringify(userModelRoomIDAfter, 2));

		// ========== 打开大厅 / 联盟主界面 ==========
		var openTarget = null;
		if (isUnionCreate) {
			var unionID = null;
			try { unionID = roomCreatorInfo && roomCreatorInfo.unionID; } catch(e) { unionID = null; }
			openTarget = 'UnionMainDialog(unionID=' + this._safeStringify(unionID, 2) + ')';
			console.log('[SZMainDialog.enterHall] → createDialog UI/Union/UnionMain/UnionMainDialog with unionID=' + this._safeStringify(unionID, 2));
			try {
				Global.DialogManager.createDialog("UI/Union/UnionMain/UnionMainDialog", {unionID: unionID}, function () {
					console.log('[SZMainDialog.enterHall] ✅ UnionMainDialog 创建成功 (回调)');
					Global.DialogManager.removeLoadingCircle();
				});
			} catch (unionErr) {
				console.error('[SZMainDialog.enterHall] createDialog UnionMainDialog 异常, 降级到普通 HallDialog:', unionErr);
				// 联盟降级: 联盟打不开也别卡在游戏场景, 兜底开普通大厅
				try {
					Global.DialogManager.createDialog('UI/Hall/HallDialog', null, function () {
						console.log('[SZMainDialog.enterHall] ✅ (联盟降级) HallDialog 创建成功');
						Global.DialogManager.removeLoadingCircle();
					});
				} catch (e2) { console.error('[SZMainDialog.enterHall] (联盟降级) HallDialog 也异常:', e2); }
			}
		}
		else {
			openTarget = 'HallDialog';
			console.log('[SZMainDialog.enterHall] → createDialog UI/Hall/HallDialog');
			try {
				Global.DialogManager.createDialog('UI/Hall/HallDialog', null, function () {
					console.log('[SZMainDialog.enterHall] ✅ HallDialog 创建成功 (回调)');
					Global.DialogManager.removeLoadingCircle();
				});
			} catch (hallErr) {
				console.error('[SZMainDialog.enterHall] createDialog HallDialog 异常:', hallErr);
			}
		}
		// 最后一条日志, 便于和 SZResult.back "BACK-BTN 流程完毕" 串起来
		console.log('[SZMainDialog.enterHall] ⭐ DONE (返回大厅闭环结束, 异步创建大厅仍在运行)'
			+ ' | openTarget=' + openTarget
			+ ' | UserModel.roomID=' + this._safeStringify(userModelRoomIDAfter, 2)
			+ ' | SZMainDialog.destroyDialog=' + destroyResult);
	},

	onSwitchClick: function () {
		if (!SZModel.getGameInited()) { 
			console.log('!SZModel.getGameInited() return',SZModel.getGameInited() )
			return;
		 }
		Global.AudioManager.playCommonSoundClickButton();
		// ========== 防御性: 预制体中未创建 Setting 相关节点时跳过 ==========
		let dismissBtnNode = cc.find('Setting/bg/DismissButton/Sprite', this.node);
		let sprite = dismissBtnNode ? dismissBtnNode.getComponent(cc.Sprite) : null;
		if (sprite) {
			let user = SZModel.getUserByChairID(SZModel.getMyChairID());
			if (!SZModel.getGameStarted() || !user || (user.userStatus&RoomProto.userStatusEnum.DISMISS) == 0 || user.chairID >= SZModel.getChairCount()) {
				Global.CCHelper.updateSpriteFrame('Game/Glob/leaveroom', sprite);
			}
			else {
				Global.CCHelper.updateSpriteFrame('Game/Glob/dismiss', sprite);
			}
		}

		let bg = cc.find('Setting/bg', this.node);
		let url = 'Game/Glob/button1';
		let node = cc.find('Setting/Button/Background', this.node);
		if (!bg) { return; }
		if (!bg.active) {
			url = 'Game/Glob/button2';
			bg.active = true;
			var bgSprite = node ? node.getComponent(cc.Sprite) : null;
			if (bgSprite) { Global.CCHelper.updateSpriteFrame(url, bgSprite); }
		}
		else {
			var bgSprite2 = node ? node.getComponent(cc.Sprite) : null;
			if (bgSprite2) { Global.CCHelper.updateSpriteFrame(url, bgSprite2); }
			bg.active = false;
		}
	},

	onSettingClick: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		Global.DialogManager.createDialog("UI/Setting/SettingDialog");
		this.onSwitchClick();
	},

	onRuleClick: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		let node = cc.find('Sprite/bg1/RuleButton', this.node);
		// ========== 防御性: 预制体中未创建 RuleButton 节点时跳过 ==========
		if (!node) {
			Global.DialogManager.createDialog('Game/RuleNode', this.getRule());
			return;
		}
		if (node.lastClick && Date.now()-node.lastClick < 500) { /* 防止重复点击 */ 
			return;
		}
		node.lastClick = Date.now();
		Global.DialogManager.createDialog('Game/RuleNode', this.getRule());
	},

	getRule: function () {
		let gameRule = SZModel.getGameRule();
		let rule = {
			'轮数：': ['', '10轮', '15轮', '20轮'][gameRule.roundType],
			'玩法：': ['不闷', '闷一轮', '闷二轮', '闷三轮'][gameRule.gameFrameType],
			'高级：': (gameRule.cuopai? '允许搓牌':'') + (gameRule.canTrust? ' 允许托管':'') + (gameRule.canEnter? ' 中途进人':'') + (gameRule.canWatch? ' 允许观战':''),
		};
		if (rule['高级：'].length == 0) {
			rule['高级：'] = '无';
		}
		return rule;
	},

	onTrustClick: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gameTrushNotify(true));
	},

	onCancelTuoguan: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gameTrushNotify(false));
	},

	onCopyRoomID: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		let str = '拼三张---房间号：' + SZModel.getRoomID() + ' ';
		let rule = this.getRule();
		for (let key in rule) {
			str += key + rule[key] + ' ';
		}
		console.log(str);
		Global.PlatformHelper.copyText(str);
	},

	onInviteFriend: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		// 邀请好友: 在原生平台调用微信分享, 在 Web 平台回退到复制邀请文案
		let roomID = SZModel.getRoomID();
		let description = '拼三张---房间号：' + roomID + '，快加入我一起游戏吧！';
		let url = Global.ConfigModel.downloadUrl || (Global.Constant.gateServerAddress + '/download');
		let title = '拼三张';
		let imgPath = Global.ConfigModel.iconUrl || (Global.Constant.gateServerAddress + '/icon.png');
		if (cc.sys.isNative) {
			Global.PlatformHelper.wxShareUrl(url, imgPath, title, description, 0);
		} else {
			Global.PlatformHelper.copyText(description);
			Global.DialogManager.addTipDialog('邀请信息已复制到剪贴板，快去粘贴给好友吧！');
		}
	},

	onReview: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		Global.NetworkManager.notify(GameMessageRouter, SZProto.gameReviewNotify());
	},

	onChat: function(fromChairID, toChairID, msg) {
		if (!SZModel.getGameInited()) { return; }
		if (fromChairID == toChairID) {
			let url = 'Chat/vipEmoj/bailaoye/';
			let audio = 'Chat/ChatAnimSound/bailaoye_nan';
			let begin = 1, end = 11;
			if (msg == 22) {
				url = 'Chat/vipEmoj/caishen/';
				audio = 'Chat/ChatAnimSound/caishen_nan';
				begin = 1; end = 22;
			}
			else if (msg == 23) {
				url = 'Chat/vipEmoj/dajidali/';
				audio = 'Chat/ChatAnimSound/dajidali_nan';
				begin = 1; end = 23;
			}
			else if (msg == 24) {
				url = 'Chat/vipEmoj/haoqiyo/';
				audio = 'Chat/ChatAnimSound/haoqiyo_nan';
				begin = 1; end = 12;
			}
			else if (msg == 25) {
				url = 'Chat/vipEmoj/shengqile/';
				audio = 'Chat/ChatAnimSound/shengqile_nan';
				begin = 1; end = 8;
			}
			Global.AudioManager.playSound(audio);

			let node = new cc.Node();
			let sprite = node.addComponent(cc.Sprite);
			let animation = node.addComponent(cc.Animation);
			let urls = [];
			for (let i = begin; i <= end; ++i) {
				urls.push(url+i);
			}
			cc.loader.loadResArray(urls, cc.SpriteFrame, (err, frames) => {
				if (err) {
					console.log(urls, 'load error');
					return;
				}
				let clip = cc.AnimationClip.createWithSpriteFrames(frames, frames.length);
				clip.name = 'emotion';
				clip.speed = 0.5;
				animation.addClip(clip);
				animation.play('emotion');
				node.parent = this.node;
				node.runAction(cc.sequence(
					cc.delayTime(clip.duration+1),
					cc.removeSelf()
				));
			});
		}
		else {
			let node = cc.instantiate(this.chatAnim);
			node.parent = this.node;
			let logic = node.getComponent('ChatAnimal');
			logic.playAnimal(msg);
			let startPos = this.getHeadNodeByChairID(fromChairID).getPosition();
			let endPos = this.getHeadNodeByChairID(toChairID).getPosition();
			node.setPosition(startPos);
			node.runAction(cc.moveTo(0.5, endPos));
		}
	},

	onVoice: function () {
		if (!SZModel.getGameInited()) { return; }
		Global.AudioManager.playCommonSoundClickButton();
		console.log('onVoice');
	},

	onRefrush: function (event) {
		if(!SZModel.getGameInited()) { return; }
		if (event.target.lastClick && Date.now()-event.target.lastClick < 10*1000) {
			Global.DialogManager.addTipDialog('请勿频繁操作');
			return;
		}
		Global.DialogManager.addTipDialog('刷新界面可以修复游戏显示问题');
		event.target.lastClick = Date.now();
		Global.AudioManager.playCommonSoundClickButton();
		console.clash("sanzhang-onRefrush", SZModel.getRoomData());
		this.messageCallbackHandler('ReConnectSuccess');
	},

	setHeadAndCard: function () {
		let chairCount = SZModel.getGameRule().maxPlayerCount;
		let headPosArray = [cc.v2(-586, -293), cc.v2(606, -40), cc.v2(561, 141), cc.v2(199, 261), cc.v2(-37, 303), cc.v2(-261, 262), cc.v2(-568, 141), cc.v2(-605, -37)];
		let cardPosArray = [cc.v2(41, -276), cc.v2(416, -88), cc.v2(373, 92), cc.v2(166, 112), cc.v2(-42, 154), cc.v2(-275, 116), cc.v2(-470, 92), cc.v2(-508, -85)];
		let choosedArray = [1, 2, 3, 4, 5, 6, 7, 8];
		if (chairCount == 6) {
			headPosArray = [cc.v2(-586, -293), cc.v2(606, -14), cc.v2(310, 248), cc.v2(-37, 303), cc.v2(-359, 249), cc.v2(-605, -11)];
			cardPosArray = [cc.v2(41, -276), cc.v2(416, -62), cc.v2(277, 99), cc.v2(-42, 154), cc.v2(-355, 103), cc.v2(-508, -59)];
			choosedArray = [1, 2, 4, 5, 6, 8];
		}
		else if (chairCount == 10) {
			headPosArray = [cc.v2(-586, -293), cc.v2(606, -99), cc.v2(606, 29), cc.v2(561, 161), cc.v2(199, 261), cc.v2(-37, 303), cc.v2(-261, 262), cc.v2(-568, 165), cc.v2(-605, 32), cc.v2(-605, -100)];
			cardPosArray = [cc.v2(41, -276), cc.v2(416, -147), cc.v2(416, -19), cc.v2(373, 112), cc.v2(166, 112), cc.v2(-42, 154), cc.v2(-257, 116), cc.v2(-470, 116), cc.v2(-508, -16), cc.v2(-508, -148)];
			choosedArray = [1, 9, 2, 3, 4, 5, 6, 7, 8, 10];
		}
		headPosArray = this.fitIphone(headPosArray);
		cardPosArray = this.fitIphone(cardPosArray);
		for (let i = 0; i < chairCount; ++i) {
			// ========== 修复"房间内信息点击没有反应"配套修复 ==========
			//   单个座位(headNode/cardsNode 缺失、缺组件等)出错不该拖垮整个循环,
			//   否则后面座位的 addHeadClickEvent 都不会被执行到, 表现为点头像没反应.
			try {
				let headNode = this.node.getChildByName('Head'+choosedArray[i]);
				let cardsNode = this.node.getChildByName('Cards'+choosedArray[i]);
				if (i > 0) {
					headNode.setPosition(headPosArray[i]);
					cardsNode.setPosition(cardPosArray[i]);
				}
				this.headNodeArray.push(headNode);
				headNode.getComponent('SZHead').setIndex(i);
				this.addHeadClickEvent(headNode.getChildByName('msgbg'));
				this.cardsNodeArray.push(cardsNode);
				cardsNode.getComponent('SZCards').setIndex(i);
			} catch (e) {
				console.error('[SZMainDialog.setHeadAndCard] 座位' + i + '(chair=' + choosedArray[i] + ') 初始化失败', e);
			}
		}
		for (let i = 1; i <= 10; ++i) {
			if (choosedArray.indexOf(i) == -1) {
				let headNode = this.node.getChildByName('Head'+i);
				let cardsNode = this.node.getChildByName('Cards'+i);
				if (headNode) { headNode.destroy(); }
				if (cardsNode) { cardsNode.destroy(); }
			}
		}
	},

	// 苹果iphonex位置特殊处理
	fitIphone: function (array) {
		let designWidth = 1920;
		let designHeight = 1080;
		let visibleWidth = cc.visibleRect.width;
		let visibleHeight = cc.visibleRect.height;
		if (cc.visibleRect.width/cc.visibleRect.height > 1.8) {
			if (array.length == 6) {
				array[0] = cc.v2(-visibleWidth/2+array[0].x+designWidth/2, -visibleHeight/2+array[0].y+designHeight/2); // 左下 
				array[1] = cc.v2(visibleWidth/2-designWidth/2+array[1].x, array[1].y); // 右 
				array[2] = cc.v2(visibleWidth/2-designWidth/2+array[2].x, visibleHeight/2-designHeight/2+array[2].y); // 右上 
				array[3] = cc.v2(array[3].x, visibleHeight/2-designHeight/2+array[3].y); // 上 
				array[4] = cc.v2(-visibleWidth/2+array[4].x+designWidth/2, visibleHeight/2-designHeight/2+array[4].y); // 左上 
				array[5] = cc.v2(-visibleWidth/2+array[5].x+designWidth/2, array[5].y); // 左 
			}
			else if(array.length == 8) {
				array[0] = cc.v2(-visibleWidth/2+array[0].x+designWidth/2, -visibleHeight/2+array[0].y+designHeight/2); // 左下 
				array[1] = cc.v2(visibleWidth/2-designWidth/2+array[1].x, -visibleHeight/2+array[1].y+designHeight/2); // 右下
				array[2] = cc.v2(visibleWidth/2-designWidth/2+array[2].x, visibleHeight/2-designHeight/2+array[2].y); // 右上 
				array[3] = cc.v2(visibleWidth/2-designWidth/2+array[3].x, visibleHeight/2-designHeight/2+array[3].y); // 右上 
				array[4] = cc.v2(array[4].x, visibleHeight/2-designHeight/2+array[4].y); // 上 
				array[5] = cc.v2(-visibleWidth/2+array[5].x+designWidth/2, visibleHeight/2-designHeight/2+array[5].y); // 左上 
				array[6] = cc.v2(-visibleWidth/2+array[6].x+designWidth/2, visibleHeight/2-designHeight/2+array[6].y); // 左上 
				array[7] = cc.v2(-visibleWidth/2+array[7].x+designWidth/2, -visibleHeight/2+array[7].y+designHeight/2); // 左下
			}
			else if(array.length == 10) {
				array[0] = cc.v2(-visibleWidth/2+array[0].x+designWidth/2, -visibleHeight/2+array[0].y+designHeight/2); // 左下 
				array[1] = cc.v2(visibleWidth/2-designWidth/2+array[1].x, -visibleHeight/2+array[1].y+designHeight/2); // 右下
				array[2] = cc.v2(visibleWidth/2-designWidth/2+array[2].x, visibleHeight/2-designHeight/2+array[2].y); // 右上 
				array[3] = cc.v2(visibleWidth/2-designWidth/2+array[3].x, visibleHeight/2-designHeight/2+array[3].y); // 右上 
				array[4] = cc.v2(visibleWidth/2-designWidth/2+array[4].x, visibleHeight/2-designHeight/2+array[4].y); // 右上 
				array[5] = cc.v2(array[5].x, visibleHeight/2-designHeight/2+array[5].y); // 上 
				array[6] = cc.v2(-visibleWidth/2+array[6].x+designWidth/2, visibleHeight/2-designHeight/2+array[6].y); // 左上 
				array[7] = cc.v2(-visibleWidth/2+array[7].x+designWidth/2, visibleHeight/2-designHeight/2+array[7].y); // 左上 
				array[8] = cc.v2(-visibleWidth/2+array[8].x+designWidth/2, visibleHeight/2-designHeight/2+array[8].y); // 左上 
				array[9] = cc.v2(-visibleWidth/2+array[9].x+designWidth/2, -visibleHeight/2+array[9].y+designHeight/2); // 左下
			}
		}
		return array;
	},
});

