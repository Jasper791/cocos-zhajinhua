cc.Class({
    extends: cc.Component,

    properties: {
        loadingGroup: cc.ProgressBar,
    },

    onLoad: function () {
        console.log('[LOADING] LoadingDialog.onLoad 触发; progress 存在? ', !!this.loadingGroup);
    },

    start: function () {
        this.isLoadingFinished = false;

        this.loadDirArr = this.dialogParameters.loadDirArr || [];
        this.callback = this.dialogParameters.cb;
        console.log('[LOADING] LoadingDialog.start 触发; 待加载目录=', JSON.stringify(this.loadDirArr));

        //加载资源
        this.loading();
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
            cc.loader.loadResDir(dir, function (completedCount , totalCount ){
                if (!self.isValid) return;
                if ((finishedCount === loadDirArr.length) && (self.loadingGroup.progress === 1))  return;
                if (self.isLoadingFinished) return;
                if (lastTotalCount === 0) {
                    allTotalCount += totalCount;
                    allCompletedCount += completedCount;
                }else{
                    allTotalCount += (totalCount - lastTotalCount);
                    allCompletedCount += (completedCount - lastCompletedCount);
                }
                if (allTotalCount < 10) allTotalCount = 10;
                lastTotalCount = totalCount;
                lastCompletedCount = completedCount;
                if (totalCount === completedCount){
                    finishedCount++;
                    console.log('[LOADING] 目录 "' + dir + '" 完成 (' + finishedCount + '/' + loadDirArr.length + '); 当前 allTotal=' + allTotalCount + ' allCompleted=' + allCompletedCount);
                }
                let newProgress = 0;
                if (allTotalCount === 0){
                    newProgress = finishedCount / loadDirArr.length;
                }else{
                    newProgress = allCompletedCount / allTotalCount;
                }
                if (newProgress > self.loadingGroup.progress){
                    self.loadingGroup.progress = newProgress;
                }

                if (newProgress * 1.1 >= 1){
                    console.log('[LOADING] 进度达到阈值 (progress=', newProgress.toFixed(3) + '), 触发 loadingFinished');
                    self.loadingFinished();
                }
            },
            function (err) {
                if (!!err) {
                    cc.error('[LOADING] 目录 "' + dir + '" 加载报错: ', err);
                    console.error('[LOADING] 目录 "' + dir + '" 加载报错 detail: ', err && err.message, err && err.stack);
                } else {
                    console.log('[LOADING] 目录 "' + dir + '" 全部资源加载回调无 err');
                }
            });
        }
        console.log('[LOADING] 将启动 ' + loadDirArr.length + ' 个目录并发加载');
        for (let i = 0; i < loadDirArr.length; ++i){
            loadDir(loadDirArr[i]);
        }
    },

    loadingFinished: function () {
        if (this.isLoadingFinished) {
            console.log('[LOADING] loadingFinished 再次进入 但已触发过，跳过');
            return;
        }
        console.log('[LOADING] loadingFinished 真正执行: progress 置1 -> 触发 cb回调');
        this.isLoadingFinished = true;
        this.loadingGroup.progress = 1;

        this.callback();
    }
});
