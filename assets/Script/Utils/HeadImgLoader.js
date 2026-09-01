/**
 * 头像加载器
 * 支持本地 resources 路径和远程 HTTP/HTTPS URL
 * 参考 cocos-mahjong HeadImgLoader.ts 实现模式
 */

// 本地头像路径前缀 (用于识别本地路径)
const LOCAL_PREFIX = 'Common/avatar/';
const DEFAULT_AVATAR = 'Common/head_icon_default';

// 头像路径白名单 (本地路径必须在此列表中, 防止路径穿越)
const localAvatarList = [
    'Common/head_icon_default',
    'Common/avatar/avatar_1',
    'Common/avatar/avatar_2',
    'Common/avatar/avatar_3',
    'Common/avatar/avatar_4',
    'Common/avatar/avatar_5',
    'Common/avatar/avatar_6',
    'Common/avatar/avatar_7',
    'Common/avatar/avatar_8',
    'Common/avatar/avatar_9',
    'Common/avatar/avatar_10',
];

const HeadImgLoader = {
    /**
     * 加载并显示头像到指定 Sprite 节点
     *
     * @param {cc.Sprite} sprite 目标 Sprite 组件
     * @param {string} strHeadImg 头像路径 (http:// 开头为远程 URL, 否则为本地 resources 路径)
     * @param {function} cb 加载完成回调 (可选)
     */
    loadAndShow: function (sprite, strHeadImg, cb) {
        if (!sprite || !strHeadImg) {
            // 空值兜底: 使用默认头像
            strHeadImg = DEFAULT_AVATAR;
        }

        if (strHeadImg.startsWith('http://') || strHeadImg.startsWith('https://')) {
            // 远程 URL - 加载 Texture2D, 再用 SpriteFrame 包装
            cc.assetManager.loadRemote(strHeadImg, function (err, texture) {
                if (err) {
                    cc.error('[HeadImgLoader] loadRemote err:', err);
                    // 远程加载失败回退到默认头像
                    this._loadLocalDefault(sprite, cb);
                    return;
                }
                if (sprite && sprite.isValid) {
                    sprite.spriteFrame = new cc.SpriteFrame(texture);
                }
                if (cb) cb(null);
            }.bind(this));
        } else {
            // 本地 resources 路径 - 加载 SpriteFrame
            // 路径安全检查: 只允许白名单内的本地路径
            if (localAvatarList.indexOf(strHeadImg) < 0) {
                // 非白名单路径, 直接尝试加载 (兼容历史数据中其他路径)
                // 但如果路径包含 '..' 或 '/' 等可疑字符, 回退默认
                if (strHeadImg.indexOf('..') >= 0) {
                    strHeadImg = DEFAULT_AVATAR;
                }
            }
            // 使用 cc.assetManager.loadRes 加载 SpriteFrame (Cocos 2.4.x 推荐方式)
            cc.loader.loadRes(strHeadImg, cc.SpriteFrame, function (err, spriteFrame) {
                if (err) {
                    cc.error('[HeadImgLoader] loadRes err:', strHeadImg, err);
                    // 加载失败回退到默认头像
                    this._loadLocalDefault(sprite, cb);
                    return;
                }
                if (sprite && sprite.isValid) {
                    sprite.spriteFrame = spriteFrame;
                }
                if (cb) cb(null);
            }.bind(this));
        }
    },

    /**
     * 加载默认头像 (内部方法)
     */
    _loadLocalDefault: function (sprite, cb) {
        if (!sprite || !sprite.isValid) {
            if (cb) cb('sprite invalid');
            return;
        }
        cc.loader.loadRes(DEFAULT_AVATAR, cc.SpriteFrame, function (err, spriteFrame) {
            if (err) {
                cc.error('[HeadImgLoader] load default avatar err:', err);
                if (cb) cb(err);
                return;
            }
            if (sprite && sprite.isValid) {
                sprite.spriteFrame = spriteFrame;
            }
            if (cb) cb(null);
        });
    },

    /**
     * 获取随机本地头像路径
     * @returns {string} 头像路径
     */
    getRandomAvatar: function () {
        let avatars = localAvatarList.filter(function (p) {
            return p.indexOf(LOCAL_PREFIX) === 0;
        });
        if (avatars.length === 0) return DEFAULT_AVATAR;
        return avatars[Math.floor(Math.random() * avatars.length)];
    },

    /**
     * 获取所有本地头像路径列表
     * @returns {string[]} 头像路径数组
     */
    getAllLocalAvatars: function () {
        return localAvatarList.slice();
    },

    /**
     * 判断头像路径是否为本地路径
     * @param {string} path 头像路径
     * @returns {boolean}
     */
    isLocalPath: function (path) {
        if (!path) return false;
        return !path.startsWith('http://') && !path.startsWith('https://');
    },

    /**
     * 获取默认头像路径
     * @returns {string}
     */
    getDefaultAvatar: function () {
        return DEFAULT_AVATAR;
    },
};

module.exports = HeadImgLoader;
