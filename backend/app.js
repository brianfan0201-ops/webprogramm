"use strict";

const path = require("node:path");
const { randomBytes, randomUUID, createHash } = require("node:crypto");
const cookie = require("cookie");
const express = require("express");
const { hashPassword, verifyPassword } = require("./password");
const { createCourseRouter } = require("./courses");

const COOKIE = "miniclass_sid";
const SESSION_MS = 1 * 60 * 60 * 1000;
const cookieOptions = { path: "/api", httpOnly: true, sameSite: "strict" };

function sessionId(token) {
    return createHash("sha256").update(token).digest("hex");
}

function currentSession(req) {
    const token = cookie.parse(req.headers.cookie || "")[COOKIE];
    return token ? sessionId(token) : null;
}

function publicUser({ id, name, email, role }) {
    return { id, name, email, role };
}

function profile(user) {
    // 舊帳號沒有 createdAt，僅能從 MongoDB 的 ObjectId 推估建立日期。
    const createdAt = user.createdAt || user._id?.getTimestamp?.() || null;
    const result = { ...publicUser(user), createdAt, createdAtEstimated: !user.createdAt && !!createdAt };
    if (user.role === "student" && user.studentNumber) result.studentNumber = user.studentNumber;
    return result;
}

function validName(name) {
    return typeof name === "string" && name.trim().length > 0 && name.trim().length <= 50;
}

function validPassword(password) {
    return typeof password === "string" && password.trim().length > 0 && password.length >= 8 && password.length <= 128;
}

function createApp(db, teacherInviteCode = process.env.TEACHER_INVITE_CODE?.trim()) {
    const app = express();
    const users = db.collection("users");
    const sessions = db.collection("sessions");
    app.disable("x-powered-by");
    app.use("/api", (req, res, next) => {
        res.set("Cache-Control", "no-store");
        if (["POST", "PATCH"].includes(req.method) && !req.is("application/json")) {
            return res.status(415).json({ success: false, message: "請使用 JSON 格式。" });
        }
        next();
    }, express.json({ limit: "8kb" }));

    app.post("/api/auth/register", async (req, res) => {
        const { name, email, password, confirmPassword, role, inviteCode, studentNumber } = req.body || {};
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
        if (role === "student" && (typeof studentNumber !== "string" ||
            !/^[a-z0-9][a-z0-9-]{0,31}$/i.test(studentNumber.trim()))) {
            return res.status(400).json({ success: false, message: "請輸入學號，限 1 至 32 碼英數字，可含連字號。" });
        }
        if (role === "teacher" && (!teacherInviteCode || typeof inviteCode !== "string" ||
            inviteCode.trim() !== teacherInviteCode)) {
            return res.status(403).json({ success: false, message: "教師邀請碼無效，請向管理員確認。" });
        }

        const user = {
            id: "user-" + randomUUID(),
            name: name.trim(),
            email: email.trim().toLowerCase(),
            role,
            createdAt: new Date(),
            passwordHash: await hashPassword(password)
        };
        if (role === "student") {
            user.studentNumber = studentNumber.trim().toUpperCase();
            user.reviewStatus = "pending";
            user.disabled = true;
        }
        try {
            // 由唯一索引攔截同時送達的重複 Email 或學號。
            await users.insertOne(user);
        } catch (error) {
            if (error.code === 11000 && (error.keyPattern?.email || error.keyPattern?.studentNumber)) {
                return res.status(409).json({ success: false, message: "Email 或學號已註冊或正在審核中。如有疑問請聯絡管理員。" });
            }
            throw error;
        }
        res.status(201).json({ success: true, user: publicUser(user), reviewStatus: user.reviewStatus });
    });

    async function issueSession(userId, passwordVersion, session, temporaryUntil) {
        const token = randomBytes(32).toString("hex");
        const expiresAt = temporaryUntil || new Date(Date.now() + SESSION_MS);
        await sessions.insertOne({
            _id: sessionId(token), userId, passwordVersion, expiresAt, resetOnly: !!temporaryUntil
        }, { session });
        return { token, expiresAt };
    }

    function sendSession(req, res, { token, expiresAt }) {
        const remaining = Math.max(0, expiresAt.getTime() - Date.now());
        res.cookie(COOKIE, token, { ...cookieOptions, secure: req.secure, maxAge: Math.ceil(remaining / 1000) * 1000 });
        res.set("X-Session-Remaining", String(remaining));
    }

    function rejectSession(res, reason = "expired") {
        return res.status(401).json({ success: false, reason, message: "登入已失效，請重新登入。" });
    }

    app.post("/api/auth/login", async (req, res) => {
        const { email, password } = req.body || {};
        if (typeof email !== "string" || !email.trim() || email.length > 254 ||
            typeof password !== "string" || password.length < 6 || password.length > 128) {
            return res.status(400).json({ success: false, message: "請確認 Email 與密碼格式。" });
        }

        const user = await users.findOne({ email: email.trim().toLowerCase() });
        if (!await verifyPassword(password, user?.passwordHash)) {
            return res.status(401).json({ success: false, message: "Email 或密碼錯誤，請重新輸入。" });
        }

        if (user.reviewStatus === "pending") {
            return res.status(403).json({ success: false, message: "學生註冊申請尚待管理員審核，核准後即可登入。" });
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
            sendSession(req, res, limited);
            return res.json({ success: true, mustChangePassword: true });
        }
        if (previous) await sessions.deleteOne({ _id: previous });
        const token = await issueSession(user.id, user.passwordVersion ?? 0);
        sendSession(req, res, token);
        res.json({ success: true, user: publicUser(user) });
    });

    async function requireSession(req, res, next) {
        const id = currentSession(req);
        // TTL 索引不會立即清除到期文件，每次都要檢查到期時間。
        const session = id && await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
        if (!session) return rejectSession(res);
        if (session.revokedReason) return rejectSession(res, session.revokedReason);
        const user = await users.findOne({ id: session.userId }, {
            projection: {
                id: 1, name: 1, email: 1, role: 1, createdAt: 1, passwordVersion: 1,
                disabled: 1, sessionReason: 1, temporaryUntil: 1, studentNumber: 1, reviewStatus: 1
            }
        });
        // 改密碼時若同時有人用舊密碼登入，較晚寫入的舊版憑證也不能使用。
        if (!user || !["teacher", "student"].includes(user.role)) return rejectSession(res);
        if (user.disabled || user.reviewStatus === "pending") return rejectSession(res, "disabled");
        if ((session.passwordVersion ?? 0) !== (user.passwordVersion ?? 0) ||
            !!session.resetOnly !== !!user.temporaryUntil) {
            return rejectSession(res, user.sessionReason || "password_changed");
        }
        req.accountSession = session;
        req.user = profile(user);
        req.passwordVersion = user.passwordVersion ?? 0;
        next();
    }

    function requireUser(req, res, next) {
        return requireSession(req, res, () => {
            if (req.accountSession.resetOnly) {
                return res.status(403).json({ success: false, mustChangePassword: true, message: "請先設定新密碼。" });
            }
            next();
        });
    }

    app.get("/api/auth/me", requireSession, (req, res) => {
        if (req.accountSession.resetOnly) return res.json({ success: true, mustChangePassword: true });
        res.set("X-Session-Remaining", String(Math.max(0, req.accountSession.expiresAt - Date.now())));
        res.json({ success: true, user: req.user });
    });

    app.post("/api/auth/renew", requireUser, async (req, res) => {
        const now = new Date();
        const expiresAt = new Date(now.getTime() + SESSION_MS);
        const renewed = await sessions.findOneAndUpdate({
            _id: req.accountSession._id, revokedReason: { $exists: false }, expiresAt: { $gt: now }
        }, { $set: { expiresAt } }, { returnDocument: "after" });
        if (!renewed) return rejectSession(res);
        sendSession(req, res, { token: cookie.parse(req.headers.cookie)[COOKIE], expiresAt });
        res.json({ success: true, expiresAt });
    });

    app.post("/api/auth/name", requireUser, async (req, res) => {
        const { name } = req.body || {};
        if (!validName(name)) {
            return res.status(400).json({ success: false, message: "請輸入 1 至 50 個字元的姓名。" });
        }
        const user = await users.findOneAndUpdate(
            { id: req.user.id, name: req.user.name },
            { $set: { name: name.trim() } },
            { returnDocument: "after", projection: { id: 1, name: 1, email: 1, role: 1, createdAt: 1, studentNumber: 1 } }
        );
        if (!user) return res.status(409).json({ success: false, message: "帳號資料已變更，請重新整理。" });
        res.json({ success: true, user: profile(user) });
    });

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
        if (!user || (user.passwordVersion ?? 0) !== req.passwordVersion) {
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

    app.post("/api/auth/logout", async (req, res) => {
        const id = currentSession(req);
        if (id) await sessions.deleteOne({ _id: id });
        res.clearCookie(COOKIE, cookieOptions);
        res.json({ success: true });
    });

    app.use("/api/courses", requireUser, createCourseRouter(db));

    app.use("/api", (err, req, res, next) => {
        if (err.status === 400 || err.status === 413) {
            return res.status(err.status).json({ success: false, message: "請求資料格式錯誤或過大。" });
        }
        res.status(503).json({ success: false, message: "服務暫時無法使用，請稍後重試。" });
    });
    app.get("/", (req, res) => res.redirect("/login.html"));
    app.use(express.static(path.join(__dirname, "../frontend")));
    return app;
}

module.exports = { createApp };
