"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const { MongoClient } = require("mongodb");
const { createApp } = require("../backend/app");
const { seedUsers, seedCourses } = require("../backend/seed");
const accounts = require("../backend/data/users.json");

test("作業與繳交資料使用 MongoDB 並受課程權限限制", async t => {
    const mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    const client = new MongoClient(mongo.getUri());
    const db = client.db("assignments_test");
    const server = createApp(db).listen(0, "127.0.0.1");
    t.after(async () => {
        server.close();
        await client.close();
        await mongo.stop();
    });
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api/";
    const passwords = new Map();
    await seedUsers(db, (email, password) => passwords.set(email, password));
    await seedCourses(db);

    async function request(cookie, method, path, body, status = 200) {
        const headers = { cookie };
        const options = { method, headers };
        if (body !== undefined) {
            headers["Content-Type"] = "application/json";
            options.body = JSON.stringify(body);
        }
        const response = await fetch(base + path, options);
        const result = await response.json();
        assert.equal(response.status, status, method + " " + path + ": " + (result.message || ""));
        return { result, response };
    }

    async function login(account) {
        const { response } = await request("", "POST", "auth/login", {
            email: account.email,
            password: passwords.get(account.email)
        });
        return response.headers.get("set-cookie").split(";")[0];
    }

    async function upload(cookie, path, filename, content, status = 201) {
        const response = await fetch(base + path, {
            method: "POST",
            headers: {
                cookie,
                "Content-Type": "application/octet-stream",
                "X-File-Name": encodeURIComponent(filename)
            },
            body: Buffer.from(content)
        });
        const result = await response.json();
        assert.equal(response.status, status, "POST " + path + ": " + (result.message || ""));
        return result;
    }

    const teacher = await login(accounts.find(account => account.role === "teacher"));
    const student = await login(accounts.find(account => account.role === "student"));

    await request("", "GET", "assignments/course/course001", undefined, 401);
    await request(teacher, "GET", "assignments/unknown/path", undefined, 404);
    const before = await request(teacher, "GET", "assignments/course/course001");
    assert.deepEqual(before.result.assignments, []);

    const dueAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const created = await request(teacher, "POST", "assignments", {
        courseId: "course001",
        title: "MongoDB 作業",
        description: "請提交文字或檔案。",
        dueAt
    }, 201);
    const assignment = created.result.assignment;
    assert.equal(assignment.title, "MongoDB 作業");

    await request(student, "POST", "assignments", {
        courseId: "course001", title: "無權限", description: "無權限", dueAt
    }, 403);
    await request(student, "GET", "assignments/course/course004", undefined, 404);
    await request(student, "GET", "assignments/" + assignment.id + "/submissions", undefined, 200);
    await request(student, "POST", "assignments/" + assignment.id + "/submissions", { text: "" }, 400);

    await upload(teacher, "assignments/" + assignment.id + "/attachments", "說明.pdf", "assignment attachment");
    const details = await request(student, "GET", "assignments/" + assignment.id);
    const attachment = details.result.assignment.attachments[0];
    assert.equal(attachment.filename, "說明.pdf");
    const attachmentResponse = await fetch(base + "assignments/files/" + attachment.id, {
        headers: { cookie: student }
    });
    assert.equal(attachmentResponse.status, 200);
    assert.equal(Buffer.from(await attachmentResponse.arrayBuffer()).toString(), "assignment attachment");

    await upload(student, "assignments/" + assignment.id + "/submissions/files", "繳交.pdf", "student file");
    await request(student, "POST", "assignments/" + assignment.id + "/submissions", { text: "完成說明" });
    const studentSubmission = await request(student, "GET", "assignments/" + assignment.id + "/submissions");
    assert.equal(studentSubmission.result.submissions.length, 1);
    assert.equal(studentSubmission.result.submissions[0].text, "完成說明");
    assert.equal(studentSubmission.result.submissions[0].files[0].filename, "繳交.pdf");
    const teacherSubmissions = await request(teacher, "GET", "assignments/" + assignment.id + "/submissions");
    assert.equal(teacherSubmissions.result.submissions.length, 1);
    const submissionFile = teacherSubmissions.result.submissions[0].files[0];
    const submissionFileResponse = await fetch(base + "assignments/files/" + submissionFile.id, {
        headers: { cookie: teacher }
    });
    assert.equal(submissionFileResponse.status, 200);
    assert.equal(Buffer.from(await submissionFileResponse.arrayBuffer()).toString(), "student file");

    const expired = await request(teacher, "POST", "assignments", {
        courseId: "course001",
        title: "已截止作業",
        description: "期限測試。",
        dueAt: new Date(Date.now() - 60 * 1000).toISOString()
    }, 201);
    await request(student, "POST", "assignments/" + expired.result.assignment.id + "/submissions", {
        text: "逾期"
    }, 409);

    const listing = await request(student, "GET", "assignments/course/course001");
    const studentRow = listing.result.assignments.find(row => row.id === assignment.id);
    assert.equal(studentRow.submitted, true);
    assert.equal(studentRow.submittedCount, 1);
    assert.equal(await db.collection("assignmentSubmissions").countDocuments({
        assignmentId: assignment.id, studentId: accounts.find(account => account.role === "student").id
    }), 1);
});
