var SZModel           = require('./SZModel');
var SZProto           = require('./SZProto');
var RoomProto         = require('../../API/RoomProto');
var HallApi           = require('../../API/HallAPI');
var RoomAPI           = require('../../API/RoomAPI');
var RoomMessageRouter = 'game.gameHandler.roomMessageNotify';
var GameMessageRouter = 'game.gameHandler.gameMessageNotify';

cc.Class({
	extends: cc.Component,
	properties: {
		textPanle:cc.Node, // 
		textContent:cc.Node 
	},

	onLoad: function () {
		this.emotionLayout = cc.find('Panel/EmotionScrollView/view/content', this.node);
		let emotionNode = cc.find('emotion', this.node);
		for (let i = 0; i <= 23; ++i) {
			let node = cc.instantiate(emotionNode);
			Global.CCHelper.updateSpriteFrame(`Chat/Emotion/${i}/${i}_se`, node.getComponent(cc.Sprite)); 
			node.on(cc.Node.EventType.TOUCH_END, this.onEmotionClick.bind(this, i), this);
			node.parent = this.emotionLayout;
			node.active = true;
		}
		// ===== 修复聊天显隐默认: 【没人点发送前 聊天输入面板绝对不能显示】 =====
		// ChatNode 预制体默认 _active=true (整个聊天包装根节点 1920×1080 大小覆盖全屏),
		// 但里面的 bg(聊天背景层) / Panel(输入内容层) 必须默认为 active=false, 只留 Button(触发小按钮)
		// 供玩家点击打开. 这里在 onLoad 时强制重置, 避免"刚进房就看到聊天输入框占屏"的 bug.
		try {
			var bg = cc.find('bg', this.node);
			var panel = cc.find('Panel', this.node);
			var btn  = cc.find('Button', this.node);
			if (bg)    { bg.active    = false; }
			if (panel) { panel.active = false; }
			if (btn)   { btn.active   = true;  }  // 按钮留着, 用户点击按钮 onButtonClick 才会打开面板
			// Emotion/Msg 选项卡默认 emotion, 但 Panel 隐藏时无所谓; EditBox 清空
			var edit = cc.find('Panel/EditBox', this.node);
			if (edit) { edit.getComponent(cc.EditBox).string = ''; }
			var emoScroll = cc.find('Panel/EmotionScrollView', this.node);
			var msgScroll = cc.find('Panel/MsgScrollView', this.node);
			if (emoScroll) { emoScroll.active = true;  }
			if (msgScroll) { msgScroll.active = false; }
		} catch (e) {
			console.error('[SZChat.onLoad] hide default panel err', e);
		}
	},

	onEmotionClick: function (param) {
		Global.AudioManager.playCommonSoundClickButton();
		var emoIdx = parseInt(param);
		console.log('[SZChat] onEmotionClick 触发, param=' + param + ' → emoIdx=' + emoIdx + ' canSend=' + this.getCanSendChat());
		if (this.getCanSendChat()) {
			var notify = SZProto.gameChatNotify(1, emoIdx, null);
			console.log('[SZChat][CHAT-SEND] 发送表情聊天 Notify type=' + notify.type + ' data=' + JSON.stringify(notify.data));
			Global.NetworkManager.notify(GameMessageRouter, notify);
		}
		else {
			Global.DialogManager.addTipDialog(`聊天太频繁，请${Global.Constant.chatCool}秒后再发！`);
		}
		this.onCloseClick();
	},

	onTextClick: function (event, param) {
		Global.AudioManager.playCommonSoundClickButton();
		let text = [ '',
			'快点啊，等到花儿都谢了！',
			'不要吵了，不要吵了。专心玩游戏吧！',
			'怎么又断线了，网络怎么这么差啊！',
			'不要走，决战到天亮！',
			'底牌亮出来绝对吓死你！',
			'风水轮流转，底裤都输光！',
			'看我通杀全场，这些钱都是我的！',
			'不好意思啊，我要离开一会！',
		][parseInt(param)];
		console.log('[SZChat] onTextClick 触发, param=' + param + ' → text=' + text + ' canSend=' + this.getCanSendChat());
		if (this.getCanSendChat()) {
			var notify = SZProto.gameChatNotify(2, text, null);
			console.log('[SZChat][CHAT-SEND] 发送快捷文字聊天 Notify type=' + notify.type + ' data=' + JSON.stringify(notify.data));
			Global.NetworkManager.notify(GameMessageRouter, notify);
		}
		else {
			Global.DialogManager.addTipDialog(`聊天太频繁，请${Global.Constant.chatCool}秒后再发！`);
		}
		this.onCloseClick();
	},

	onButtonClick: function (event, param) {
		Global.AudioManager.playCommonSoundClickButton();
		this.textPanle.active = true
		this.textContent.active = true
		cc.find('bg', this.node).active = true;
		cc.find('Panel', this.node).active = true;
		cc.find('Button', this.node).active = false;
	},

	onChatClick: function (event, param) {
		Global.AudioManager.playCommonSoundClickButton();
		let edit = cc.find('Panel/EditBox', this.node);
		let text = edit.getComponent(cc.EditBox).string;
		console.log('[SZChat] onChatClick 触发, 原始 text=' + JSON.stringify(text) + ' canSend=' + this.getCanSendChat());
		if (text.length > 0) {
			if (this.getCanSendChat()) {
				var notify = SZProto.gameChatNotify(2, text, null);
				console.log('[SZChat][CHAT-SEND] 发送自定义文字聊天 Notify type=' + notify.type + ' data=' + JSON.stringify(notify.data));
				Global.NetworkManager.notify(GameMessageRouter, notify);
			}
			else {
				Global.DialogManager.addTipDialog(`聊天太频繁，请${Global.Constant.chatCool}秒后再发！`);
			}
			this.onCloseClick();
		} else {
			console.log('[SZChat] onChatClick text 为空, 不发送');
		}
	},

	onCloseClick: function (event, param) {
		if (event) {
			Global.AudioManager.playCommonSoundClickButton();
		}
		cc.find('bg', this.node).active = false;
		cc.find('Panel', this.node).active = false;
		cc.find('Button', this.node).active = true;
		let edit = cc.find('Panel/EditBox', this.node);
		edit.getComponent(cc.EditBox).string = '';
	},

	onToggleClick: function (event, param) {
		if (param == 'emotion') {
			cc.find('Panel/EmotionScrollView', this.node).active = true;
			cc.find('Panel/MsgScrollView', this.node).active = false;
		}
		else if (param == 'msg') {
			cc.find('Panel/EmotionScrollView', this.node).active = false;
			cc.find('Panel/MsgScrollView', this.node).active = true;
		}
	},

	getCanSendChat: function () {
		if (this.chatRecord == null) {
			this.chatRecord = Date.now();
			console.log(Date.now(), this.chatRecord, "1");
			return true;
		}
		else if (Date.now()-this.chatRecord >= Global.Constant.chatCool*1000) {
			console.log(Date.now(), this.chatRecord, "2");
			this.chatRecord = Date.now();
			return true;
		}
		return false;
	},
});


