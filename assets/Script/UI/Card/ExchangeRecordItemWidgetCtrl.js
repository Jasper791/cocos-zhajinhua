cc.Class({
    extends: cc.Component,

    properties: {
        // 房卡数
        cardCount: cc.Label,
        // 支付代币
        paymentToken: cc.Label,
        // 区块数
        blockNum: cc.Label
    },

    start() {

    },

    initWidget(exchangeRecord) {
        console.log('[ExchangeRecordItemWidgetCtrl] initWidget called with exchangeRecord:', exchangeRecord);

        // ========== 防御 exchangeRecord 空值 / 字段缺失 ==========
        if (!exchangeRecord) {
            cc.warn('[ExchangeRecordItemWidgetCtrl] initWidget called with null/undefined exchangeRecord');
            this.exchangeRecord = null;
            return;
        }

        const blockNumber = exchangeRecord.blockNumber !== undefined ? exchangeRecord.blockNumber : (exchangeRecord.block_number !== undefined ? exchangeRecord.block_number : 0);
        const status = exchangeRecord.status !== undefined ? exchangeRecord.status : 0;
        const cardCost = exchangeRecord.tokenAmountDisplay !== undefined ? exchangeRecord.tokenAmountDisplay : (exchangeRecord.token_amount_display !== undefined ? exchangeRecord.token_amount_display : (exchangeRecord.amountDisplay !== undefined ? exchangeRecord.amountDisplay : 0));
        const tokenNum = exchangeRecord.tokenAmount !== undefined ? exchangeRecord.tokenAmount : (exchangeRecord.token_amount !== undefined ? exchangeRecord.token_amount : 0);

        if (cardCost === undefined || tokenNum === undefined || blockNumber === undefined) {
            cc.warn('[ExchangeRecordItemWidgetCtrl] initWidget called with exchangeRecord missing required fields:', exchangeRecord);
            this.exchangeRecord = null;
            return;
        }

        if (this.cardCount) {
            this.cardCount.string = `${this.formatNumber(cardCost)}`;
        }

        if (this.paymentToken) {
            this.paymentToken.string = `${this.formatNumber(tokenNum)} ${exchangeRecord.tokenSymbol}`;
        }

        if (this.blockNum) {
            this.blockNum.string = blockNumber.toString();
        }

        if (this.statusLabel) {
            this.statusLabel.string = this.getDepositStatusText(status);
        }

    },

    getDepositStatusText(status) {
        const statusMap = {
            0: '待确认',
            1: '已确认',
            2: '已处理',
            3: '失败'
        };
        return statusMap[status] || `状态${status}`;
    },

    formatNumber(value) {
        if (!value) {
            return '0';
        }
        const num = parseFloat(value);
        if (isNaN(num)) {
            return value;
        }
        // 检查是否为整数（小数位全为0）
        if (Number.isInteger(num)) {
            return num.toString();
        }
        // 去除末尾多余的0
        return num.toString();
    }


    // onBtnClick() {
    //     if (!this.gameRecord) {
    //         cc.warn('[GameRecordItemWidgetCtrl] onBtnClick but gameRecord is null, skip open detail');
    //         return;
    //     }
    //     Global.DialogManager.createDialog("UI/Record/GameRecordDetailDialog", {
    //         gameRecord: this.gameRecord,
    //         bigWinUidArr: this.bigWinUidArr
    //     });
    // }
});
