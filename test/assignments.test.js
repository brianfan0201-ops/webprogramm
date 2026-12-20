"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const { MongoClient, ObjectId } = require("mongodb");
const { createApp } = require("../backend/app");
const { ensureIndexes } = require("../backend/database");
const { seedUsers, seedCourses } = require("../backend/seed");
const { hashPassword } = require("../backend/password");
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
    await db.collection("users").updateOne(
        { id: accounts.find(account => account.role === "student").id },
        { $set: { studentNumber: "100" } }
    );
    const secondStudentPassword = "SecondStudent!123";
    const secondStudentAccount = {
        id: "user-second-student",
        name: "小明",
        email: "second-student@example.com",
        role: "student",
        studentNumber: "20",
        reviewStatus: "approved",
        disabled: false,
        createdAt: new Date(),
        passwordHash: await hashPassword(secondStudentPassword)
    };
    await db.collection("users").insertOne(secondStudentAccount);
    passwords.set(secondStudentAccount.email, secondStudentPassword);
    await db.collection("courses").updateOne(
        { id: "course001" },
        { $addToSet: { studentIds: secondStudentAccount.id } }
    );
    const secondTeacherPassword = "SecondTeacher!123";
    const secondTeacherAccount = {
        id: "user-second-teacher",
        name: "另一位教師",
        email: "second-teacher@example.com",
        role: "teacher",
        reviewStatus: "approved",
        disabled: false,
        createdAt: new Date(),
        passwordHash: await hashPassword(secondTeacherPassword)
    };
    await db.collection("users").insertOne(secondTeacherAccount);
    passwords.set(secondTeacherAccount.email, secondTeacherPassword);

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

    async function formalSubmit(cookie, assignmentId, text, fileIds = [], requestId = randomUUID(), status = 200) {
        return request(cookie, "POST", "assignments/" + assignmentId + "/submissions/submit", {
            text, fileIds, requestId
        }, status);
    }

    const teacher = await login(accounts.find(account => account.role === "teacher"));
    const secondTeacher = await login(secondTeacherAccount);
    const student = await login(accounts.find(account => account.role === "student"));
    const secondStudent = await login(secondStudentAccount);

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

    const updatedDueAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    await request(student, "PATCH", "assignments/" + assignment.id, {
        title: "學生不可修改",
        description: "學生不可修改",
        dueAt: updatedDueAt
    }, 403);
    await request(secondTeacher, "PATCH", "assignments/" + assignment.id, {
        title: "其他教師不可修改",
        description: "其他教師不可修改",
        dueAt: updatedDueAt
    }, 404);
    const updatedAssignment = await request(teacher, "PATCH", "assignments/" + assignment.id, {
        title: "修改後的作業標題",
        description: "修改後的作業說明",
        dueAt: updatedDueAt
    });
    assert.equal(updatedAssignment.result.assignment.title, "修改後的作業標題");
    assert.equal(updatedAssignment.result.assignment.description, "修改後的作業說明");
    assert.equal(new Date(updatedAssignment.result.assignment.dueAt).toISOString(), updatedDueAt);
    assert.equal(updatedAssignment.result.assignment.maxScore, 100);
    await request(teacher, "PATCH", "assignments/" + assignment.id, {
        title: "   ",
        description: "無效作業說明",
        dueAt: updatedDueAt
    }, 400);
    await request(teacher, "PATCH", "assignments/" + assignment.id, {
        title: "修改後的作業標題",
        description: "修改後的作業說明",
        dueAt: "invalid date"
    }, 400);
    const persistedAssignment = await request(student, "GET", "assignments/" + assignment.id);
    assert.equal(persistedAssignment.result.assignment.title, "修改後的作業標題");
    assert.equal(persistedAssignment.result.assignment.description, "修改後的作業說明");
    assert.equal(new Date(persistedAssignment.result.assignment.dueAt).toISOString(), updatedDueAt);

    await request(student, "POST", "assignments", {
        courseId: "course001", title: "無權限", description: "無權限", dueAt
    }, 403);
    await request(student, "GET", "assignments/course/course004", undefined, 404);
    await request(student, "GET", "assignments/" + assignment.id + "/submissions", undefined, 200);
    await request(student, "POST", "assignments/" + assignment.id + "/submissions", { text: "" }, 400);
    const emptySubmit = await fetch(base + "assignments/" + assignment.id + "/submissions/submit", {
        method: "POST",
        headers: { cookie: student }
    });
    assert.equal(emptySubmit.status, 400);

    await upload(teacher, "assignments/" + assignment.id + "/attachments", "說明.pdf", "assignment attachment");
    const details = await request(student, "GET", "assignments/" + assignment.id);
    const attachment = details.result.assignment.attachments[0];
    assert.equal(attachment.filename, "說明.pdf");
    const attachmentResponse = await fetch(base + "assignments/files/" + attachment.id, {
        headers: { cookie: student }
    });
    assert.equal(attachmentResponse.status, 200);
    assert.equal(Buffer.from(await attachmentResponse.arrayBuffer()).toString(), "assignment attachment");

    await request(student, "PATCH", "assignments/" + assignment.id + "/submissions/drafts/text", {
        text: "草稿說明"
    });
    const assignmentDraftFile = await upload(
        student, "assignments/" + assignment.id + "/submissions/drafts/files", "繳交.pdf", "draft file"
    );
    const legacyDraftFile = await upload(
        student, "assignments/" + assignment.id + "/submissions/files", "舊路徑.txt", "legacy endpoint"
    );
    await request(
        student,
        "DELETE",
        "assignments/" + assignment.id + "/submissions/drafts/files/" + legacyDraftFile.file.id,
        undefined,
        200
    );
    const assignmentFormalFile = await upload(
        student, "assignments/" + assignment.id + "/submissions/formal/files", "正式繳交.zip", "student file"
    );
    const assignmentSubmission = await formalSubmit(
        student, assignment.id, "正式說明", [assignmentFormalFile.file.id]
    );
    const studentSubmission = await request(student, "GET", "assignments/" + assignment.id + "/submissions");
    assert.equal(studentSubmission.result.submissions.length, 1);
    assert.equal(studentSubmission.result.submissions[0].text, "正式說明");
    assert.equal(studentSubmission.result.submissions[0].files[0].filename, "正式繳交.zip");
    assert.equal(studentSubmission.result.submissions[0].draftSnapshot.text, "草稿說明");
    assert.equal(studentSubmission.result.submissions[0].draftSnapshot.files[0].filename, "繳交.pdf");
    assert.equal(studentSubmission.result.draft, null);
    assert.equal(studentSubmission.result.notSubmitted, undefined);
    const teacherSubmissions = await request(teacher, "GET", "assignments/" + assignment.id + "/submissions");
    assert.equal(teacherSubmissions.result.submissions.length, 1);
    assert.deepEqual(
        teacherSubmissions.result.notSubmitted.map(student => student.id),
        [secondStudentAccount.id]
    );
    assert.deepEqual(
        Object.fromEntries(teacherSubmissions.result.students.map(student => [
            student.id, [student.submitted, student.submissionCount]
        ])),
        {
            [accounts.find(account => account.role === "student").id]: [true, 1],
            [secondStudentAccount.id]: [false, 0]
        }
    );
    const teacherStudentHistory = await request(
        teacher,
        "GET",
        "assignments/" + assignment.id + "/submissions/students/" +
            accounts.find(account => account.role === "student").id
    );
    assert.equal(teacherStudentHistory.result.submissionCount, 1);
    assert.equal(teacherStudentHistory.result.submissions[0].attemptNumber, 1);
    assert.equal(teacherStudentHistory.result.submissions[0].text, "正式說明");
    assert.equal(teacherStudentHistory.result.submissions[0].files[0].filename, "正式繳交.zip");
    assert.equal(teacherStudentHistory.result.submissions[0].draftSnapshot.text, "草稿說明");
    const unsubmittedStudentHistory = await request(
        teacher,
        "GET",
        "assignments/" + assignment.id + "/submissions/students/" + secondStudentAccount.id
    );
    assert.equal(unsubmittedStudentHistory.result.submissionCount, 0);
    assert.deepEqual(unsubmittedStudentHistory.result.submissions, []);
    await request(
        student,
        "GET",
        "assignments/" + assignment.id + "/submissions/students/" + secondStudentAccount.id,
        undefined,
        403
    );
    await request(
        secondTeacher,
        "GET",
        "assignments/" + assignment.id + "/submissions/students/" +
            accounts.find(account => account.role === "student").id,
        undefined,
        404
    );
    const submissionFile = teacherSubmissions.result.submissions[0].files[0];
    const submissionFileResponse = await fetch(base + "assignments/files/" + submissionFile.id, {
        headers: { cookie: teacher }
    });
    assert.equal(submissionFileResponse.status, 200);
    assert.match(submissionFileResponse.headers.get("content-disposition"), /^attachment;/);
    assert.equal(Buffer.from(await submissionFileResponse.arrayBuffer()).toString(), "student file");
    const teacherDraftFileResponse = await fetch(
        base + "assignments/files/" + assignmentDraftFile.file.id,
        { headers: { cookie: teacher } }
    );
    assert.equal(teacherDraftFileResponse.status, 200);
    const teacherDraftPreviewResponse = await fetch(
        base + "assignments/files/" + assignmentDraftFile.file.id + "?preview=1",
        { headers: { cookie: teacher } }
    );
    assert.equal(teacherDraftPreviewResponse.status, 200);
    assert.match(teacherDraftPreviewResponse.headers.get("content-disposition"), /^inline;/);
    await request(
        secondTeacher,
        "GET",
        "assignments/files/" + assignmentDraftFile.file.id,
        undefined,
        404
    );
    assert.equal(Buffer.from(await teacherDraftFileResponse.arrayBuffer()).toString(), "draft file");

    const draftCreated = await request(teacher, "POST", "assignments", {
        courseId: "course001",
        title: "草稿與多次繳交",
        description: "測試草稿、正式提交多種組合。",
        dueAt
    }, 201);
    const draftAssignment = draftCreated.result.assignment;
    const emptyCourseStats = await request(teacher, "GET", "assignments/course/course001");
    const emptyAssignmentStats = emptyCourseStats.result.assignments.find(
        row => row.id === draftAssignment.id
    );
    assert.equal(emptyCourseStats.result.memberCount, 2);
    assert.equal(emptyAssignmentStats.submittedCount, 0);

    // 草稿和正式內容均有文字與檔案，且要保留各自獨立的值。
    await request(student, "PATCH", "assignments/" + draftAssignment.id + "/submissions/drafts/text", {
        text: "情境一草稿說明"
    });
    const scenarioOneDraft = await upload(
        student, "assignments/" + draftAssignment.id + "/submissions/drafts/files", "草稿.pdf", "draft pdf"
    );
    const draftBeforeSubmit = await request(
        student, "GET", "assignments/" + draftAssignment.id + "/submissions"
    );
    assert.equal(draftBeforeSubmit.result.draft.text, "情境一草稿說明");
    assert.equal(draftBeforeSubmit.result.submissions.length, 0);
    const draftOnlyStats = await request(teacher, "GET", "assignments/course/course001");
    assert.equal(
        draftOnlyStats.result.assignments.find(row => row.id === draftAssignment.id).submittedCount,
        0
    );
    await request(student, "PATCH", "assignments/" + draftAssignment.id + "/submissions/formal/draft", {
        text: "正式失敗後保留的文字"
    });
    await formalSubmit(
        student, draftAssignment.id, "正式失敗後保留的文字", [new ObjectId().toString()],
        randomUUID(), 400
    );
    const afterFailedSubmit = await request(
        student, "GET", "assignments/" + draftAssignment.id + "/submissions"
    );
    assert.equal(afterFailedSubmit.result.formalDraft.text, "正式失敗後保留的文字");
    assert.equal(afterFailedSubmit.result.draft.text, "情境一草稿說明");
    assert.equal(afterFailedSubmit.result.submissions.length, 0);
    const failedFormalStats = await request(teacher, "GET", "assignments/course/course001");
    assert.equal(
        failedFormalStats.result.assignments.find(row => row.id === draftAssignment.id).submittedCount,
        0
    );
    const scenarioOneFormal = await upload(
        student, "assignments/" + draftAssignment.id + "/submissions/formal/files", "正式.zip", "formal zip"
    );
    const pendingFormalFiles = await request(
        student, "GET", "assignments/" + draftAssignment.id + "/submissions"
    );
    assert.equal(pendingFormalFiles.result.pendingFiles[0].filename, "正式.zip");
    const teacherPendingFile = await fetch(
        base + "assignments/files/" + scenarioOneFormal.file.id,
        { headers: { cookie: teacher } }
    );
    assert.equal(teacherPendingFile.status, 404);
    const scenarioOne = await formalSubmit(
        student, draftAssignment.id, "情境一正式說明", [scenarioOneFormal.file.id]
    );
    assert.equal(scenarioOne.result.submission.text, "情境一正式說明");
    assert.equal(scenarioOne.result.submission.draftSnapshot.text, "情境一草稿說明");
    assert.equal(scenarioOne.result.submission.draftSnapshot.files[0].filename, "草稿.pdf");
    assert.equal(scenarioOne.result.submission.files[0].filename, "正式.zip");
    const oneStudentSubmittedStats = await request(teacher, "GET", "assignments/course/course001");
    assert.equal(
        oneStudentSubmittedStats.result.assignments.find(row => row.id === draftAssignment.id).submittedCount,
        1
    );
    const sameRequest = await formalSubmit(
        student, draftAssignment.id, "情境一正式說明", [scenarioOneFormal.file.id],
        scenarioOne.result.submission.requestId
    );
    assert.equal(sameRequest.result.submission.submissionId, scenarioOne.result.submission.submissionId);
    const retryStats = await request(teacher, "GET", "assignments/course/course001");
    assert.equal(
        retryStats.result.assignments.find(row => row.id === draftAssignment.id).submittedCount,
        1
    );

    // 草稿有 PDF，正式內容只有文字，未附正式檔案仍可提交。
    await request(student, "PATCH", "assignments/" + draftAssignment.id + "/submissions/drafts/text", {
        text: "情境二草稿說明"
    });
    await upload(
        student, "assignments/" + draftAssignment.id + "/submissions/drafts/files", "情境二.pdf", "draft two"
    );
    const scenarioTwo = await formalSubmit(student, draftAssignment.id, "情境二正式說明");
    assert.equal(scenarioTwo.result.submission.text, "情境二正式說明");
    assert.equal(scenarioTwo.result.submission.files.length, 0);
    assert.equal(scenarioTwo.result.submission.draftSnapshot.files[0].filename, "情境二.pdf");

    // 草稿只有 ZIP，正式內容只有文字。
    const scenarioThreeDraft = await upload(
        student, "assignments/" + draftAssignment.id + "/submissions/drafts/files", "情境三.zip", "draft three"
    );
    const scenarioThree = await formalSubmit(student, draftAssignment.id, "情境三正式說明");
    assert.equal(scenarioThree.result.submission.text, "情境三正式說明");
    assert.equal(scenarioThree.result.submission.draftSnapshot.text, "");
    assert.equal(scenarioThree.result.submission.draftSnapshot.files[0].id, scenarioThreeDraft.file.id);

    // 草稿只有文字，正式內容只有 PDF。
    await request(student, "PATCH", "assignments/" + draftAssignment.id + "/submissions/drafts/text", {
        text: "情境四草稿說明"
    });
    const scenarioFourFormal = await upload(
        student, "assignments/" + draftAssignment.id + "/submissions/formal/files", "情境四.pdf", "formal four"
    );
    const scenarioFour = await formalSubmit(
        student, draftAssignment.id, "", [scenarioFourFormal.file.id]
    );
    assert.equal(scenarioFour.result.submission.text, "");
    assert.equal(scenarioFour.result.submission.files[0].filename, "情境四.pdf");
    assert.equal(scenarioFour.result.submission.draftSnapshot.text, "情境四草稿說明");

    // 沒有草稿時可只提交正式文字，長度上限 5000 字也能正常傳輸。
    const longFormalText = "作".repeat(5000);
    const scenarioFive = await formalSubmit(student, draftAssignment.id, longFormalText);
    assert.equal(scenarioFive.result.submission.draftId, null);
    assert.equal(scenarioFive.result.submission.draftSnapshot, null);
    assert.equal(scenarioFive.result.submission.text.length, 5000);

    // 沒有草稿時也可只附正式繳交檔案。
    const scenarioSixFormal = await upload(
        student, "assignments/" + draftAssignment.id + "/submissions/formal/files", "情境六.txt", "formal six"
    );
    const scenarioSix = await formalSubmit(
        student, draftAssignment.id, "", [scenarioSixFormal.file.id]
    );
    assert.equal(scenarioSix.result.submission.draftId, null);
    assert.equal(scenarioSix.result.submission.files[0].filename, "情境六.txt");

    const studentHistory = await request(
        student, "GET", "assignments/" + draftAssignment.id + "/submissions"
    );
    assert.equal(studentHistory.result.submissions.length, 6);
    assert.equal(await db.collection("assignmentDrafts").countDocuments({
        assignmentId: draftAssignment.id, studentId: accounts.find(account => account.role === "student").id,
        status: "submitted"
    }), 4);

    // 刪除一筆正式提交會保留並恢復其草稿，不會刪除草稿檔案。
    await request(
        student,
        "DELETE",
        "assignments/" + draftAssignment.id + "/submissions/" + scenarioOne.result.submission.submissionId,
        undefined,
        200
    );
    const afterDelete = await request(student, "GET", "assignments/" + draftAssignment.id + "/submissions");
    assert.equal(afterDelete.result.submissions.length, 5);
    assert.equal(afterDelete.result.draft.draftId, scenarioOne.result.submission.draftId);
    assert.equal(afterDelete.result.draft.files[0].filename, "草稿.pdf");
    assert.equal(await db.collection("submissionFiles.files").countDocuments({
        filename: "正式.zip"
    }), 0);

    const formats = [
        "格式.pdf", "格式.zip", "格式.rar", "格式.7z", "格式.doc", "格式.docx", "格式.txt",
        "格式.xls", "格式.xlsx", "格式.csv", "格式.ppt", "格式.pptx", "格式.jpg", "格式.jpeg",
        "格式.png", "格式.gif", "格式.webp", "格式.c", "格式.cpp", "格式.java", "格式.py",
        "格式.js", "格式.html", "格式.css", "格式.vhd", "格式.vhdl"
    ];
    const formatFileIds = [];
    for (const filename of formats) {
        const uploaded = await upload(
            student, "assignments/" + draftAssignment.id + "/submissions/formal/files", filename, "file bytes"
        );
        formatFileIds.push(uploaded.file.id);
        assert.equal(uploaded.file.filename, filename);
        assert.equal(uploaded.file.length, Buffer.byteLength("file bytes"));
        assert.ok(uploaded.file.contentType);
        const stored = await db.collection("submissionFiles.files").findOne({
            _id: new ObjectId(uploaded.file.id)
        });
        assert.equal(stored.filename, filename);
        assert.equal(stored.length, Buffer.byteLength("file bytes"));
    }
    await upload(
        student,
        "assignments/" + draftAssignment.id + "/submissions/formal/files",
        "not-supported.exe",
        "invalid file",
        400
    );
    const formatsSubmission = await formalSubmit(student, draftAssignment.id, "格式驗證", formatFileIds);
    assert.equal(formatsSubmission.result.submission.files.length, formats.length);
    const downloadedFormat = await fetch(
        base + "assignments/files/" + formatsSubmission.result.submission.files[0].id,
        { headers: { cookie: student } }
    );
    assert.equal(Buffer.from(await downloadedFormat.arrayBuffer()).toString(), "file bytes");

    await upload(
        secondStudent,
        "assignments/" + draftAssignment.id + "/submissions/drafts/files",
        "學號20草稿.zip",
        "second student draft"
    );
    const secondStudentSubmission = await formalSubmit(
        secondStudent, draftAssignment.id, "學號20正式說明"
    );

    const teacherDraftSubmissions = await request(
        teacher, "GET", "assignments/" + draftAssignment.id + "/submissions"
    );
    assert.equal(teacherDraftSubmissions.result.submissions.length, 7);
    assert.deepEqual(teacherDraftSubmissions.result.notSubmitted, []);
    const firstStudentRosterRow = teacherDraftSubmissions.result.students.find(
        row => row.id === accounts.find(account => account.role === "student").id
    );
    assert.equal(firstStudentRosterRow.submissionCount, 6);
    assert.equal(firstStudentRosterRow.submitted, true);
    assert.equal(teacherDraftSubmissions.result.submissions[0].studentNumber, "20");
    assert.equal(teacherDraftSubmissions.result.submissions[0].text, "學號20正式說明");
    assert.equal(teacherDraftSubmissions.result.submissions[0].draftSnapshot.files[0].filename, "學號20草稿.zip");
    assert.equal(teacherDraftSubmissions.result.submissions.find(row =>
        row.submissionId === scenarioTwo.result.submission.submissionId
    ).draftSnapshot.text, "情境二草稿說明");
    const draftAssignmentHistory = await request(
        teacher,
        "GET",
        "assignments/" + draftAssignment.id + "/submissions/students/" +
            accounts.find(account => account.role === "student").id
    );
    assert.equal(draftAssignmentHistory.result.submissionCount, 6);
    assert.deepEqual(
        draftAssignmentHistory.result.submissions.map(row => row.attemptNumber),
        [6, 5, 4, 3, 2, 1]
    );
    assert.equal(
        draftAssignmentHistory.result.submissions.find(row =>
            row.submissionId === scenarioTwo.result.submission.submissionId
        ).draftSnapshot.text,
        "情境二草稿說明"
    );
    assert.equal(
        teacherDraftSubmissions.result.submissions.every(row =>
            row.files.every(file => file.status === "submitted")),
        true
    );
    const isolation = await request(
        secondStudent, "GET", "assignments/" + draftAssignment.id + "/submissions"
    );
    assert.equal(isolation.result.submissions.length, 1);
    assert.equal(isolation.result.submissions[0].submissionId, secondStudentSubmission.result.submission.submissionId);
    await request(
        student,
        "DELETE",
        "assignments/" + draftAssignment.id + "/submissions/" + secondStudentSubmission.result.submission.submissionId,
        undefined,
        404
    );
    assert.equal(
        new Set(teacherDraftSubmissions.result.submissions.map(row => row.submissionId)).size,
        teacherDraftSubmissions.result.submissions.length
    );
    assert.equal(
        new Set(teacherDraftSubmissions.result.submissions.map(row => row.draftId).filter(Boolean)).size,
        5
    );

    const expired = await request(teacher, "POST", "assignments", {
        courseId: "course001",
        title: "已截止作業",
        description: "期限測試。",
        dueAt: new Date(Date.now() - 60 * 1000).toISOString()
    }, 201);
    await request(student, "POST", "assignments/" + expired.result.assignment.id + "/submissions", {
        text: "逾期"
    }, 409);
    await request(student, "DELETE", "assignments/" + expired.result.assignment.id + "/submissions", undefined, 409);
    await upload(
        student,
        "assignments/" + expired.result.assignment.id + "/submissions/drafts/files",
        "逾期草稿.pdf",
        "expired draft",
        409
    );

    const listing = await request(student, "GET", "assignments/course/course001");
    const studentRow = listing.result.assignments.find(row => row.id === assignment.id);
    assert.equal(studentRow.submitted, true);
    assert.equal(studentRow.submittedCount, 1);
    const multiSubmissionRow = listing.result.assignments.find(row => row.id === draftAssignment.id);
    assert.equal(multiSubmissionRow.submitted, true);
    assert.equal(multiSubmissionRow.submittedCount, 2);
    assert.equal(await db.collection("assignmentSubmissions").countDocuments({
        assignmentId: assignment.id, studentId: accounts.find(account => account.role === "student").id
    }), 1);

    await db.collection("assignmentSubmissions").insertMany([
        {
            id: "invalid-status",
            submissionId: "invalid-status",
            requestId: "invalid-status",
            assignmentId: draftAssignment.id,
            courseId: draftAssignment.courseId,
            studentId: accounts.find(account => account.role === "student").id,
            status: "pending",
            submittedAt: new Date()
        },
        {
            id: "invalid-course",
            submissionId: "invalid-course",
            requestId: "invalid-course",
            assignmentId: draftAssignment.id,
            courseId: "course004",
            studentId: secondStudentAccount.id,
            status: "submitted",
            submittedAt: new Date()
        },
        {
            id: "unrostered-student",
            submissionId: "unrostered-student",
            requestId: "unrostered-student",
            assignmentId: draftAssignment.id,
            courseId: draftAssignment.courseId,
            studentId: "user-not-enrolled",
            status: "submitted",
            submittedAt: new Date()
        },
        {
            id: "missing-submission-id",
            requestId: "missing-submission-id",
            assignmentId: draftAssignment.id,
            courseId: draftAssignment.courseId,
            studentId: accounts.find(account => account.role === "student").id,
            status: "submitted",
            submittedAt: new Date()
        }
    ]);
    const statsAfterInvalidRecords = await request(teacher, "GET", "assignments/course/course001");
    assert.equal(
        statsAfterInvalidRecords.result.assignments.find(row => row.id === draftAssignment.id).submittedCount,
        2
    );
    const submissionsAfterInvalidRecords = await request(
        teacher, "GET", "assignments/" + draftAssignment.id + "/submissions"
    );
    assert.equal(submissionsAfterInvalidRecords.result.submissions.length, 7);
    assert.deepEqual(submissionsAfterInvalidRecords.result.notSubmitted, []);

    await db.collection("assignmentSubmissions").insertOne({
        id: "legacy-draft-only",
        assignmentId: assignment.id,
        courseId: assignment.courseId,
        studentId: secondStudentAccount.id,
        studentName: secondStudentAccount.name,
        status: "draft",
        text: "",
        draftText: "舊版草稿",
        files: [],
        submittedAt: null
    });
    await db.collection("assignmentSubmissions").insertOne({
        id: "legacy-combined",
        assignmentId: assignment.id,
        courseId: assignment.courseId,
        studentId: accounts.find(account => account.role === "student").id,
        studentName: accounts.find(account => account.role === "student").name,
        status: "submitted",
        text: "舊版正式內容",
        draftText: "舊版尚未提交草稿",
        files: [],
        submittedAt: new Date()
    });
    await ensureIndexes(db);
    const migratedDraft = await db.collection("assignmentDrafts").findOne({
        assignmentId: assignment.id,
        studentId: secondStudentAccount.id,
        status: "draft"
    });
    assert.equal(migratedDraft.text, "舊版草稿");
    assert.equal(await db.collection("assignmentSubmissions").findOne({ id: "legacy-draft-only" }), null);
    const migratedFormal = await db.collection("assignmentSubmissions").findOne({ id: "legacy-combined" });
    assert.equal(migratedFormal.text, "舊版正式內容");
    assert.equal(migratedFormal.draftText, undefined);
    const migratedSeparateDraft = await db.collection("assignmentDrafts").findOne({
        assignmentId: assignment.id,
        studentId: accounts.find(account => account.role === "student").id,
        status: "draft"
    });
    assert.equal(migratedSeparateDraft.text, "舊版尚未提交草稿");
});
