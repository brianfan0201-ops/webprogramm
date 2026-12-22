"use strict";

const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { parseEnv } = require("node:util");
const { envFile, database, scripts } = require("../package-staging.json");

const root = resolve(__dirname, "..");

// 核對測試環境指令與資料庫名稱，再用指定連線設定啟動子程序。
function main() {
    // npm 會把目前執行的 script 名稱放在 npm_lifecycle_event。
    const name = process.env.npm_lifecycle_event;
    if (!Object.hasOwn(scripts, name)) throw new Error("請使用 npm.cmd run 的 :staging 指令。");

    let config;
    try {
        config = parseEnv(readFileSync(resolve(root, envFile), "utf8"));
    } catch {
        throw new Error("無法讀取 " + envFile + "，請確認檔案位於專案根目錄。");
    }
    let uri = config.MONGODB_URI;
    if (uri) uri = uri.trim();
    if (!uri || /[<>]/.test(uri) || !/^mongodb(?:\+srv)?:\/\//.test(uri)) {
        throw new Error("請在 " + envFile + " 設定完整的 MONGODB_URI。");
    }
    if (!config.MONGODB_DB || config.MONGODB_DB.trim() !== database) {
        throw new Error(envFile + " 的 MONGODB_DB 必須是 " + database + "，已停止操作。");
    }

    // 只採用檔案內的兩個連線設定，避免終端機的同名變數改變目標。
    const args = scripts[name].concat(process.argv.slice(2));
    const result = spawnSync(process.execPath, args, {
        cwd: root,
        stdio: "inherit",
        env: { ...process.env, MONGODB_URI: uri, MONGODB_DB: database }
    });
    if (result.error) throw new Error("無法啟動 " + name + "。");
    if (result.status === null || result.status === undefined) process.exitCode = 1;
    else process.exitCode = result.status;
}

try {
    main();
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
