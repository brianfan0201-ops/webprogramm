"use strict";

const path = require("node:path");
const { randomBytes, createHash } = require("node:crypto");
const cookie = require("cookie");
const express = require("express");
const { verifyPassword } = require("./password");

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

function createApp(db) {
    const app = express();
    const users = db.collection("users");
    const sessions = db.collection("sessions");
    app.disable("x-powered-by");
    app.use("/api", (req, res, next) => {
        res.set("Cache-Control", "no-store");
        if (req.method === "POST" && !req.is("application/json")) {
            return res.status(415).json({ success: false, message: "請使用 JSON 格式。" });
        }
        next();
    }, express.json({ limit: "8kb" }));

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

    app.get("/api/auth/me", async (req, res) => {
        const id = currentSession(req);
        // TTL 索引不會立即清除到期文件，每次都要檢查到期時間。
        const session = id && await sessions.findOne({ _id: id, expiresAt: { $gt: new Date() } });
        const user = session && await users.findOne({ id: session.userId });
        if (!user) {
            return res.status(401).json({ success: false, message: "請重新登入。" });
        }
        res.json({ success: true, user: publicUser(user) });
    });

    app.post("/api/auth/logout", async (req, res) => {
        const id = currentSession(req);
        if (id) await sessions.deleteOne({ _id: id });
        res.clearCookie(COOKIE, cookieOptions);
        res.json({ success: true });
    });

    app.use("/api", (err, req, res, next) => {
        if (err.status === 400 || err.status === 413) {
            return res.status(err.status).json({ success: false, message: "請求資料格式錯誤或過大。" });
        }
        res.status(503).json({ success: false, message: "登入服務暫時無法使用，請稍後重試。" });
    });
    app.get("/", (req, res) => res.redirect("/login.html"));
    app.use(express.static(path.join(__dirname, "../frontend")));
    return app;
}

module.exports = { createApp };
