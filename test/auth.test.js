"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const { createApp } = require("../backend/app");
const { connectDatabase } = require("../backend/database");
const { seedUsers } = require("../backend/seed");
const accounts = require("../backend/data/users.json");

// 啟動獨立資料庫與伺服器，透過 HTTP 和管理指令測試帳號生命週期。
test("使用獨立 MongoDB 驗證 MiniClass 註冊與登入流程", async t => {
    // 只使用測試程序建立的臨時資料庫，絕不讀取專案的 .env。
    const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = mongo.getUri();
    process.env.MONGODB_DB = "miniclass_test";
    // 測試結束後停止臨時 MongoDB 副本集，釋放測試資源。
    t.after(() => mongo.stop());
    const { db, client } = await connectDatabase();
    // 測試結束後關閉用戶端，釋放資料庫連線。
    t.after(() => client.close());
    const credentials = new Map();
    // 將範例信箱與新密碼存入對照表，供登入測試使用。
    await seedUsers(db, (email, password) => credentials.set(email, password));
    assert.equal(credentials.size, 2);
    // 重複匯入時若再次收到新密碼就判定失敗，避免覆寫既有密碼。
    await seedUsers(db, () => assert.fail("重複匯入不可重設密碼"));
    const teacher = await db.collection("users").findOne({ role: "teacher" });
    assert.equal(teacher.password, undefined);
    assert.ok(teacher.passwordHash && teacher.passwordHash !== credentials.get(teacher.email));

    // 功能測試使用同一 IP 連續提交大量表單，預設流量限制另行驗證。
    const server = createApp(db, { register: 100, login: 100 }).listen(0, "127.0.0.1");
    await once(server, "listening");
    // 測試結束後關閉帳號服務，釋放監聽連接埠。
    t.after(() => server.close());
    const base = "http://127.0.0.1:" + server.address().port;
    // 依有無內容切換 GET 或 POST，附帶 Cookie 呼叫帳號 API。
    function request(action, body, cookie = "") {
        return fetch(base + "/api/auth/" + action, {
            method: body ? "POST" : "GET",
            headers: { cookie, "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
    }

    // 讀取靜態頁面並檢查安全標頭，確認本機 HTTP 可正常使用。
    await t.test("Helmet 保護靜態頁面，本機 HTTP 不強制升級", async () => {
        const page = await fetch(base + "/login.html");
        assert.equal(page.status, 200);
        assert.equal(page.headers.get("x-content-type-options"), "nosniff");
        assert.equal(page.headers.get("x-frame-options"), "SAMEORIGIN");
        assert.equal(page.headers.get("x-powered-by"), null);
        const policy = page.headers.get("content-security-policy");
        assert.match(policy, /script-src 'self'/);
        assert.match(policy, /frame-ancestors 'self'/);
        assert.doesNotMatch(policy, /unsafe-inline|upgrade-insecure-requests/);
    });

    // 從同一 IP 重複發送請求，分別核對登入、註冊和一般 API 的上限。
    await t.test("同 IP 的登入、註冊與一般 API 使用預設限制", async t => {
        const limited = createApp(db).listen(0, "127.0.0.1");
        // 限流案例結束後關閉使用預設限制的測試伺服器。
        t.after(() => limited.close());
        await once(limited, "listening");
        const url = "http://127.0.0.1:" + limited.address().port;
        // 對指定帳號路徑重複發送空白 POST，用來累計請求次數。
        const post = path => fetch(url + "/api/auth/" + path, { method: "POST" });
        let used = 0;
        for (const [path, limit] of [["login", 20], ["register", 10]]) {
            for (let i = 0; i < limit; i++) assert.equal((await post(path)).status, 415);
            const blocked = await post(path);
            assert.equal(blocked.status, 429);
            assert.ok(Number(blocked.headers.get("retry-after")) > 0);
            used += limit + 1;
        }
        for (; used < 180; used++) assert.equal((await fetch(url + "/api/auth/me")).status, 401);
        assert.equal((await fetch(url + "/api/auth/me")).status, 429);
        assert.equal((await fetch(url + "/login.html")).status, 200);
    });
    for (const path of ["/data/users.json", "/data/courses.json", "/backend/data/courses.json", "/backend/data/users.json", "/.env"]) {
        assert.equal((await fetch(base + path)).status, 404);
    }
    assert.equal((await request("me")).status, 401);
    assert.equal((await request("login", { email: {}, password: "abcdef" })).status, 400);
    assert.equal((await request("login", { email: teacher.email, password: "123456" })).status, 401);

    const password = randomBytes(12).toString("hex");
    const registration = {
        name: "  測試同學  ", email: "  New@Example.com ", role: "student",
        password, confirmPassword: password, id: teacher.id, studentNumber: "  00a-235  ",
        reviewStatus: "approved", disabled: false
    };
    // 送出無效欄位或缺少編號的註冊資料，確認資料庫未建立帳號。
    await t.test("資料錯誤或缺少教職員編號時不建立帳號", async () => {
        for (const invalid of [
            { name: "  " }, { name: "x".repeat(51) }, { email: "wrong" }, { email: {} },
            { password: "short", confirmPassword: "short" }, { confirmPassword: "mismatch" },
            { role: "admin" }, { role: null }, { studentNumber: undefined }, { studentNumber: {} },
            { studentNumber: " " }, { studentNumber: "A".repeat(33) }, { studentNumber: "A B" }
        ]) {
            const response = await request("register", { ...registration, ...invalid });
            assert.equal(response.status, 400);
        }
        for (const code of [undefined, "wrong-code"]) {
            const response = await request("register", { ...registration, role: "teacher", inviteCode: code });
            assert.equal(response.status, 400);
        }
        assert.equal(await db.collection("users").countDocuments(), 2);
    });

    // 同時送出重複申請，比對核准前後的登入結果與資料筆數。
    await t.test("重複申請只建立一筆，待審學生不可登入，主控核准後才能使用", async () => {
        const responses = await Promise.all([
            request("register", registration),
            request("register", { ...registration, email: "new@example.com", studentNumber: "00A-235" })
        ]);
        // 將回應狀態碼排序，確認只有一次建立成功且另一次發生衝突。
        assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
        // 選取建立成功的回應，供後續審核與登入驗證。
        const created = responses.find(r => r.status === 201);
        assert.equal(created.headers.get("set-cookie"), null);
        const user = await db.collection("users").findOne({ email: "new@example.com" });
        assert.notEqual(user.id, teacher.id);
        assert.ok(user.passwordHash && user.passwordHash !== password);
        assert.equal(user.password, undefined);
        assert.equal(user.confirmPassword, undefined);
        const expected = { id: user.id, name: "測試同學", email: "new@example.com", role: "student" };
        assert.deepEqual(await created.json(), { success: true, user: expected, reviewStatus: "pending" });
        assert.equal(user.studentNumber, "00A-235");
        assert.equal(user.reviewStatus, "pending");
        assert.equal((await request("register", { ...registration, email: "other@example.com" })).status, 409);
        assert.equal((await request("register", { ...registration, studentNumber: "123456789" })).status, 409);
        const pending = await admin("pending");
        assert.ok(pending.includes(user.id) && pending.includes(user.studentNumber) && !pending.includes(teacher.email));
        assert.ok((await admin("search", "00a-235")).includes(user.email));
        assert.match(await admin("approve", user.id), /--confirm/);
        await assert.rejects(admin("enable", user.id, "--confirm"), /尚待審核/);
        await assert.rejects(admin("reset-password", user.id, "--confirm"), /尚待審核/);
        const blocked = await request("login", { email: user.email, password });
        assert.equal(blocked.status, 403);
        assert.equal(blocked.headers.get("set-cookie"), null);
        assert.match((await blocked.json()).message, /審核/);
        assert.equal(await db.collection("sessions").countDocuments({ userId: user.id }), 0);
        await admin("approve", user.id, "--confirm");
        await assert.rejects(admin("reject", user.id, "--confirm"));
        assert.ok(!(await admin("pending")).includes(user.id));
        const login = await request("login", { email: user.email, password });
        assert.deepEqual(await login.json(), { success: true, user: expected });
        const cookie = login.headers.get("set-cookie").split(";")[0];
        const me = await (await request("me", undefined, cookie)).json();
        assert.equal(me.user.studentNumber, "00A-235");
        const changed = await request("name", { name: "新姓名", studentNumber: "other" }, cookie);
        assert.equal((await changed.json()).user.studentNumber, "00A-235");
        assert.match(await admin("history", user.id), /核准註冊申請/);
    });

    // 退回後用原資料重送，確認舊識別碼失效且並行審核僅一次成功。
    await t.test("退回釋出學號及 Email，重送後舊申請 ID 不能再核准", async () => {
        const data = { ...registration, studentNumber: "00001234", email: "retry@example.com" };
        const first = (await (await request("register", data)).json()).user;
        assert.match(await admin("reject", first.id), /--confirm/);
        assert.equal((await request("register", data)).status, 409);
        await admin("reject", first.id, "--confirm");
        assert.match(await admin("history", first.id), /退回註冊申請/);
        const second = (await (await request("register", data)).json()).user;
        assert.notEqual(first.id, second.id);
        await assert.rejects(admin("approve", first.id, "--confirm"));
        assert.equal((await request("login", { email: data.email, password })).status, 403);
        await assert.rejects(admin("reject", teacher.id, "--confirm"));
        await assert.rejects(admin("approve", accounts[1].id, "--confirm"));
        const decisions = await Promise.allSettled([
            admin("approve", second.id, "--confirm"), admin("reject", second.id, "--confirm")
        ]);
        // 篩出成功的審核操作，確認並行核准與退回只完成一項。
        assert.equal(decisions.filter(r => r.status === "fulfilled").length, 1);
        assert.equal(await db.collection("accountActions").countDocuments({ userId: second.id }), 1);
    });

    // 以缺漏及重複編號測試教師註冊，再核對核准前後的登入權限。
    await t.test("教師必填唯一教職員編號，主控核准後才可登入", async () => {
        const email = "new-teacher@example.com";
        const data = { ...registration, name: "測試教師", email, role: "teacher", staffNumber: " t-001 " };
        const response = await request("register", data);
        assert.equal(response.status, 201);
        const user = await db.collection("users").findOne({ email });
        assert.equal(user.staffNumber, "T-001");
        assert.equal(user.studentNumber, undefined);
        assert.equal(user.reviewStatus, "pending");
        assert.equal(user.disabled, true);
        assert.equal(user.reviewExpiresAt - user.createdAt, 7 * 86400000);
        assert.equal((await request("register", { ...data, email: "dup@example.com", staffNumber: "T-001" })).status, 409);
        assert.equal((await request("login", { email, password })).status, 403);
        assert.ok((await admin("pending")).includes(user.staffNumber));
        await admin("approve", user.id, "--confirm");
        assert.equal((await db.collection("users").findOne({ email })).reviewExpiresAt, undefined);
        const login = await request("login", { email, password });
        assert.equal((await login.json()).user.role, "teacher");
        const cookie = login.headers.get("set-cookie").split(";")[0];
        assert.equal((await (await request("me", undefined, cookie)).json()).user.staffNumber, "T-001");
    });

    // 模擬申請過期，比對預覽與確認清理後保留的帳號。
    await t.test("過期申請無法核准，預覽不刪除，清理保留正常申請與正式帳號", async () => {
        const users = db.collection("users");
        const expired = (await (await request("register", {
            ...registration, email: "old@example.com", studentNumber: "S-OLD"
        })).json()).user;
        const valid = (await (await request("register", {
            ...registration, email: "current@example.com", studentNumber: "S-NEW"
        })).json()).user;
        await users.updateOne({ id: expired.id }, {
            $set: { createdAt: new Date(Date.now() - 8 * 86400000) }, $unset: { reviewExpiresAt: "" }
        });
        await assert.rejects(admin("approve", expired.id, "--confirm"), /過期/);
        assert.ok((await admin("cleanup-expired")).includes(expired.id));
        assert.ok(await users.findOne({ id: expired.id }));
        await admin("cleanup-expired", "--confirm");
        assert.equal(await users.findOne({ id: expired.id }), null);
        assert.ok(await users.findOne({ id: valid.id }));
        assert.ok(await users.findOne({ id: teacher.id }));
        assert.match(await admin("history", expired.id), /清理過期/);
        await admin("reject", valid.id, "--confirm");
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
        const profile = (await (await request("me", undefined, cookie)).json()).user;
        assert.ok(Number.isFinite(Date.parse(profile.createdAt)));
        assert.deepEqual(profile, { ...account, createdAt: profile.createdAt, createdAtEstimated: false });
        if (account.role === "teacher") {
            assert.equal((await request("logout", {}, cookie)).status, 200);
        } else {
            await db.collection("sessions").updateOne({ userId: account.id }, { $set: { expiresAt: new Date(0) } });
        }
        assert.equal((await request("me", undefined, cookie)).status, 401);
    }

    // 提交帳密並確認登入成功，取出 Cookie 供後續請求使用。
    async function signIn(email, password) {
        const response = await request("login", { email, password });
        assert.equal(response.status, 200);
        return response.headers.get("set-cookie").split(";")[0];
    }

    // 比對改名前後的個人資料，檢查可修改欄位與舊帳號日期來源。
    await t.test("個人資料只允許修改本人姓名，舊帳號以推估日期顯示", async () => {
        assert.equal((await request("name", { name: "新姓名" })).status, 401);
        assert.equal((await request("password", {})).status, 401);
        const cookie = await signIn(teacher.email, credentials.get(teacher.email));
        await db.collection("users").updateOne({ id: teacher.id }, { $unset: { createdAt: "" } });
        const { user } = await (await request("me", undefined, cookie)).json();
        assert.equal(user.createdAtEstimated, true);
        assert.equal(user.createdAt, teacher._id.getTimestamp().toISOString());
        for (const name of ["   ", "a".repeat(51), {}, null]) {
            assert.equal((await request("name", { name }, cookie)).status, 400);
        }
        const changed = await request("name", {
            name: "  王小明  ", id: accounts[1].id, role: "student", email: "other@example.com", passwordHash: "no"
        }, cookie);
        assert.equal(changed.status, 200);
        assert.deepEqual((await changed.json()).user, { ...user, name: "王小明" });
        assert.equal((await (await request("me", undefined, cookie)).json()).user.name, "王小明");
        assert.equal((await db.collection("users").findOne({ id: accounts[1].id })).name, accounts[1].name);
        assert.equal((await db.collection("users").findOne({ id: teacher.id })).passwordHash, teacher.passwordHash);
    });

    // 嘗試以錯誤密碼或無效新密碼更新，確認舊密碼與登入憑證仍可用。
    await t.test("密碼錯誤或新密碼不符規則時，保留原本密碼與登入狀態", async () => {
        const cookie = await signIn("new@example.com", password);
        const fields = { currentPassword: password, newPassword: "another-123", confirmPassword: "another-123" };
        for (const invalid of [
            { currentPassword: {} }, { newPassword: "short", confirmPassword: "short" },
            { newPassword: " ".repeat(8), confirmPassword: " ".repeat(8) },
            { newPassword: "x".repeat(129), confirmPassword: "x".repeat(129) },
            { confirmPassword: "not-the-same" }, { newPassword: password, confirmPassword: password }
        ]) {
            assert.equal((await request("password", { ...fields, ...invalid }, cookie)).status, 400);
        }
        const wrong = await request("password", { ...fields, currentPassword: "not-correct" }, cookie);
        assert.equal(wrong.status, 403);
        assert.equal(wrong.headers.get("set-cookie"), null);
        assert.equal((await request("me", undefined, cookie)).status, 200);
    });

    // 以多組憑證比對改密碼前後的狀態，驗證僅目標帳號的舊憑證失效。
    await t.test("改密碼會輪替憑證、撤銷其他裝置，不影響其他帳號", async () => {
        const email = "new@example.com";
        const first = await signIn(email, password);
        const second = await signIn(email, password);
        const other = await signIn(teacher.email, credentials.get(teacher.email));
        const before = await db.collection("users").findOne({ email });
        const newPassword = randomBytes(16).toString("hex");
        const fields = { currentPassword: password, newPassword, confirmPassword: newPassword, id: teacher.id };
        const changed = await request("password", fields, first);
        assert.equal(changed.status, 200);
        assert.deepEqual(await changed.json(), { success: true });
        const header = changed.headers.get("set-cookie");
        assert.match(header, /HttpOnly/);
        assert.match(header, /Max-Age=3600/);
        const fresh = header.split(";")[0];
        assert.notEqual(fresh, first);
        for (const old of [first, second]) {
            const previous = await request("me", undefined, old);
            assert.equal(previous.status, 401);
            assert.equal((await previous.json()).reason, "password_changed");
            assert.equal((await request("name", { name: "不應生效" }, old)).status, 401);
        }
        assert.equal((await request("me", undefined, other)).status, 200);
        assert.equal((await request("me", undefined, fresh)).status, 200);
        const stored = await db.collection("users").findOne({ email });
        assert.notEqual(stored.passwordHash, before.passwordHash);
        assert.ok(!JSON.stringify(stored).includes(newPassword));
        assert.equal(await db.collection("sessions").countDocuments({
            userId: before.id, revokedReason: { $exists: false }
        }), 1);
        assert.equal((await request("login", { email, password })).status, 401);
        await signIn(email, newPassword);
        // 模擬較早已驗證舊密碼、較晚才寫入的登入憑證。
        await db.collection("sessions").updateMany({ userId: before.id }, { $unset: { passwordVersion: "" } });
        assert.equal((await request("me", undefined, fresh)).status, 401);
    });

    const student = accounts[1];
    const original = credentials.get(student.email);
    const sessions = db.collection("sessions");
    const actions = db.collection("accountActions");
    // 對臨時資料庫執行帳號管理指令，回傳終端輸出供斷言檢查。
    async function admin(...args) {
        const { stdout } = await promisify(execFile)(process.execPath, [require.resolve("../backend/user-cli"), ...args], {
            env: { ...process.env, MONGODB_URI: mongo.getUri(), MONGODB_DB: db.databaseName }
        });
        return stdout;
    }

    // 連續輸錯密碼並模擬鎖定到期，檢查等待秒數和成功登入後的失敗紀錄。
    await t.test("連錯五次鎖定 15 分鐘，冷卻後成功登入清除紀錄", async () => {
        const failures = db.collection("loginFailures");
        const key = require("../backend/limits").failureKey(student.email);
        const correct = { email: student.email, password: original };
        const wrong = { email: student.email.toUpperCase(), password: "wrong-password" };
        for (let i = 0; i < 4; i++) assert.equal((await request("login", wrong)).status, 401);
        const locked = await request("login", wrong);
        assert.equal(locked.status, 429);
        const seconds = Number(locked.headers.get("retry-after"));
        assert.ok(seconds > 890 && seconds <= 900);
        assert.equal((await locked.json()).retryAfter, seconds);
        assert.equal((await request("login", correct)).status, 429);
        await failures.updateOne({ _id: key }, { $set: { expiresAt: new Date(0) } });
        assert.equal((await request("login", wrong)).status, 401);
        assert.equal((await failures.findOne({ _id: key })).count, 1);
        const login = await request("login", correct);
        assert.equal(login.status, 200);
        assert.equal(await failures.findOne({ _id: key }), null);
        await request("logout", {}, login.headers.get("set-cookie").split(";")[0]);
    });

    // 調整新舊憑證期限並嘗試續期，確認不會超出原有上限。
    await t.test("八小時上限與舊版憑證無法再延長", async () => {
        const cookie = await signIn(student.email, original);
        const filter = { userId: student.id };
        const row = await sessions.findOne(filter, { sort: { absoluteExpiresAt: -1 } });
        assert.ok(row.absoluteExpiresAt.getTime() > Date.now() + 8 * 3600000 - 10000);
        const deadline = new Date(Date.now() + 120000);
        await sessions.updateMany(filter, { $set: { absoluteExpiresAt: deadline } });
        const renewal = await request("renew", {}, cookie);
        assert.equal(renewal.headers.get("x-session-final"), "true");
        assert.equal((await renewal.json()).expiresAt, deadline.toISOString());
        await sessions.updateMany(filter, { $unset: { absoluteExpiresAt: "" } });
        assert.equal((await (await request("renew", {}, cookie)).json()).expiresAt, deadline.toISOString());
        await sessions.updateMany(filter, { $set: { absoluteExpiresAt: new Date(0) } });
        assert.equal((await request("me", undefined, cookie)).status, 401);
        assert.equal((await request("renew", {}, cookie)).status, 401);
        await sessions.deleteMany(filter);
    });

    // 比對查詢與主動續期前後的期限，並測試失效憑證遭拒。
    await t.test("只有有效憑證可主動續期，查詢不會延長期限", async () => {
        const cookie = await signIn(student.email, original);
        const filter = { userId: student.id };
        const soon = new Date(Date.now() + 200000);
        await sessions.updateMany(filter, { $set: { expiresAt: soon } });
        const response = await request("me", undefined, cookie);
        const left = Number(response.headers.get("X-Session-Remaining"));
        assert.ok(left > 0 && left <= 200000);
        assert.equal((await sessions.findOne(filter)).expiresAt.getTime(), soon.getTime());
        const renewed = await request("renew", {}, cookie);
        assert.equal(renewed.status, 200);
        assert.ok(Number(renewed.headers.get("X-Session-Remaining")) > 3590000);
        assert.ok(Date.parse((await renewed.json()).expiresAt) > Date.now() + 3590000);
        assert.match(renewed.headers.get("set-cookie"), /HttpOnly/);
        await sessions.updateMany(filter, { $set: { expiresAt: new Date(0) } });
        const expired = await request("renew", {}, cookie);
        assert.equal(expired.status, 401);
        assert.equal((await expired.json()).reason, "expired");
    });

    // 比對預覽與執行管理指令後的帳號及憑證，確認異動範圍。
    await t.test("主控查詢與預覽不改資料，停用、恢復及強制登出只作用於目標帳號", async () => {
        const first = await signIn(student.email, original);
        const second = await signIn(student.email, original);
        const other = await signIn(teacher.email, credentials.get(teacher.email));
        const directory = await admin("list");
        assert.ok(directory.includes(student.email) && directory.includes(teacher.email));
        assert.doesNotMatch(directory, /passwordHash|passwordVersion/);
        for (const key of [student.id, student.name, student.email.toUpperCase()]) {
            const found = await admin("search", key);
            assert.ok(found.includes(student.email) && !found.includes(teacher.email));
        }
        await assert.rejects(admin("disable", student.id, "--yes"));
        await assert.rejects(admin("disable", "unknown", "--confirm"));
        for (const action of ["disable", "enable", "logout", "reset-password"]) {
            assert.match(await admin(action, student.id), /--confirm/);
        }
        assert.equal(await actions.countDocuments({ userId: student.id }), 0);
        assert.equal((await request("me", undefined, first)).status, 200);
        await admin("disable", student.id, "--confirm");
        for (const cookie of [first, second]) {
            assert.equal((await (await request("me", undefined, cookie)).json()).reason, "disabled");
            assert.equal((await request("renew", {}, cookie)).status, 401);
        }
        assert.equal((await request("login", { email: student.email, password: original })).status, 403);
        assert.equal((await request("me", undefined, other)).status, 200);
        await admin("enable", student.id, "--confirm");
        assert.equal((await request("me", undefined, first)).status, 401);
        const fresh = await signIn(student.email, original);
        await admin("logout", student.id, "--confirm");
        assert.equal((await (await request("me", undefined, fresh)).json()).reason, "admin_logout");
        assert.equal((await request("me", undefined, other)).status, 200);
        const log = await actions.find({ userId: student.id }).sort({ changedAt: 1 }).toArray();
        // 按紀錄順序取出操作名稱，核對停用、恢復與強制登出的順序。
        assert.deepEqual(log.map(row => row.action), ["disable", "enable", "logout"]);
        // 逐筆確認管理紀錄含有操作者，且異動時間為日期物件。
        assert.ok(log.every(row => row.operator && row.changedAt instanceof Date));
        assert.match(await admin("history", student.id), /強制登出/);
    });

    // 模擬過期和並行登入，驗證臨時密碼只能使用一次及改密碼前的限制。
    await t.test("臨時密碼限時且並行登入只能用一次，修改前不可讀課程、改名或續期", async () => {
        const email = student.email;
        const old = await signIn(email, original);
        // 執行管理員重設密碼指令，從輸出擷取新核發的臨時密碼。
        async function issue() {
            const output = await admin("reset-password", student.id, "--confirm");
            return output.match(/臨時密碼（僅顯示一次）\s+(\S+)/)[1];
        }
        const expired = await issue();
        assert.equal((await (await request("me", undefined, old)).json()).reason, "password_reset");
        assert.equal((await request("login", { email, password: original })).status, 401);
        await db.collection("users").updateOne({ id: student.id }, { $set: { temporaryUntil: new Date(0) } });
        assert.equal((await request("login", { email, password: expired })).status, 401);
        const temp = await issue();
        const stored = await db.collection("users").findOne({ id: student.id });
        assert.ok(stored.temporaryUntil > new Date() && stored.temporaryUntil - Date.now() <= 1800000);
        assert.ok(!JSON.stringify(stored).includes(temp));
        assert.ok(!JSON.stringify(await actions.find().toArray()).includes(temp));
        // 以同一組臨時密碼同時登入兩次，測試並行使用限制。
        const logins = await Promise.all([1, 2].map(() => request("login", { email, password: temp })));
        // 排序兩次登入的狀態碼，確認一次成功且一次遭拒。
        assert.deepEqual(logins.map(r => r.status).sort(), [200, 401]);
        // 找出成功的登入回應，取得受限憑證供後續測試。
        const success = logins.find(r => r.ok);
        assert.deepEqual(await success.json(), { success: true, mustChangePassword: true });
        const cookie = success.headers.get("set-cookie").split(";")[0];
        assert.deepEqual(await (await request("me", undefined, cookie)).json(), { success: true, mustChangePassword: true });
        assert.equal((await request("name", { name: "不應變更" }, cookie)).status, 403);
        assert.equal((await request("renew", {}, cookie)).status, 403);
        assert.equal((await fetch(base + "/api/courses", { headers: { cookie } })).status, 403);
        // 用受限憑證送出新密碼與確認欄位，供測試一致及不一致的輸入。
        const setPassword = (value, confirmPassword = value) =>
            request("password", { newPassword: value, confirmPassword }, cookie);
        assert.equal((await setPassword(temp)).status, 400);
        assert.equal((await setPassword("short")).status, 400);
        assert.equal((await setPassword("new-password", "mismatch")).status, 400);
        const replacement = randomBytes(18).toString("hex");
        const finished = await setPassword(replacement);
        assert.equal(finished.status, 200);
        const fresh = finished.headers.get("set-cookie").split(";")[0];
        assert.equal((await request("me", undefined, cookie)).status, 401);
        assert.equal((await fetch(base + "/api/courses", { headers: { cookie: fresh } })).status, 200);
        assert.equal((await request("login", { email, password: temp })).status, 401);
        await signIn(email, replacement);
    });

    // 在本機請求附上轉送標頭，檢查登入 Cookie 仍適用於 HTTP。
    await t.test("本機 HTTP 忽略轉送標頭，登入 Cookie 保持可用", async t => {
        const local = createApp(db, { api: 1 }).listen(0, "127.0.0.1");
        // 本機連線測試結束後關閉伺服器，釋放監聽連接埠。
        t.after(() => local.close());
        await once(local, "listening");
        const url = "http://127.0.0.1:" + local.address().port + "/api/auth/";
        const headers = { "X-Forwarded-Proto": "https", "X-Forwarded-For": "192.0.2.1" };
        const login = await fetch(url + "login", {
            method: "POST", headers: { ...headers, "Content-Type": "application/json" },
            body: JSON.stringify({ email: teacher.email, password: credentials.get(teacher.email) })
        });
        assert.equal(login.status, 200);
        assert.equal(login.headers.get("strict-transport-security"), null);
        assert.doesNotMatch(login.headers.get("set-cookie"), /; Secure/i);
        const next = await fetch(url + "me", { headers: { "X-Forwarded-For": "192.0.2.2" } });
        assert.equal(next.status, 429);
    });

    // 模擬代理轉送的連線協定，檢查登入、續期與登出的安全旗標。
    await t.test("代理模式要求 HTTPS，登入、續期和登出都保留 Secure", async t => {
        const { serverOptions } = require("../backend/server");
        const options = serverOptions({ HOST: "0.0.0.0", TRUST_PROXY: "1", NODE_ENV: "production" });
        const cloud = createApp(db, options).listen(0, "127.0.0.1");
        // 關閉代理模式的測試伺服器，結束安全連線案例。
        t.after(() => cloud.close());
        await once(cloud, "listening");
        const url = "http://127.0.0.1:" + cloud.address().port;
        assert.equal((await fetch(url + "/login.html")).status, 200);
        // 將自訂轉送標頭與帳號資料一起送出，模擬代理下的 POST 請求。
        const post = (action, body, headers) => fetch(url + "/api/auth/" + action, {
            method: "POST", headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify(body)
        });
        const data = { email: teacher.email, password: credentials.get(teacher.email) };
        for (const headers of [{}, { "X-Forwarded-Proto": "http" }]) {
            const blocked = await post("login", data, headers);
            assert.equal(blocked.status, 403);
            assert.equal(blocked.headers.get("set-cookie"), null);
            assert.equal(blocked.headers.get("strict-transport-security"), null);
        }
        const headers = { "X-Forwarded-Proto": "https", "X-Forwarded-For": "192.0.2.1" };
        for (const action of ["login", "renew", "logout"]) {
            const response = await post(action, action === "login" ? data : {}, headers);
            assert.equal(response.status, 200);
            assert.match(response.headers.get("strict-transport-security"), /max-age=\d+/);
            const cookie = response.headers.get("set-cookie");
            assert.match(cookie, /; Secure/i);
            assert.match(cookie, /; HttpOnly/i);
            assert.match(cookie, /; SameSite=Strict/i);
            headers.cookie = cookie.split(";")[0];
        }
    });

    // 變換轉送位址鏈，驗證限流只依最接近伺服器的來源 IP 計算。
    await t.test("代理模式只採信最近一跳提供的來源 IP，分開計算限額", async t => {
        const cloud = createApp(db, { trustProxy: true, api: 1 }).listen(0, "127.0.0.1");
        // 來源 IP 測試完成後關閉專用伺服器，避免限流計數延續。
        t.after(() => cloud.close());
        await once(cloud, "listening");
        const url = "http://127.0.0.1:" + cloud.address().port + "/api/auth/me";
        // 將指定 IP 清單帶入轉送標頭，查詢登入狀態並觀察限流結果。
        const check = ips => fetch(url, {
            headers: { "X-Forwarded-Proto": "https", "X-Forwarded-For": ips }
        });
        assert.equal((await check("192.0.2.1")).status, 401);
        assert.equal((await check("192.0.2.2")).status, 401);
        assert.equal((await check("192.0.2.3, 192.0.2.1")).status, 429);
    });
});

// 傳入不同環境設定，核對監聽位置、HTTPS 要求與錯誤處理。
test("本機與雲端監聽設定、HTTPS 要求及錯誤設定檢查", () => {
    const { serverOptions } = require("../backend/server");
    assert.deepEqual(serverOptions({}), {
        host: "127.0.0.1", port: 3000, trustProxy: false, requireHttps: false
    });
    assert.deepEqual(serverOptions({ HOST: "0.0.0.0", PORT: "10000", TRUST_PROXY: "1" }), {
        host: "0.0.0.0", port: 10000, trustProxy: true, requireHttps: true
    });
    assert.equal(serverOptions({ NODE_ENV: "production" }).requireHttps, true);
    assert.equal(serverOptions({ HOST: "0.0.0.0" }).requireHttps, true);
    // 傳入非數字的代理設定，確認設定解析會拒絕該值。
    assert.throws(() => serverOptions({ TRUST_PROXY: "true" }), /TRUST_PROXY/);
    // 將帶協定的網址當成主機名稱，確認解析時回報主機錯誤。
    assert.throws(() => serverOptions({ HOST: "http://localhost" }), /HOST/);
    // 指定超出範圍的連接埠，確認伺服器設定驗證失敗。
    assert.throws(() => serverOptions({ PORT: "65536" }), /PORT/);
});
