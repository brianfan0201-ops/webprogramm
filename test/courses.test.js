"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const { getPeriods, changePeriod, schedule, draw } = require("../backend/periods");
const { MongoClient } = require("mongodb");
const { createApp } = require("../backend/app");
const { seedUsers, seedCourses } = require("../backend/seed");
const [teacher, student] = require("../backend/data/users.json");

// 以獨立資料庫和多組師生帳號測試課程管理、登記及分發流程。
test("使用獨立 MongoDB 驗證課程 API", async t => {
    const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const client = new MongoClient(mongo.getUri());
    const db = client.db("miniclass_test");
    const server = createApp(db).listen(0, "127.0.0.1");
    // 課程測試結束後依序關閉服務、資料庫連線與臨時副本集。
    t.after(async () => {
        server.close();
        await client.close();
        await mongo.stop();
    });
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api/";

    // 對臨時資料庫執行名單管理指令，取回輸出供驗證。
    async function runRoster(...args) {
        const { stdout } = await promisify(execFile)(process.execPath, [require.resolve("../backend/roster-cli"), ...args], {
            env: { ...process.env, MONGODB_URI: mongo.getUri(), MONGODB_DB: db.databaseName }
        });
        return stdout;
    }

    // 附帶 Cookie 發送 JSON 請求，核對狀態碼與成功標記。
    async function request(cookie, method, path, body, status = 200) {
        const response = await fetch(base + path, {
            method, headers: { cookie, "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        const result = await response.json();
        assert.equal(response.status, status, method + " " + path + " " + (result.message || ""));
        assert.equal(result.success, response.ok);
        return { result, cookie: response.headers.get("set-cookie")?.split(";")[0] };
    }

    // 以指定帳密登入，將取得的 Cookie 綁定到課程請求函式。
    async function login(email, password) {
        const { cookie } = await request("", "POST", "auth/login", { email, password });
        // 沿用登入憑證呼叫指定課程路徑，並傳入預期的回應狀態。
        return (method, path = "", body, status) =>
            // 從共用請求的回傳值取出 JSON 結果，供課程測試比對。
            request(cookie, method, "courses" + path, body, status).then(r => r.result);
    }

    const passwords = new Map();
    // 將範例帳號密碼按信箱保存，供測試時分別登入。
    await seedUsers(db, (email, password) => passwords.set(email, password));
    assert.equal(await seedCourses(db), 5);
    const owner = await login(teacher.email, passwords.get(teacher.email));
    let learner = await login(student.email, passwords.get(student.email));
    const others = {};
    // 以確認參數執行帳號管理指令，變更臨時資料庫內的測試帳號。
    async function manage(action, id) {
        await promisify(execFile)(process.execPath, [require.resolve("../backend/user-cli"), action, id, "--confirm"], {
            env: { ...process.env, MONGODB_URI: mongo.getUri(), MONGODB_DB: db.databaseName }
        });
    }
    for (const role of ["teacher", "student"]) {
        const email = role + "2@example.com";
        const password = randomUUID();
        const { result } = await request("", "POST", "auth/register", {
            role, email, password, confirmPassword: password, name: role, staffNumber: "T-1002", studentNumber: "0001002"
        }, 201);
        await manage("approve", result.user.id);
        others[role] = await login(email, password);
    }

    // 比對匿名、教師與學生的回應，確認課程範圍與可見欄位。
    await t.test("未登入不可存取，師生只看到自己的課程", async () => {
        await request("", "GET", "courses", undefined, 401);
        await request("", "POST", "courses/join", { code: "SYS310" }, 401);
        assert.equal((await owner("GET")).courses.length, 5);
        const { courses } = await learner("GET");
        assert.equal(courses.length, 3);
        // 逐門確認學生能看到教師姓名，且看不到加入代碼和成員名單。
        assert.ok(courses.every(c => !c.code && !c.studentIds && !c.students && c.teacherName === teacher.name));
        assert.deepEqual((await others.teacher("GET")).courses, []);
        assert.deepEqual((await others.student("GET")).courses, []);
        await learner("GET", "/course004", undefined, 404);
        await learner("GET", "/course001/members", undefined, 403);
        await owner("POST", "/join", { code: "SYS310" }, 403);
        await learner("POST", "/join", { code: {} }, 400);
        await learner("POST", "/join", { code: "SYS310", roundId: "closed" }, 403);
        await learner("POST", "/join", { courseId: "course004", roundId: "closed" }, 403);
    });

    const fields = { name: "  計算機網路  ", description: "網路協定" };
    await owner("POST", "", fields, 403);
    await changePeriod(db, "create", "open");
    await owner("POST", "", { ...fields, capacity: 0 }, 400);
    await owner("POST", "", { ...fields, capacity: 1.5 }, 400);
    await learner("POST", "", fields, 403);
    await owner("POST", "", { ...fields, name: " " }, 400);
    await owner("POST", "", { ...fields, description: "x".repeat(1001) }, 400);
    const { course } = await owner("POST", "", {
        ...fields, teacherId: "other", studentIds: [student.id], code: "SYS310"
    }, 201);
    const path = "/" + course.id;
    assert.equal(course.name, fields.name.trim());
    assert.equal(course.teacherId, teacher.id);
    assert.equal(course.memberCount, 0);
    assert.match(course.code, /^[0-9A-Z]{6}$/);
    assert.match(course.number, /^CS\d+$/);
    assert.deepEqual((await owner("GET", path + "/members")).members, []);

    // 以另一位教師請求詳情、編輯、刪除及名單，逐項確認遭拒。
    await t.test("其他教師不能讀取、修改、刪除或查看名單", async () => {
        await others.teacher("GET", path, undefined, 404);
        await others.teacher("GET", path + "/members", undefined, 404);
        await others.teacher("PATCH", path, fields, 404);
        await others.teacher("DELETE", path, undefined, 404);
        await owner("PATCH", path, { studentIds: [student.id] }, 400);
    });

    // 分別切換開課與選課時段，讓登記人數等於名額並核對錄取結果。
    await t.test("選課時段與開課獨立，名額剛好時全員中選", async () => {
        await owner("PATCH", path, { capacity: 2 });
        await changePeriod(db, "create", "close");
        await owner("PATCH", path, { capacity: 3 }, 403);
        const { roundId } = await changePeriod(db, "select", "open");
        await learner("POST", "/join", { courseId: course.id }, 400);
        await learner("POST", "/join", { code: course.code, roundId: " " }, 400);
        await owner("POST", "", fields, 403);
        await learner("POST", "/join", { code: "XXXXXX", roundId }, 404);
        const catalog = (await learner("GET")).catalog;
        // 比對課程識別碼與部分課名，確認目錄包含新建立的課程。
        assert.ok(catalog.some(item => item.id === course.id && item.name.includes("網路")));
        // 逐項檢查課程目錄，確認未暴露待分發名單、代碼與修課名單。
        assert.ok(catalog.every(item => !item.pendingIds && !item.code && !item.studentIds));
        const join = { roundId, code: " " + course.code.toLowerCase() + " " };
        const [a, b] = await Promise.all([learner("POST", "/join", join), others.student("POST", "/join", { courseId: course.id, roundId })]);
        assert.equal(a.courseId, b.courseId);
        assert.equal(a.status, "pending");
        await learner("POST", "/join", join, 409);
        await learner("GET", path, undefined, 404);
        // 按識別碼找出剛登記的課程，確認目錄已標記為待分發。
        assert.ok((await learner("GET")).catalog.find(row => row.id === course.id).pending);
        assert.deepEqual((await owner("GET", path + "/members")).members, []);
        await owner("DELETE", path, undefined, 409);
        await changePeriod(db, "create", "open");
        await owner("PATCH", path, { capacity: 3 }, 409);
        await changePeriod(db, "select", "close");
        const [result] = (await learner("GET")).results;
        assert.ok(result.won && !result.lottery && !result.studentId);
        await owner("PATCH", path, { capacity: 1 }, 409);
        const { members } = await owner("GET", path + "/members");
        assert.equal(members.length, 2);
        // 排序並比對每位成員的欄位名稱，確認只回傳識別碼、姓名與信箱。
        assert.ok(members.every(m => Object.keys(m).sort().join(",") === "email,id,name"));
        // 在正式名單比對信箱，確認範例學生已錄取。
        assert.ok(members.some(m => m.email === student.email));
        await learner("PATCH", path, fields, 403);
        await learner("DELETE", path, undefined, 403);
    });

    // 讓登記人數超過名額並重複關閉時段，核對抽籤結果與個人可見範圍。
    await t.test("超額時只抽剩餘名額，重複關閉不重抽，只有本人看得到結果", async () => {
        const { course: limited } = await owner("POST", "", { ...fields, capacity: 1 }, 201);
        const { roundId } = await changePeriod(db, "select", "open");
        const registration = { courseId: limited.id, roundId };
        await learner("POST", "/join", registration);
        await others.student("POST", "/join", registration);
        await Promise.all([changePeriod(db, "select", "close"), changePeriod(db, "select", "close")]);
        const results = await db.collection("enrollmentResults").find({ roundId }).toArray();
        assert.equal(results.length, 2);
        // 篩出中選紀錄，確認錄取人數等於唯一的剩餘名額。
        assert.equal(results.filter(r => r.won).length, 1);
        const roster = await owner("GET", "/" + limited.id + "/members");
        assert.equal(roster.members.length, 1);
        // 找出中選者識別碼，核對正式名單是否為同一人。
        assert.equal(roster.members[0].id, results.find(r => r.won).studentId);
        for (const person of [learner, others.student]) {
            const response = await person("GET");
            // 按本次梯次篩選個人結果，排除先前梯次的資料。
            const onlyMine = response.results.filter(r => r.roundId === roundId);
            assert.equal(onlyMine.length, 1);
            assert.ok(onlyMine[0].lottery);
            // 檢查修課清單是否含抽籤課程，核對實際資格與中選狀態。
            assert.equal(onlyMine[0].won, response.courses.some(item => item.id === limited.id));
            await person("GET", "/" + limited.id, undefined, onlyMine[0].won ? 200 : 404);
        }
        const next = await changePeriod(db, "select", "open");
        await learner("POST", "/join", registration, 409);
        await others.student("POST", "/join", { courseId: limited.id, roundId: next.roundId }, 409);
        await changePeriod(db, "select", "close");
        await owner("DELETE", "/" + limited.id, undefined, 409);
        await runRoster("remove", limited.number, roster.members[0].id, "--confirm");
        assert.deepEqual((await owner("GET", "/" + limited.id + "/members")).members, []);
        assert.equal(await db.collection("enrollmentResults").countDocuments({ roundId, won: true }), 1);
        await owner("DELETE", "/" + limited.id);
    });

    // 編輯課程並重新登入，再讀取正式名單確認修課資格未被覆寫。
    await t.test("編輯與再次登入不能覆寫正式名單", async () => {
        const updated = await owner("PATCH", path, { name: "電腦網路", code: "SYS310", studentIds: [] });
        assert.equal(updated.course.code, course.code);
        assert.equal(updated.course.description, fields.description);
        assert.equal(updated.course.memberCount, 2);
        const anotherSession = await login(student.email, passwords.get(student.email));
        const detail = (await anotherSession("GET", path)).course;
        assert.equal(detail.name, "電腦網路");
        assert.equal(detail.code, undefined);
        assert.equal(detail.studentIds, undefined);
        await owner("DELETE", path, undefined, 409);
    });

    // 比對管理員退選及移除前後的名單與紀錄，驗證其他學生不受影響。
    await t.test("正式名單只允許主控代辦退選或移除，保留結果且不影響其他學生", async () => {
        // 從首頁的名單異動資料篩出指定課程，供逐項核對操作。
        const changesForCourse = data => data.changes.filter(row => row.courseId === course.id);
        for (const account of [teacher, student]) {
            const { cookie } = await request("", "POST", "auth/login", {
                email: account.email, password: passwords.get(account.email)
            });
            for (const [method, route] of [["POST", "/drop"], ["DELETE", "/members/" + student.id]]) {
                const response = await fetch(base + "courses" + path + route, {
                    method, headers: { cookie, "Content-Type": "application/json" }
                });
                assert.equal(response.status, 404);
            }
        }
        assert.match(await runRoster("courses"), new RegExp(course.number));
        assert.ok((await runRoster("list", course.number)).includes(student.email));
        assert.match(await runRoster("withdraw", course.number, student.id), /--confirm/);
        await assert.rejects(runRoster("remove", course.number, student.id, "--yes"));
        await assert.rejects(runRoster("remove", course.number, teacher.id, "--confirm"));
        assert.equal((await owner("GET", path)).course.memberCount, 2);
        assert.deepEqual(changesForCourse(await learner("GET")), []);

        await runRoster("withdraw", course.number, student.id, "--confirm");
        await assert.rejects(runRoster("withdraw", course.number, student.id, "--confirm"));
        const dashboard = await learner("GET");
        // 查找原課程的中選紀錄，確認退選仍保留歷史結果。
        assert.ok(dashboard.results.some(row => row.courseId === course.id && row.won));
        // 確認退選後課程回到目錄，且修課人數已減為一人。
        assert.ok(dashboard.catalog.some(row => row.id === course.id && row.memberCount === 1));
        const changes = changesForCourse(dashboard);
        // 取出異動類型，確認該生只留下退選紀錄。
        assert.deepEqual(changes.map(row => row.action), ["withdraw"]);
        assert.ok(changes[0].changedAt && !changes[0].studentId);
        assert.deepEqual(changesForCourse(await others.student("GET")), []);
        await learner("GET", path, undefined, 404);
        await others.student("GET", path);
        await owner("DELETE", path, undefined, 409);
        const [other] = (await owner("GET", path + "/members")).members;
        await runRoster("remove", course.number, other.id, "--confirm");
        // 讀取另一位學生的異動類型，確認只記錄管理移除。
        assert.deepEqual(changesForCourse(await others.student("GET")).map(row => row.action), ["remove"]);
        await others.student("GET", path, undefined, 404);
        assert.deepEqual((await owner("GET", path + "/members")).members, []);
        await owner("DELETE", path);
        await learner("GET", path, undefined, 404);
        await owner("GET", path + "/members", undefined, 404);
        await learner("POST", "/join", { code: course.code, roundId: "closed" }, 403);
        const { roundId } = await changePeriod(db, "select", "open");
        await learner("POST", "/join", { code: course.code, roundId }, 404);
        await changePeriod(db, "select", "close");
        assert.equal((await owner("GET")).courses.length, 5);
    });

    // 測試跨人與跨梯次取消，再重新登記及取消，核對截止分發結果。
    await t.test("僅可取消自己當期的待分發登記，截止前可重登，取消者不參與分發", async () => {
        const cancel = "/course005/cancel";
        const { roundId } = await changePeriod(db, "select", "open");
        const join = { courseId: "course005", roundId };
        await request("", "POST", "courses" + cancel, { roundId }, 401);
        await owner("POST", cancel, { roundId }, 403);
        await learner("POST", "/course001/cancel", { roundId }, 409);
        await learner("GET", "/course001");
        await learner("POST", "/join", join);
        await learner("POST", cancel, {}, 400);
        await learner("POST", cancel, { roundId: randomUUID() }, 409);
        await others.student("POST", cancel, { roundId, studentId: student.id }, 409);
        await assert.rejects(runRoster("withdraw", "CS320", student.id, "--confirm"), /不在正式修課名單/);
        assert.equal((await learner("POST", cancel, { roundId })).status, "cancelled");
        await learner("POST", cancel, { roundId }, 409);
        await learner("POST", "/join", join);
        await others.student("POST", "/join", join);
        await learner("POST", cancel, { roundId });
        assert.equal((await owner("GET", "/course005")).course.pendingCount, 1);
        await changePeriod(db, "select", "close");
        await others.student("POST", cancel, { roundId }, 403);
        assert.equal(await db.collection("enrollmentResults").countDocuments({ roundId }), 1);
        // 查找當期分發紀錄，確認取消登記者未參與分發。
        assert.ok(!(await learner("GET")).results.some(row => row.roundId === roundId));
        await others.student("GET", "/course005");
        const next = await changePeriod(db, "select", "open");
        await learner("POST", "/join", { courseId: join.courseId, roundId: next.roundId });
        await learner("POST", cancel, { roundId }, 409);
        await learner("POST", cancel, { roundId: next.roundId });
        await changePeriod(db, "select", "close");
    });

    // 修改範例課程並完成選課，再次匯入後比對課程與修課名單。
    await t.test("重新匯入不覆寫範例課程的修改和選課", async () => {
        await owner("PATCH", "/course004", { name: "進階作業系統" });
        const { roundId } = await changePeriod(db, "select", "open");
        await learner("POST", "/join", { code: "SYS310", roundId });
        await changePeriod(db, "select", "close");
        // 查詢指定課程的中選紀錄，確認名額足夠時未進行抽籤。
        assert.ok((await learner("GET")).results.some(r => r.courseId === "course004" && r.won && !r.lottery));
        assert.equal(await seedCourses(db), 0);
        const { course } = await learner("GET", "/course004");
        assert.equal(course.name, "進階作業系統");
        assert.equal(course.memberCount, 1);
    });

    // 在分發前停用並恢復學生，核對待分發清單與結算資格。
    await t.test("停用清空待分發，結算排除失格者，恢復不自動補登", async () => {
        const { roundId } = await changePeriod(db, "select", "open");
        const courses = db.collection("courses");
        const join = { courseId: "course005", roundId };
        await learner("POST", "/join", join);
        await manage("disable", student.id);
        assert.equal(await courses.countDocuments({ pendingIds: student.id }), 0);
        assert.ok(await courses.findOne({ id: "course004", studentIds: student.id }));
        await learner("POST", "/join", join, 401);
        // 模擬舊版留下的無效登記，驗證空名單也能安全結算。
        await courses.updateOne({ id: join.courseId }, { $set: { pendingIds: [student.id, teacher.id, "missing"] } });
        await changePeriod(db, "select", "close");
        assert.equal(await db.collection("enrollmentResults").countDocuments({ roundId }), 0);
        assert.deepEqual((await courses.findOne({ id: join.courseId })).pendingIds, []);
        await manage("enable", student.id);
        learner = await login(student.email, passwords.get(student.email));
        const next = await changePeriod(db, "select", "open");
        await learner("POST", "/join", { ...join, roundId: next.roundId });
        await learner("POST", "/course005/cancel", { roundId: next.roundId });
        await changePeriod(db, "select", "close");
    });

    // 模擬開放前、起訖點和跨日時間，檢查時段邊界、補結算及重複排程。
    await t.test("排程起點包含、終點不包含，跨日後補結算並排入下一輪", async () => {
        const start = new Date("2039-03-01T00:00:00+08:00");
        const end = new Date("2039-03-01T02:00:00+08:00");
        // 固定時鐘在開始前一毫秒，測試尚未開放的狀態。
        const before = () => new Date(start.getTime() - 1);
        const range = schedule("2039-03-01 00:00", "2039-03-01 02:00", "7", before());
        await changePeriod(db, "create", "close");
        await changePeriod(db, "create", "schedule", range, before);
        await changePeriod(db, "select", "schedule", range, before);
        assert.equal((await getPeriods(db, before)).select.open, false);
        await learner("POST", "/join", { code: "SQL320", roundId: "closed" }, 403);
        await owner("POST", "", fields, 403);
        // 將查詢時間設為開始瞬間，確認時段立即開放。
        const state = await getPeriods(db, () => start);
        assert.ok(state.create.open && state.select.open);
        await db.collection("courses").updateOne({ id: "course005" }, { $set: { pendingIds: [student.id] } });
        // 將查詢時間設為截止瞬間，驗證當期關閉與下期排程。
        const after = await getPeriods(db, () => end);
        assert.equal(after.select.open, false);
        assert.equal(after.create.open, false);
        assert.equal(after.select.startAt.toISOString(), "2039-03-07T16:00:00.000Z");
        const result = await db.collection("enrollmentResults").findOne({ roundId: state.select.roundId });
        assert.equal(result.won, true);
        // 模擬跨越多輪後才查詢，確認排程跳過已過期的梯次。
        const later = await getPeriods(db, () => new Date("2039-03-22T01:00:00+08:00"));
        assert.equal(later.select.open, true);
        assert.equal(await db.collection("enrollmentResults").countDocuments({ roundId: state.select.roundId }), 1);
    });
});

// 傳入無效日期、重疊排程與不同名額，核對例外及抽籤結果。
test("GMT+8 及名額邊界", () => {
    // 使用不存在的二月三十日，確認排程拒絕自動進位的日期。
    assert.throws(() => schedule("2039-02-30 12:00", "2039-03-03 12:00"));
    // 將結束時間設在開始之前，確認排程拒絕顛倒的時間範圍。
    assert.throws(() => schedule("2039-01-01 12:00", "2039-01-01 11:00"));
    // 讓重複間隔短於單次時段，確認排程拒絕重疊。
    assert.throws(() => schedule("2039-01-01 12:00", "2039-01-03 12:00", "1"));
    assert.deepEqual(draw(["A", "B"], 2), ["A", "B"]);
    assert.deepEqual(draw(["A", "B"], 0), []);
    assert.equal(new Set(draw(["A", "B", "C"], 2)).size, 2);
});
