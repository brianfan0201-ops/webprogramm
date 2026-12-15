"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { MongoMemoryServer } = require("mongodb-memory-server-core");
const { createApp } = require("../backend/app");
const { connectDatabase } = require("../backend/database");
const { seedUsers } = require("../backend/seed");
const accounts = require("../backend/data/users.json");

test("使用獨立 MongoDB 驗證 MiniClass 登入流程", async t => {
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

    const server = createApp(db).listen(0, "127.0.0.1");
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
    assert.equal((await fetch(base + "/data/courses.json")).status, 200);
    for (const path of ["/data/users.json", "/backend/data/users.json", "/.env"]) {
        assert.equal((await fetch(base + path)).status, 404);
    }
    assert.equal((await request("me")).status, 401);
    assert.equal((await request("login", { email: {}, password: "abcdef" })).status, 400);
    assert.equal((await request("login", { email: teacher.email, password: "123456" })).status, 401);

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
