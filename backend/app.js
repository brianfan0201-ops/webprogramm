"use strict";

const path = require("node:path");
const { randomBytes, randomUUID, createHash } = require("node:crypto");
const cookie = require("cookie");
const express = require("express");
const helmet = require("helmet");
const { limitRequests, loginBlocked, failureKey } = require("./limits");
const { REVIEW_MS, reviewDeadline } = require("./review");
const { hashPassword, verifyPassword } = require("./password");
const { createCourseRouter } = require("./courses");
const { createAssignmentRouter } = require("./assignments");
const { createGradingRouter } = require("./grading");

const COOKIE = "miniclass_sid";
const SESSION_MS = 1 * 60 * 60 * 1000;
const ABSOLUTE_MS = 8 * SESSION_MS;
const cookieOptions = { path: "/api", httpOnly: true, sameSite: "strict" };

// 以 SHA-256 雜湊權杖，產生資料庫用的登入憑證識別碼。
function sessionId(token) {
    return createHash("sha256").update(token).digest("hex");
}

// 從 Cookie 讀取權杖並轉成識別碼，缺少時回傳空值。
function currentSession(req) {
    const token = cookie.parse(req.headers.cookie || "")[COOKIE];
    return token ? sessionId(token) : null;
}

// 只挑出識別碼、姓名、信箱與角色，供公開回應使用。
function publicUser({ id, name, email, role }) {
    return { id, name, email, role };
}

// 在公開資料補上建立日期，並依角色附上學號或教職員編號。
function profile(user) {
    // 舊帳號沒有 createdAt，僅能從 MongoDB 的 ObjectId 推估建立日期。
    const result = publicUser(user);
    result.createdAt = user.createdAt || null;
    if (!result.createdAt && user._id && typeof user._id.getTimestamp === "function") {
        result.createdAt = user._id.getTimestamp() || null;
    }
    result.createdAtEstimated = !user.createdAt && Boolean(result.createdAt);
    if (user.role === "student" && user.studentNumber) result.studentNumber = user.studentNumber;
    if (user.role === "teacher" && user.staffNumber) result.staffNumber = user.staffNumber;
    return result;
}

// 舊帳號和舊登入紀錄沒有密碼版本，統一視為第 0 版。
function passwordVersionOf(record) {
    if (record.passwordVersion === undefined || record.passwordVersion === null) return 0;
    return record.passwordVersion;
}

// 去除姓名前後空白後，確認長度介於 1 到 50 字元。
function validName(name) {
    return typeof name === "string" && name.trim().length > 0 && name.trim().length <= 50;
}

// 檢查密碼長度是否為 8 到 128 字元，並排除全空白。
function validPassword(password) {
    return typeof password === "string" && password.trim().length > 0 && password.length >= 8 && password.length <= 128;
}

// 建立 Express 應用程式，依序掛載安全設定、驗證與業務路由。
function createApp(db, { trustProxy = false, requireHttps = trustProxy, ...limits } = {}) {
    const app = express();
    // 僅在入口代理會覆寫轉送標頭、且用戶無法直連時啟用。只信任最近一跳。
    if (trustProxy) app.set("trust proxy", 1);
    const users = db.collection("users");
    const sessions = db.collection("sessions");
    // 透過 Helmet 設定安全標頭，限制樣式與字型的載入來源。
    app.use(helmet({
        contentSecurityPolicy: { directives: {
            styleSrc: ["'self'"], fontSrc: ["'self'"], upgradeInsecureRequests: null
        } },
        strictTransportSecurity: false
    }));
    // 本機 HTTP 不強制轉向 HTTPS，僅安全連線送出 HSTS。
    const hsts = helmet.strictTransportSecurity();
    // 僅在安全連線套用 HSTS，其餘請求直接放行。
    app.use((req, res, next) => {
        if (req.secure) return hsts(req, res, next);
        next();
    });
    // 禁止快取 API 回應，啟用 HTTPS 限制時拒絕不安全的連線。
    app.use("/api", (req, res, next) => {
        res.set("Cache-Control", "no-store");
        if (requireHttps && !req.secure) {
            return res.status(403).json({ success: false, message: "請透過 HTTPS 連線。" });
        }
        next();
    });
    limitRequests(app, limits);
    // 要求 POST 與 PATCH 使用 JSON，指定檔案上傳及空白繳交請求除外。
    app.use("/api", (req, res, next) => {
        const assignmentFileUpload = req.method === "POST" &&
            req.path.match(/^\/assignments\/[^/]+\/(?:attachments|submissions\/(?:files|drafts\/files|formal\/files))$/) &&
            req.is("application/octet-stream");
        const emptyAssignmentSubmit = req.method === "POST" &&
            req.path.match(/^\/assignments\/[^/]+\/submissions(?:\/submit)?$/) &&
            !req.headers["content-type"];
        if (["POST", "PATCH"].includes(req.method) && !req.is("application/json") &&
            !assignmentFileUpload && !emptyAssignmentSubmit) {
            return res.status(415).json({ success: false, message: "請使用 JSON 格式。" });
        }
        next();
    }, express.json({ limit: "32kb" }));

    // 驗證註冊欄位並雜湊密碼，建立停用中的待審帳號。
    app.post("/api/auth/register", async (req, res) => {
        const { name, email, password, confirmPassword, role, staffNumber, studentNumber } = req.body || {};
        if (!validName(name)) {
            return res.status(400).json({ success: false, message: "請輸入 1 至 50 個字元的姓名。" });
        }
        if (typeof email !== "string" || email.trim().length > 254 ||
            !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email.trim())) {
            return res.status(400).json({ success: false, message: "請輸入完整的 Email 地址。" });
        }
        if (!validPassword(password)) {
            return res.status(400).json({ success: false, message: "密碼須為 8 至 128 個字元，且不能全為空白。" });
        }
        if (password !== confirmPassword) {
            return res.status(400).json({ success: false, message: "兩次輸入的密碼不一致。" });
        }
        if (role !== "student" && role !== "teacher") {
            return res.status(400).json({ success: false, message: "請選擇學生或教師身分。" });
        }
        const number = role === "teacher" ? staffNumber : studentNumber;
        if (typeof number !== "string" || !/^[a-z0-9][a-z0-9-]{0,31}$/i.test(number.trim())) {
            const label = role === "teacher" ? "教職員編號" : "學號";
            return res.status(400).json({ success: false, message: "請輸入" + label + "，限 1 至 32 碼英數字，可含連字號。" });
        }

        const user = {
            id: "user-" + randomUUID(),
            name: name.trim(),
            email: email.trim().toLowerCase(),
            role,
            reviewStatus: "pending",
            disabled: true,
            createdAt: new Date(),
            passwordHash: await hashPassword(password)
        };
        const normalizedNumber = number.trim().toUpperCase();
        if (role === "teacher") user.staffNumber = normalizedNumber;
        else user.studentNumber = normalizedNumber;
        user.reviewExpiresAt = new Date(user.createdAt.getTime() + REVIEW_MS);
        try {
            // 由唯一索引攔截同時送達的重複 Email 或學號。
            await users.insertOne(user);
        } catch (error) {
            const key = error.keyPattern;
            if (error.code === 11000 && key && (key.email || key.studentNumber || key.staffNumber)) {
                return res.status(409).json({ success: false, message: "Email 或編號已註冊或正在審核中。如有疑問請聯絡管理員。" });
            }
            throw error;
        }
        res.status(201).json({ success: true, user: publicUser(user), reviewStatus: user.reviewStatus });
    });

    // 產生隨機權杖，將雜湊值、密碼版本與有效期限存入資料庫。
    async function issueSession(userId, passwordVersion, session, temporaryUntil) {
        const token = randomBytes(32).toString("hex");
        const now = Date.now();
        const expiresAt = temporaryUntil || new Date(now + SESSION_MS);
        const absoluteExpiresAt = temporaryUntil || new Date(now + ABSOLUTE_MS);
        await sessions.insertOne({
            _id: sessionId(token), userId, passwordVersion, expiresAt, absoluteExpiresAt, resetOnly: Boolean(temporaryUntil)
        }, { session });
        return { token, expiresAt, absoluteExpiresAt };
    }

    // 取兩種期限中較早者，將剩餘時間與續期限制寫入回應標頭。
    function sessionTiming(res, { expiresAt, absoluteExpiresAt = expiresAt }) {
        const remaining = Math.max(0, Math.min(expiresAt, absoluteExpiresAt) - Date.now());
        res.set("X-Session-Remaining", String(remaining));
        res.set("X-Session-Final", String(expiresAt >= absoluteExpiresAt));
        return remaining;
    }

    // 依憑證剩餘時間設定 Cookie，並配合連線狀態啟用安全旗標。
    function sendSession(req, res, session) {
        const remaining = sessionTiming(res, session);
        const { token } = session;
        res.cookie(COOKIE, token, { ...cookieOptions, secure: req.secure, maxAge: Math.ceil(remaining / 1000) * 1000 });
    }

    // 以 HTTP 401 回傳憑證失效原因，提示使用者重新登入。
    function rejectSession(res, reason = "expired") {
        return res.status(401).json({ success: false, reason, message: "登入已失效，請重新登入。" });
    }

    // 檢查登入限制、密碼與帳號狀態，再依密碼類型核發憑證。
    app.post("/api/auth/login", async (req, res) => {
        const { email, password } = req.body || {};
        if (typeof email !== "string" || !email.trim() || email.length > 254 ||
            typeof password !== "string" || password.length < 6 || password.length > 128) {
            return res.status(400).json({ success: false, message: "請確認 Email 與密碼格式。" });
        }

        const key = failureKey(email);
        if (await loginBlocked(db, key, res)) return;
        const user = await users.findOne({ email: email.trim().toLowerCase() });
        if (!await verifyPassword(password, user?.passwordHash)) {
            if (await loginBlocked(db, key, res, true)) return;
            return res.status(401).json({ success: false, message: "Email 或密碼錯誤，請重新輸入。" });
        }

        if (user.reviewStatus === "pending") {
            const message = reviewDeadline(user) <= new Date()
                ? "申請已過期，請待清理後重新申請或聯絡管理員。"
                : "註冊申請尚待管理員審核，核准後即可登入。";
            return res.status(403).json({ success: false, message });
        }
        if (user.disabled) return res.status(403).json({ success: false, message: "此帳號已停用，請聯絡管理員。" });
        const previous = currentSession(req);
        if (user.temporaryUntil) {
            // 限用一次。消耗臨時密碼和建立受限憑證必須一起成功。
            const limited = await db.client.withSession(session => session.withTransaction(async () => {
                const now = new Date();
                const claimed = await users.updateOne({
                    _id: user._id, passwordHash: user.passwordHash, disabled: { $ne: true },
                    temporaryUntil: { $gt: now }, temporaryUsedAt: { $exists: false }
                }, { $set: { temporaryUsedAt: now } }, { session });
                if (!claimed.matchedCount) return null;
                if (previous) await sessions.deleteOne({ _id: previous }, { session });
                return issueSession(user.id, user.passwordVersion, session, user.temporaryUntil);
            }));
            if (!limited) return res.status(401).json({
                success: false, message: "臨時密碼已使用或過期，請聯絡管理員重新核發。"
            });
            await db.collection("loginFailures").deleteOne({ _id: key });
            sendSession(req, res, limited);
            return res.json({ success: true, mustChangePassword: true });
        }
        if (previous) await sessions.deleteOne({ _id: previous });
        await db.collection("loginFailures").deleteOne({ _id: key });
        sendSession(req, res, await issueSession(user.id, passwordVersionOf(user)));
        res.json({ success: true, user: publicUser(user) });
    });

    // 驗證憑證期限、帳號狀態與密碼版本，再將使用者資料附到請求。
    async function requireSession(req, res, next) {
        const id = currentSession(req);
        // TTL 索引不會立即清除到期文件，每次都要檢查到期時間。
        const session = id && await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
        if (!session) return rejectSession(res);
        if (session.revokedReason) return rejectSession(res, session.revokedReason);
        if (session.absoluteExpiresAt && session.absoluteExpiresAt <= new Date()) return rejectSession(res);
        const user = await users.findOne({ id: session.userId }, {
            projection: {
                id: 1, name: 1, email: 1, role: 1, createdAt: 1, passwordVersion: 1,
                disabled: 1, sessionReason: 1, temporaryUntil: 1, studentNumber: 1, staffNumber: 1, reviewStatus: 1
            }
        });
        // 改密碼時若同時有人用舊密碼登入，較晚寫入的舊版憑證也不能使用。
        if (!user || !["teacher", "student"].includes(user.role)) return rejectSession(res);
        if (user.disabled || user.reviewStatus === "pending") return rejectSession(res, "disabled");
        if (passwordVersionOf(session) !== passwordVersionOf(user) ||
            Boolean(session.resetOnly) !== Boolean(user.temporaryUntil)) {
            return rejectSession(res, user.sessionReason || "password_changed");
        }
        req.accountSession = session;
        req.user = profile(user);
        req.passwordVersion = passwordVersionOf(user);
        next();
    }

    // 驗證登入後，僅允許持有一般憑證的使用者存取受保護功能。
    function requireUser(req, res, next) {
        // 若憑證僅供重設密碼就回傳 403，否則繼續處理請求。
        return requireSession(req, res, () => {
            if (req.accountSession.resetOnly) {
                return res.status(403).json({ success: false, mustChangePassword: true, message: "請先設定新密碼。" });
            }
            next();
        });
    }

    // 查詢登入狀態，依憑證權限回傳改密碼提示或個人資料與剩餘時間。
    app.get("/api/auth/me", requireSession, (req, res) => {
        if (req.accountSession.resetOnly) return res.json({ success: true, mustChangePassword: true });
        sessionTiming(res, req.accountSession);
        res.json({ success: true, user: req.user });
    });

    // 在最終期限內延長有效憑證，並同步更新 Cookie。
    app.post("/api/auth/renew", requireUser, async (req, res) => {
        const now = new Date();
        // 舊版 Session 沒有發行時間，沿用原到期時間，重新登入後套用八小時上限。
        const deadline = req.accountSession.absoluteExpiresAt || req.accountSession.expiresAt;
        if (deadline <= now) return rejectSession(res);
        const expiresAt = new Date(Math.min(now.getTime() + SESSION_MS, deadline.getTime()));
        const renewed = await sessions.findOneAndUpdate({
            _id: req.accountSession._id, revokedReason: { $exists: false }, expiresAt: { $gt: now }
        }, { $set: { expiresAt } }, { returnDocument: "after" });
        if (!renewed) return rejectSession(res);
        sendSession(req, res, { token: cookie.parse(req.headers.cookie)[COOKIE], expiresAt, absoluteExpiresAt: deadline });
        res.json({ success: true, expiresAt });
    });

    // 驗證新姓名，確認原姓名未被更動後更新並回傳個人資料。
    app.post("/api/auth/name", requireUser, async (req, res) => {
        const { name } = req.body || {};
        if (!validName(name)) {
            return res.status(400).json({ success: false, message: "請輸入 1 至 50 個字元的姓名。" });
        }
        const user = await users.findOneAndUpdate(
            { id: req.user.id, name: req.user.name },
            { $set: { name: name.trim() } },
            { returnDocument: "after", projection: { id: 1, name: 1, email: 1, role: 1, createdAt: 1, studentNumber: 1, staffNumber: 1 } }
        );
        if (!user) return res.status(409).json({ success: false, message: "帳號資料已變更，請重新整理。" });
        res.json({ success: true, user: profile(user) });
    });

    // 依憑證類型驗證密碼，更新密碼後撤銷舊憑證並重新登入。
    app.post("/api/auth/password", requireSession, async (req, res) => {
        const reset = req.accountSession.resetOnly;
        const { currentPassword, newPassword, confirmPassword } = req.body || {};
        if (!reset && (typeof currentPassword !== "string" || !currentPassword || currentPassword.length > 128)) {
            return res.status(400).json({ success: false, message: "請輸入目前密碼。" });
        }
        if (!validPassword(newPassword)) {
            return res.status(400).json({ success: false, message: "新密碼須為 8 至 128 個字元，且不能全為空白。" });
        }
        if (newPassword !== confirmPassword || newPassword === currentPassword) {
            const message = newPassword !== confirmPassword ? "兩次輸入的新密碼不一致。" : "新密碼不能與目前密碼相同。";
            return res.status(400).json({ success: false, message });
        }
        const user = await users.findOne({ id: req.user.id }, { projection: { passwordHash: 1, passwordVersion: 1 } });
        if (!user || passwordVersionOf(user) !== req.passwordVersion) {
            return rejectSession(res);
        }
        if (reset && await verifyPassword(newPassword, user.passwordHash)) {
            return res.status(400).json({ success: false, message: "請勿將臨時密碼設為新密碼。" });
        }
        if (!reset && !await verifyPassword(currentPassword, user.passwordHash)) {
            return res.status(403).json({ success: false, message: "目前密碼錯誤，請重新輸入。" });
        }

        const passwordHash = await hashPassword(newPassword);
        // 在同一筆交易內更換密碼、撤銷全部舊憑證，並只給本次請求新憑證。
        const token = await db.client.withSession(session => session.withTransaction(async () => {
            const active = await sessions.findOne({
                _id: currentSession(req), userId: req.user.id, expiresAt: { $gt: new Date() },
                revokedReason: { $exists: false }
            }, { session });
            if (!active) return null;
            const updated = await users.updateOne(
                { _id: user._id, passwordHash: user.passwordHash, disabled: { $ne: true } },
                {
                    $set: { passwordHash, sessionReason: "password_changed" },
                    $inc: { passwordVersion: 1 }, $unset: { temporaryUntil: "", temporaryUsedAt: "" }
                }, { session }
            );
            if (!updated.matchedCount) return null;
            // 保留失效原因讓其他裝置知道為何登出，原 TTL 到期後自動清除。
            await sessions.updateMany({ userId: req.user.id, revokedReason: { $exists: false } },
                { $set: { revokedReason: "password_changed" } }, { session });
            return issueSession(req.user.id, req.passwordVersion + 1, session);
        }));
        if (!token) return rejectSession(res);
        sendSession(req, res, token);
        res.json({ success: true });
    });

    // 刪除目前的登入憑證並清除瀏覽器 Cookie，完成登出。
    app.post("/api/auth/logout", async (req, res) => {
        const id = currentSession(req);
        if (id) await sessions.deleteOne({ _id: id });
        res.clearCookie(COOKIE, { ...cookieOptions, secure: req.secure });
        res.json({ success: true });
    });

    // 驗證一般使用者權限後，將課程請求交給課程路由。
    app.use("/api/courses", requireUser, createCourseRouter(db));
    // 驗證一般使用者權限後，將作業與檔案請求交給作業路由。
    app.use("/api/assignments", requireUser, createAssignmentRouter(db));
    // 驗證一般使用者權限後，將批改與成績請求交給評分路由。
    app.use("/api/grading", requireUser, createGradingRouter(db));

    // 依錯誤狀態回報格式或大小問題，其餘 API 錯誤統一回傳 503。
    app.use("/api", (err, req, res, next) => {
        if (err.status === 400 || err.status === 413) {
            return res.status(err.status).json({ success: false, message: "請求資料格式錯誤或過大。" });
        }
        res.status(503).json({ success: false, message: "服務暫時無法使用，請稍後重試。" });
    });
    // 將根路徑的請求重新導向登入頁。
    app.get("/", (req, res) => res.redirect("/login.html"));
    // 從前端目錄提供符合請求路徑的靜態檔案。
    app.use(express.static(path.join(__dirname, "../frontend")));
    return app;
}

module.exports = { createApp };
