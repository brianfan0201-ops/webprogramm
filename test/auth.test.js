"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { createApp } = require("../backend/app");
const { connectDatabase } = require("../backend/database");
const { seedUsers } = require("../backend/seed");
const accounts = require("../backend/data/users.json");

test("使用獨立 MongoDB 驗證 MiniClass 註冊與登入流程", async t => {
    // 只使用測試程序建立的臨時資料庫，絕不讀取專案的 .env。
    const mongo = await MongoMemoryServer.create();
    process.env.MONGODB_URI = mongo.getUri();
    process.env.MONGODB_DB = "miniclass_test";
    t.after(() => mongo.stop());
    const { db, client } = await connectDatabase();
    t.after(() => client.close());
    const credentials = new Map();
    await seedUsers(db, (email, password) => credentials.set(email, password));
    assert.equal(credentials.size, 2);
    await seedUsers(db, () => assert.fail("重複匯入不可重設密碼"));
    const teacher = await db.collection("users").findOne({ role: "teacher" });
    assert.equal(teacher.password, undefined);
    assert.ok(teacher.passwordHash && teacher.passwordHash !== credentials.get(teacher.email));

    const inviteCode = randomBytes(18).toString("base64url");
    const server = createApp(db, inviteCode).listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    const base = "http://127.0.0.1:" + server.address().port;
    function request(action, body, cookie = "") {
        return fetch(base + "/api/auth/" + action, {
            method: body ? "POST" : "GET",
            headers: { cookie, "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
    }

    assert.equal((await fetch(base + "/login.html")).status, 200);
    for (const path of ["/data/users.json", "/data/courses.json", "/backend/data/courses.json", "/backend/data/users.json", "/.env"]) {
        assert.equal((await fetch(base + path)).status, 404);
    }
    assert.equal((await request("me")).status, 401);
    assert.equal((await request("login", { email: {}, password: "abcdef" })).status, 400);
    assert.equal((await request("login", { email: teacher.email, password: "123456" })).status, 401);

    const password = randomBytes(12).toString("hex");
    const registration = {
        name: "  測試同學  ", email: "  New@Example.com ", role: "student",
        password, confirmPassword: password, id: teacher.id
    };
    await t.test("資料錯誤或未提供正確教師邀請碼時不建立帳號", async () => {
        for (const invalid of [
            { name: "  " }, { name: "x".repeat(51) }, { email: "wrong" }, { email: {} },
            { password: "short", confirmPassword: "short" }, { confirmPassword: "mismatch" },
            { role: "admin" }, { role: null }
        ]) {
            const response = await request("register", { ...registration, ...invalid });
            assert.equal(response.status, 400);
        }
        for (const code of [undefined, "wrong-code"]) {
            const response = await request("register", { ...registration, role: "teacher", inviteCode: code });
            assert.equal(response.status, 403);
        }
        assert.equal(await db.collection("users").countDocuments(), 2);
    });

    await t.test("同一 Email 同時註冊只建立一個學生帳號", async () => {
        const responses = await Promise.all([
            request("register", registration),
            request("register", { ...registration, email: "new@example.com" })
        ]);
        assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
        const created = responses.find(r => r.status === 201);
        assert.equal(created.headers.get("set-cookie"), null);
        const user = await db.collection("users").findOne({ email: "new@example.com" });
        assert.notEqual(user.id, teacher.id);
        assert.ok(user.passwordHash && user.passwordHash !== password);
        assert.equal(user.password, undefined);
        assert.equal(user.confirmPassword, undefined);
        const expected = { id: user.id, name: "測試同學", email: "new@example.com", role: "student" };
        assert.deepEqual(await created.json(), { success: true, user: expected });
        const login = await request("login", { email: user.email, password });
        assert.deepEqual(await login.json(), { success: true, user: expected });
    });

    await t.test("教師邀請碼驗證成功後可登入，資料庫不儲存邀請碼", async () => {
        const email = "new-teacher@example.com";
        const response = await request("register", {
            ...registration, name: "測試教師", email, role: "teacher", inviteCode
        });
        assert.equal(response.status, 201);
        const user = await db.collection("users").findOne({ email });
        assert.equal(user.inviteCode, undefined);
        const login = await request("login", { email, password });
        assert.equal((await login.json()).user.role, "teacher");
    });

    for (const account of accounts) {
        const response = await request("login", {
            email: " " + account.email.toUpperCase() + " ",
            password: credentials.get(account.email),
            role: "teacher"
        });
        assert.equal(response.status, 200);
        const result = { success: true, user: account };
        assert.deepEqual(await response.json(), result);
        const header = response.headers.get("set-cookie");
        assert.match(header, /HttpOnly/);
        assert.match(header, /SameSite=Strict/);
        const cookie = header.split(";")[0];
        assert.deepEqual(await (await request("me", undefined, cookie)).json(), result);
        if (account.role === "teacher") {
            assert.equal((await request("logout", {}, cookie)).status, 200);
        } else {
            await db.collection("sessions").updateOne({ userId: account.id }, { $set: { expiresAt: new Date(0) } });
        }
        assert.equal((await request("me", undefined, cookie)).status, 401);
    }
});
