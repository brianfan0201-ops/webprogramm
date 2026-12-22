"use strict";

const { createHash } = require("node:crypto");
const MINUTE = 60000;
const FAILURES = 5;
const LOCK_MS = 15 * MINUTE;

// 將剩餘等待時間換算成秒，以 429 回應告知何時可重試。
function retryLater(res, deadline, message) {
    const seconds = Math.max(1, Math.ceil((deadline - Date.now()) / 1000));
    res.set("Retry-After", String(seconds));
    return res.status(429).json({ success: false, message, retryAfter: seconds });
}

// 以記憶體記錄各 IP 的請求次數，在解析內容與驗證密碼前限流。
function ipLimit(max, minutes, message) {
    const buckets = new Map();
    let nextCleanup = 0;
    // 清理過期計數並累計來源 IP 的請求次數，超過上限就要求稍後重試。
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

// 對一般 API、登入與註冊分別設定請求次數及計算區間。
function limitRequests(app, limits) {
    // 依來源 IP 限制每分鐘的 API 請求總數。
    app.use("/api", ipLimit(limits.api ?? 180, 1, "操作過於頻繁。"));
    // 另外計算每個 IP 每分鐘的登入請求，超限時暫停受理。
    app.post("/api/auth/login", ipLimit(limits.login ?? 20, 1, "此網路的登入請求過多。"));
    // 另外計算每個 IP 十分鐘內的註冊次數，超限時暫停受理。
    app.post("/api/auth/register", ipLimit(limits.register ?? 10, 10, "此網路的註冊申請過多。"));
}

// 將信箱去空白、轉小寫再雜湊，讓不同 IP 共用同一筆登入失敗紀錄。
function failureKey(email) {
    return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}

// 以單次資料庫更新累計或重設失敗次數，鎖定期間保留原期限。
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

// 查詢或累計登入失敗次數，若達上限且尚未解鎖便回報等待時間。
async function loginBlocked(db, key, res, failed = false) {
    let entry;
    if (failed) {
        entry = await recordFailure(db, key);
    } else {
        entry = await db.collection("loginFailures").findOne({ _id: key });
    }
    if (!entry || entry.count < FAILURES || entry.expiresAt <= new Date()) return false;
    retryLater(res, entry.expiresAt, "登入失敗次數過多，已暫停登入。");
    return true;
}

module.exports = { limitRequests, loginBlocked, failureKey };
