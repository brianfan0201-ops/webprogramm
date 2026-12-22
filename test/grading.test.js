"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const { MongoClient } = require("mongodb");
const { createApp } = require("../backend/app");
const { seedUsers, seedCourses } = require("../backend/seed");
const [teacher, student] = require("../backend/data/users.json");

// 建立多次繳交紀錄，以師生憑證驗證批改權限與成績查詢。
test("教師可批改作業，學生只能查詢自己的成績", async t => {
    const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const client = new MongoClient(mongo.getUri());
    const db = client.db("miniclass_grading_test");
    // 測試結束後關閉 MongoDB 連線並停止臨時副本集。
    t.after(async () => {
        await client.close();
        await mongo.stop();
    });

    const passwords = new Map();
    // 將範例信箱與密碼存入對照表，供師生分別登入測試。
    await seedUsers(db, (email, password) => passwords.set(email, password));
    await seedCourses(db);
    const submissionCollection = db.collection("assignmentSubmissions");
    // 依唯一性及索引欄位找到舊限制，供移除後建立多次繳交紀錄。
    const legacyUniqueIndex = (await submissionCollection.indexes()).find(index =>
        index.unique && index.key.assignmentId === 1 && index.key.studentId === 1 &&
        Object.keys(index.key).length === 2
    );
    if (legacyUniqueIndex) await submissionCollection.dropIndex(legacyUniqueIndex.name);
    await db.collection("courses").updateOne(
        { id: "course001" }, { $addToSet: { studentIds: student.id } }
    );
    await db.collection("assignments").insertOne({
        id: "grading-assignment-1", courseId: "course001", title: "小考", maxScore: 20,
        createdAt: new Date()
    });
    const firstSubmittedAt = new Date(Date.now() - 60 * 1000);
    const latestSubmittedAt = new Date();
    await submissionCollection.insertMany([
        {
            id: "grading-submission-1",
            submissionId: "grading-submission-1",
            requestId: "grading-request-1",
            assignmentId: "grading-assignment-1",
            courseId: "course001",
            studentId: student.id,
            status: "submitted",
            text: "第一次繳交內容",
            files: [],
            submittedAt: firstSubmittedAt
        },
        {
            id: "grading-submission-2",
            submissionId: "grading-submission-2",
            requestId: "grading-request-2",
            assignmentId: "grading-assignment-1",
            courseId: "course001",
            studentId: student.id,
            status: "submitted",
            text: "第二次繳交內容",
            files: [],
            submittedAt: latestSubmittedAt
        }
    ]);

    const server = createApp(db).listen(0, "127.0.0.1");
    await once(server, "listening");
    // 評分測試結束後關閉 HTTP 服務，釋放監聽連接埠。
    t.after(() => server.close());
    const base = "http://127.0.0.1:" + server.address().port + "/api";

    // 以範例帳號登入並核對狀態碼，從回應中取出身分憑證。
    async function login(account) {
        const response = await fetch(base + "/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: account.email, password: passwords.get(account.email) })
        });
        assert.equal(response.status, 200);
        return response.headers.get("set-cookie").split(";")[0];
    }

    // 帶入登入憑證和選用的評分內容，回傳狀態碼及解析後的資料。
    async function request(cookie, path, method = "GET", body) {
        const response = await fetch(base + "/grading" + path, {
            method,
            headers: { cookie, "Content-Type": "application/json" },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        return { status: response.status, body: await response.json() };
    }

    const teacherCookie = await login(teacher);
    const studentCookie = await login(student);
    const assignmentPath = "/teacher/courses/course001/assignments";

    // 以空白憑證查詢教師批改資料，確認回應要求登入。
    await t.test("未登入無法查看批改資料", async () => {
        const response = await request("", assignmentPath);
        assert.equal(response.status, 401);
    });

    // 查詢教師的課程作業，核對學生資料、最新內容與歷次繳交順序。
    await t.test("教師取得自己的作業及學生繳交內容", async () => {
        const response = await request(teacherCookie, assignmentPath);
        assert.equal(response.status, 200);
        assert.equal(response.body.assignments.length, 1);
        const gradingRows = response.body.assignments[0].submissions;
        assert.equal(gradingRows.length, 1);
        assert.equal(gradingRows[0].student.name, "陳同學");
        assert.equal(gradingRows[0].submission.text, "第二次繳交內容");
        assert.equal(gradingRows[0].submissions.length, 2);
        assert.deepEqual(
            // 依回傳次序取出繳交文字，驗證最新內容排在前面。
            gradingRows[0].submissions.map(submission => submission.text),
            ["第二次繳交內容", "第一次繳交內容"]
        );
        assert.equal(gradingRows[0].grade, null);
    });

    // 分別送出越界和有效分數，再以學生帳號核對儲存的成績與回饋。
    await t.test("教師只能提交範圍內的分數，學生可查到本人評分", async () => {
        const gradePath = "/assignments/grading-assignment-1/students/" + student.id + "/grade";
        const invalid = await request(teacherCookie, gradePath, "PUT", { score: 21, feedback: "超出配分" });
        assert.equal(invalid.status, 400);

        const saved = await request(teacherCookie, gradePath, "PUT", { score: 18, feedback: "答題完整" });
        assert.equal(saved.status, 200);
        assert.equal(saved.body.grade.score, 18);

        const ownGrades = await request(studentCookie, "/student/courses/course001/grades");
        assert.equal(ownGrades.status, 200);
        assert.equal(ownGrades.body.grades[0].grade.score, 18);
        assert.equal(ownGrades.body.grades[0].grade.feedback, "答題完整");
        assert.equal(ownGrades.body.grades[0].submittedAt, latestSubmittedAt.toISOString());
    });

    // 以學生身分或非授課教師操作批改功能，確認請求遭拒。
    await t.test("學生不可進入教師批改功能，教師不可批改其他課程", async () => {
        const studentAccess = await request(studentCookie, assignmentPath);
        assert.equal(studentAccess.status, 403);
        const otherCourse = await request(teacherCookie, "/teacher/courses/not-owned/assignments");
        assert.equal(otherCourse.status, 404);
        const studentWrite = await request(
            studentCookie,
            "/assignments/grading-assignment-1/students/" + student.id + "/grade",
            "PUT",
            { score: 10, feedback: "不應成功" }
        );
        assert.equal(studentWrite.status, 403);
    });
});
