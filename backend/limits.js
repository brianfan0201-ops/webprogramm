"use strict";

const { createHash } = require("node:crypto");
const MINUTE = 60000;
const FAILURES = 5;
const LOCK_MS = 15 * MINUTE;

function retryLater(res, deadline, message) {
    const seconds = Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
    res.set("Retry-After", String(seconds));
    return res.status(429).json({ success: false, message, retryAfter: seconds });
}

// 單台伺服器在解析 JSON 及計算密碼雜湊前先限制來源 IP。
function ipLimit(max, minutes, message) {
    const buckets = new Map();
    let nextCleanup = 0;
    return (req, res, next) => {
        const now = Date.now();
        if (now >= nextCleanup) {
            for (const [ip, bucket] of buckets) {
                if (bucket.until <= now) buckets.delete(ip);
            }
            nextCleanup = now + MINUTE;
        }
        let bucket = buckets.get(req.ip);
        if (!bucket || now >= bucket.until) {
            bucket = { count: 0, until: now + minutes * MINUTE };
            buckets.set(req.ip, bucket);
        }
        if (bucket.count >= max) return retryLater(res, bucket.until, message);
        bucket.count++;
        next();
    };
}

function limitRequests(app, limits) {
    app.use("/api", ipLimit(limits.api ?? 180, 1, "操作過於頻繁。"));
    app.post("/api/auth/login", ipLimit(limits.login ?? 20, 1, "此網路的登入請求過多。"));
    app.post("/api/auth/register", ipLimit(limits.register ?? 10, 10, "此網路的註冊申請過多。"));
}

// Email 與登入時採用相同的大小寫規則。計數跨 IP、伺服器重啟仍有效。
function failureKey(email) {
    return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

async function recordFailure(db, key) {
    const now = new Date();
    const active = { $gt: ["$expiresAt", now] };
    const locked = { $and: [active, { $gte: ["$count", FAILURES] }] };
    // 過期文件可能仍在等待 TTL 清理。單次更新同時處理重置與並行失敗。
    return db.collection("loginFailures").findOneAndUpdate({ _id: key }, [
        { $set: {
            count: { $cond: [active, { $min: [FAILURES, { $add: ["$count", 1] }] }, 1] },
            expiresAt: { $cond: [locked, "$expiresAt", new Date(now.getTime() + LOCK_MS)] }
        } }
    ], { upsert: true, returnDocument: "after" });
}

async function loginBlocked(db, key, res, failed = false) {
    const entry = failed ? await recordFailure(db, key)
        : await db.collection("loginFailures").findOne({ _id: key });
    if (!entry || entry.count < FAILURES || entry.expiresAt <= new Date()) return false;
    retryLater(res, entry.expiresAt, "登入失敗次數過多，已暫停登入。");
    return true;
}

module.exports = { limitRequests, loginBlocked, failureKey };
