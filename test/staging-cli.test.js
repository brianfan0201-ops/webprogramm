"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { scripts } = require("../package.json");
const staging = require("../package-staging.json");

// 用替身程式接收測試環境指令，檢查連線設定、參數與結束代碼。
test("雲端指令只使用測試設定，保留參數及結束狀態", t => {
    // 在獨立目錄用替身程式接收參數，不讀取專案環境檔，也不連線。
    const root = mkdtempSync(join(tmpdir(), "miniclass-cli-"));
    // 測試完成後清除本次建立的臨時目錄和替身檔案。
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, "backend"));
    for (const file of ["package-staging.json", "backend/staging-cli.js"]) {
        copyFileSync(join(__dirname, "..", file), join(root, file));
    }
    // 依名稱後綴篩出測試環境指令，比對設定檔中的指令清單。
    const aliases = Object.keys(scripts).filter(key => key.endsWith(":staging"));
    assert.deepEqual(aliases.sort(), Object.keys(staging.scripts).sort());
    for (const name of aliases) {
        assert.equal(scripts[name], "node backend/staging-cli.js");
        const [file] = staging.scripts[name];
        writeFileSync(join(root, file), `
            console.log(JSON.stringify([process.env.MONGODB_DB, process.env.MONGODB_URI, ...process.argv.slice(2)]));
            process.exitCode = 7;
        `);
    }
    // 帶入衝突的環境變數執行指令，驗證子程序使用指定設定檔。
    const run = (name, ...args) => spawnSync(process.execPath, ["backend/staging-cli.js", ...args], {
        cwd: root, encoding: "utf8",
        env: { ...process.env, npm_lifecycle_event: name, MONGODB_DB: "other", MONGODB_URI: "mongodb://other" }
    });
    const config = join(root, ".env.staging");
    assert.match(run("user:staging").stderr, /無法讀取/);
    writeFileSync(config, "MONGODB_URI=mongodb://example\nMONGODB_DB=other");
    assert.match(run("user:staging").stderr, /已停止操作/);
    writeFileSync(config, "MONGODB_DB=miniclass_staging");
    assert.match(run("user:staging").stderr, /MONGODB_URI/);
    writeFileSync(config, "MONGODB_URI=mongodb://example\nMONGODB_DB=miniclass_staging");
    const args = ["create", "schedule", "2027-03-01 09:00", "2027-03-01 17:00"];
    const result = run("period:staging", ...args);
    assert.equal(result.status, 7);
    assert.deepEqual(JSON.parse(result.stdout), ["miniclass_staging", "mongodb://example", ...args]);
    assert.deepEqual(JSON.parse(run("user:staging", "approve", "abc", "--confirm").stdout).slice(2),
        ["approve", "abc", "--confirm"]);
    assert.deepEqual(JSON.parse(run("db:seed:courses:staging").stdout).slice(2), ["--courses-only"]);
});
