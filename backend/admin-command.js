"use strict";

// 說明和錯誤提示應指向使用者目前操作的環境。
module.exports = function adminCommand(name) {
    const suffix = process.env.npm_lifecycle_event?.endsWith(":staging") ? ":staging" : "";
    const npm = process.platform === "win32" ? "npm.cmd" : "npm";
    return npm + " run " + name + suffix;
};
