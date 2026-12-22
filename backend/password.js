"use strict";

const { randomBytes, scrypt, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");
const deriveKey = promisify(scrypt);

// 使用鹽值與 scrypt 計算密碼雜湊，將鹽值和結果一起儲存為字串。
async function hashPassword(password, salt = randomBytes(16).toString("hex")) {
    const key = await deriveKey(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
    return salt + ":" + key.toString("hex");
}

// 檢查雜湊格式後以原鹽值重算密碼，再用固定時間比較驗證結果。
async function verifyPassword(password, hash) {
    // 找不到帳號時也執行相同的密碼計算。
    const valid = typeof hash === "string" && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash);
    const computed = await hashPassword(password, valid ? hash.split(":")[0] : undefined);
    return valid && timingSafeEqual(Buffer.from(computed), Buffer.from(hash));
}

module.exports = { hashPassword, verifyPassword };
