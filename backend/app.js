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
        const { name, email, password, confirmPassword, role, inviteCode } = req.body || {};
        if (typeof name !== "string" || !name.trim() || name.trim().length > 50) {
            return res.status(400).json({ success: false, message: "請輸入 1 至 50 個字元的姓名。" });
        }
        if (typeof email !== "string" || email.trim().length > 254 ||
            !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email.trim())) {
            return res.status(400).json({ success: false, message: "請輸入完整的 Email 地址。" });
        }
        if (typeof password !== "string" || !password.trim() || password.length < 8 || password.length > 128) {
            return res.status(400).json({ success: false, message: "密碼須為 8 至 128 個字元，且不能全為空白。" });
        }
        if (password !== confirmPassword) {
            return res.status(400).json({ success: false, message: "兩次輸入的密碼不一致。" });
        }
        if (role !== "student" && role !== "teacher") {
            return res.status(400).json({ success: false, message: "請選擇學生或教師身分。" });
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
            passwordHash: await hashPassword(password)
        };
        try {
            // 由唯一索引攔截重複 Email，包含兩個同時送達的註冊請求。
            await users.insertOne(user);
        } catch (error) {
            if (error.code === 11000 && error.keyPattern?.email) {
                return res.status(409).json({ success: false, message: "這個 Email 已註冊，請直接登入。" });
            }
            throw error;
        }
        res.status(201).json({ success: true, user: publicUser(user) });
    });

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

        const previous = currentSession(req);
        if (previous) await sessions.deleteOne({ _id: previous });
        const token = randomBytes(32).toString("hex");
        await sessions.insertOne({
            _id: sessionId(token),
            userId: user.id,
            expiresAt: new Date(Date.now() + SESSION_MS)
        });
        res.cookie(COOKIE, token, { ...cookieOptions, secure: req.secure, maxAge: SESSION_MS });
        res.json({ success: true, user: publicUser(user) });
    });

    async function requireUser(req, res, next) {
        const id = currentSession(req);
        // TTL 索引不會立即清除到期文件，每次都要檢查到期時間。
        const session = id && await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
        const user = session && await users.findOne({ id: session.userId }, {
            projection: { _id: 0, id: 1, name: 1, email: 1, role: 1 }
        });
        if (!user || !["teacher", "student"].includes(user.role)) {
            return res.status(401).json({ success: false, message: "請重新登入。" });
        }
        req.user = user;
        next();
    }

    app.get("/api/auth/me", requireUser, (req, res) => {
        res.json({ success: true, user: req.user });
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
