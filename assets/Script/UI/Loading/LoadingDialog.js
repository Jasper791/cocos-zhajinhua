// 长时间没有任何加载进展时(毫秒), 强制放行, 避免永远卡在加载页
const NO_PROGRESS_TIMEOUT = 20000;
// 加载诊断日志的输出间隔(毫秒)
const DIAG_INTERVAL = 5000;

cc.Class({
    extends: cc.Component,

    properties: {
        loadingGroup: cc.ProgressBar,
    },

    onLoad: function () {
        console.log('[LOADING] LoadingDialog.onLoad 触发; progress 存在? ' + !!this.loadingGroup);
    },

    start: function () {
        this.isLoadingFinished = false;
        this._startTime = Date.now();
        this._lastProgressTime = Date.now();
        this._doneDirCount = 0;
        this._diagTimers = [];

        this.loadDirArr = this.dialogParameters.loadDirArr || [];
        this.callback = this.dialogParameters.cb;
        console.log('[LOADING] LoadingDialog.start 触发; 待加载目录=' + JSON.stringify(this.loadDirArr));

        // 兜底: 长时间没有进展则强制放行
        this.schedule(this.checkNoProgress, 1);

        //加载资源
        this.loading();
    },

    onDestroy: function () {
        this.clearDiagTimers();
    },

    clearDiagTimers: function () {
        if (this._diagTimers) {
            for (let i = 0; i < this._diagTimers.length; ++i) {
                clearInterval(this._diagTimers[i]);
            }
            this._diagTimers = [];
        }
    },

    checkNoProgress: function () {
        if (this.isLoadingFinished) return;
        let idle = Date.now() - this._lastProgressTime;
        if (idle > NO_PROGRESS_TIMEOUT) {
            console.warn('[LOADING] 已 ' + Math.round(idle / 1000) + 's 没有加载进展, 强制放行');
            this.loadingFinished();
        }
    },

    elapsed: function () {
        return Date.now() - this._startTime;
    },

    loading: function () {
        let loadDirArr = this.loadDirArr;
        let allTotalCount = 0;
        let allCompletedCount = 0;
        let finishedCount = 0;
        this.loadingGroup.progress = 0;
        let self = this;

        function loadDir(dir) {
            console.log('[LOADING] 开始 loadResDir 目录: "' + dir + '"');
            let lastTotalCount = 0;
            let lastCompletedCount = 0;

            // 诊断: 每隔一段时间输出该目录的加载进展
            let dirStart = Date.now();
            let lastTick = Date.now();
            let lastItem = '';
            let cnt = 0;
            let timer = setInterval(function () {
                console.log('[LOADING] "' + dir + '" 已耗时 ' + Math.round((Date.now() - dirStart) / 1000) +
                    's, 回调次数 ' + cnt + ', 距上次进展 ' + Math.round((Date.now() - lastTick) / 1000) +
                    's, 最后: ' + lastItem);
            }, DIAG_INTERVAL);
            self._diagTimers.push(timer);

            cc.loader.loadResDir(dir, function (completedCount, totalCount, item) {
                // 诊断记录, 用 try 包住, 保证不影响进度逻辑
                try {
                    cnt++;
                    lastTick = Date.now();
                    self._lastProgressTime = lastTick;
                    lastItem = item ? (item.url || item.uuid || item.id || '') : '';
                } catch (e) {}

                if (!self.isValid) return;
                if ((finishedCount === loadDirArr.length) && (self.loadingGroup.progress === 1)) return;
                if (self.isLoadingFinished) return;
                if (lastTotalCount === 0) {
                    allTotalCount += totalCount;
                    allCompletedCount += completedCount;
                } else {
                    allTotalCount += (totalCount - lastTotalCount);
                    allCompletedCount += (completedCount - lastCompletedCount);
                }
                if (allTotalCount < 10) allTotalCount = 10;
                lastTotalCount = totalCount;
                lastCompletedCount = completedCount;
                if (totalCount === completedCount) {
                    finishedCount++;
                    console.log('[LOADING] 目录 "' + dir + '" 完成 (' + finishedCount + '/' + loadDirArr.length +
                        '); 当前 allTotal=' + allTotalCount + ' allCompleted=' + allCompletedCount);
                }
                let newProgress = 0;
                if (allTotalCount === 0) {
                    newProgress = finishedCount / loadDirArr.length;
                } else {
                    newProgress = allCompletedCount / allTotalCount;
                }
                if (newProgress > self.loadingGroup.progress) {
                    self.loadingGroup.progress = newProgress;
                }

                if (newProgress * 1.1 >= 1) {
                    console.log('[LOADING] 进度达到阈值 (progress=' + newProgress.toFixed(3) + '), 触发 loadingFinished');
                    self.loadingFinished();
                }
            },
            function (err) {
                clearInterval(timer);
                self._doneDirCount++;
                console.log('[LOADING] 目录 "' + dir + '" 结束, 该目录耗时 ' + (Date.now() - dirStart) +
                    'ms, 已过 ' + self.elapsed() + 'ms (' + self._doneDirCount + '/' + loadDirArr.length + ')');
                if (!!err) {
                    cc.error('[LOADING] 目录 "' + dir + '" 加载报错: ', err);
                    console.error('[LOADING] 目录 "' + dir + '" 加载报错 detail: ', (err && err.message) + ' ' + (err && err.stack));
                } else {
                    console.log('[LOADING] 目录 "' + dir + '" 全部资源加载回调无 err');
                }
                if (self._doneDirCount === loadDirArr.length) {
                    console.log('[LOADING] ★ 全部目录加载完成, 总耗时 ' + self.elapsed() + 'ms');
                    self.clearDiagTimers();
                    // 所有目录都已返回(即使个别失败), 也要放行, 避免永远停在加载页
                    if (self.isValid) self.loadingFinished();
                }
            });
        }
        console.log('[LOADING] 将启动 ' + loadDirArr.length + ' 个目录并发加载');
        if (loadDirArr.length === 0) {
            this.loadingFinished();
            return;
        }
        for (let i = 0; i < loadDirArr.length; ++i) {
            loadDir(loadDirArr[i]);
        }
    },

    loadingFinished: function () {
        if (this.isLoadingFinished) {
            return;
        }
        this.isLoadingFinished = true;
        console.log('[LOADING] ★ 进度条放行, 加载页耗时 ' + this.elapsed() + 'ms');
        this.unschedule(this.checkNoProgress);
        this.loadingGroup.progress = 1;

        if (typeof this.callback === 'function') {
            this.callback();
        }
    }
});
