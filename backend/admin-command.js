"use strict";

// 依作業系統與執行環境組出管理指令，供說明與錯誤提示使用。
module.exports = function adminCommand(name) {
    const script = process.env.npm_lifecycle_event;
    let suffix = "";
    if (script && script.endsWith(":staging")) suffix = ":staging";
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    return npm + " run " + name + suffix;
};
