"use strict";

const { connectDatabase, ensureIndexes, reportError } = require("./database");
const { changePeriod, getPeriods, schedule } = require("./periods");
const adminCommand = require("./admin-command");

// 依時段狀態顯示開放情形、起訖時間與重複間隔。
function display(label, period) {
    // 將日期轉為臺北時區的 24 小時制字串。
    const format = date => date.toLocaleString("zh-TW", { timeZone: "Asia/Taipei", hour12: false });
    const state = period.open ? "開放中" : period.startAt ? "尚未開始" : "關閉";
    const range = period.startAt ? format(period.startAt) + " 至 " + (period.endAt ? format(period.endAt) : "手動關閉") : "";
    console.log(label, state, range, period.repeatDays ? "每 " + period.repeatDays + " 天重複" : "");
}

// 解析管理指令並視需要調整時段，最後列出開課與選課狀態。
async function main() {
    const [kind = "status", action, ...args] = process.argv.slice(2);
    if (kind === "status" ? action !== undefined :
        !["create", "select"].includes(kind) || !["open", "close", "schedule"].includes(action) ||
        (action === "schedule" ? ![2, 3].includes(args.length) : args.length !== 0)) {
        throw new RangeError('用法：' + adminCommand("period") + ' -- status 或 <create|select> <open|close|schedule "開始" "結束" [間隔天數]>');
    }
    const range = action === "schedule" ? schedule(...args) : undefined;
    const { client, db } = await connectDatabase();
    try {
        await ensureIndexes(db);
        if (action) await changePeriod(db, kind, action, range);
        const state = await getPeriods(db);
        console.log("MiniClass 時段（GMT+8）");
        display("教師開課", state.create);
        display("學生選課", state.select);
    } finally {
        await client.close();
    }
}

// 參數錯誤時顯示用法並設定失敗代碼，其餘錯誤交由共用流程處理。
main().catch(error => {
    if (!(error instanceof RangeError)) return reportError(error);
    console.error(error.message);
    process.exitCode = 1;
});
