"use strict";

const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { GridFSBucket, ObjectId } = require("mongodb");
const express = require("express");

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const FILE_TYPES = {
    ".7z": "application/x-7z-compressed",
    ".c": "text/x-c",
    ".cpp": "text/x-c++src",
    ".csv": "text/csv",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".gif": "image/gif",
    ".html": "text/html",
    ".jpeg": "image/jpeg",
    ".java": "text/x-java-source",
    ".js": "text/javascript",
    ".jpg": "image/jpeg",
    ".css": "text/css",
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".py": "text/x-python",
    ".rar": "application/vnd.rar",
    ".txt": "text/plain",
    ".vhd": "text/plain",
    ".vhdl": "text/plain",
    ".webp": "image/webp",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".zip": "application/zip"
};

function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

function fileDetails(req) {
    let filename;
    try {
        filename = decodeURIComponent(req.get("X-File-Name") || "");
    } catch {
        return null;
    }
    filename = path.basename(filename.replace(/\\/g, "/"));
    if (!filename || filename.length > 255 || /[\u0000-\u001f\u007f]/.test(filename)) return null;
    const contentType = FILE_TYPES[path.extname(filename).toLowerCase()];
    return contentType ? { filename, contentType } : null;
}

function uploadFile(bucket, body, details, metadata) {
    return new Promise((resolve, reject) => {
        const stream = bucket.openUploadStream(details.filename, {
            metadata: { ...metadata, contentType: details.contentType }
        });
        stream.once("error", reject);
        stream.once("finish", () => resolve({
            id: stream.id.toString(),
            filename: details.filename,
            contentType: details.contentType,
            length: body.length
        }));
        stream.end(body);
    });
}

function studentNumberComparator(left, right) {
    const a = String(left || "").trim().toUpperCase();
    const b = String(right || "").trim().toUpperCase();
    if (/^\d+$/.test(a) && /^\d+$/.test(b)) {
        try {
            const leftNumber = BigInt(a);
            const rightNumber = BigInt(b);
            if (leftNumber < rightNumber) return -1;
            if (leftNumber > rightNumber) return 1;
        } catch {}
    }
    const leftParts = a.match(/\d+|\D+/g) || [];
    const rightParts = b.match(/\d+|\D+/g) || [];
    const length = Math.max(leftParts.length, rightParts.length);
    for (let index = 0; index < length; index++) {
        const leftPart = leftParts[index] || "";
        const rightPart = rightParts[index] || "";
        if (/^\d+$/.test(leftPart) && /^\d+$/.test(rightPart)) {
            const leftNumber = BigInt(leftPart);
            const rightNumber = BigInt(rightPart);
            if (leftNumber < rightNumber) return -1;
            if (leftNumber > rightNumber) return 1;
        } else if (leftPart !== rightPart) {
            return leftPart.localeCompare(rightPart, "zh-Hant", { numeric: false });
        }
    }
    return a.localeCompare(b, "zh-Hant");
}

function createAssignmentRouter(db) {
    const router = express.Router();
    const courses = db.collection("courses");
    const users = db.collection("users");
    const assignments = db.collection("assignments");
    const submissions = db.collection("assignmentSubmissions");
    const drafts = db.collection("assignmentDrafts");
    const pendingSubmissions = db.collection("assignmentPendingSubmissions");
    const assignmentFiles = new GridFSBucket(db, { bucketName: "assignmentFiles" });
    const submissionFiles = new GridFSBucket(db, { bucketName: "submissionFiles" });
    const rawFile = express.raw({ type: "application/octet-stream", limit: MAX_FILE_SIZE });

    async function getActiveDraft(assignmentId, studentId) {
        return drafts.findOne({ assignmentId, studentId, status: "draft" }, {
            sort: { updatedAt: -1 }
        });
    }

    async function ensureActiveDraft(assignment, course, user, now) {
        const existing = await getActiveDraft(assignment.id, user.id);
        if (existing) return existing;
        const draft = {
            draftId: "draft-" + randomUUID(),
            assignmentId: assignment.id,
            courseId: course.id,
            studentId: user.id,
            studentName: user.name,
            status: "draft",
            text: "",
            files: [],
            createdAt: now,
            updatedAt: now
        };
        try {
            await drafts.insertOne(draft);
            return draft;
        } catch (error) {
            if (error.code !== 11000) throw error;
            const concurrentDraft = await getActiveDraft(assignment.id, user.id);
            if (!concurrentDraft) throw error;
            return concurrentDraft;
        }
    }

    async function getEligibleStudentIds(course) {
        const enrolledIds = [...new Set(Array.isArray(course.studentIds) ? course.studentIds : [])];
        if (!enrolledIds.length) return [];
        const students = await users.find({
            id: { $in: enrolledIds },
            role: "student"
        }, {
            projection: { _id: 0, id: 1 }
        }).toArray();
        return [...new Set(students.map(student => student.id))];
    }

    async function getAccessibleCourse(courseId, user) {
        if (!courseId) return null;
        const allowed = user.role === "teacher"
            ? { id: courseId, teacherId: user.id }
            : { id: courseId, studentIds: user.id };
        return courses.findOne(allowed);
    }

    async function getAccessibleAssignment(id, user) {
        const assignment = await assignments.findOne({ id });
        if (!assignment) return { error: "找不到作業。" };
        const course = await getAccessibleCourse(assignment.courseId, user);
        if (!course) return { error: "找不到作業，或你沒有查看權限。" };
        return { assignment, course };
    }

    async function requireUpload(req, res) {
        if (!Buffer.isBuffer(req.body) || !req.body.length) {
            fail(res, 400, "請選擇有效的檔案。");
            return null;
        }
        const details = fileDetails(req);
        if (!details) {
            fail(res, 400, "檔案名稱或格式不支援，請使用作業頁面列出的檔案格式。");
            return null;
        }
        return details;
    }

    router.get("/course/:courseId", async (req, res) => {
        const course = await getAccessibleCourse(req.params.courseId, req.user);
        if (!course) return fail(res, 404, "找不到這門課程，或你沒有查看權限。");
        const [rows, eligibleStudentIds] = await Promise.all([
            assignments.find({ courseId: course.id }).sort({ dueAt: 1, createdAt: -1 }).toArray(),
            getEligibleStudentIds(course)
        ]);
        const ids = rows.map(row => row.id);
        const counts = ids.length ? await submissions.aggregate([
            {
                $match: {
                    assignmentId: { $in: ids },
                    courseId: course.id,
                    studentId: { $in: eligibleStudentIds },
                    submissionId: { $type: "string", $ne: "" },
                    status: "submitted",
                    submittedAt: { $type: "date" }
                }
            },
            { $group: { _id: "$assignmentId", studentIds: { $addToSet: "$studentId" } } },
            { $project: { submittedCount: { $size: "$studentIds" }, studentIds: 1 } }
        ]).toArray() : [];
        const stats = new Map(counts.map(row => [row._id, row]));
        res.json({
            success: true,
            memberCount: eligibleStudentIds.length,
            assignments: rows.map(row => {
                const count = stats.get(row.id);
                return {
                    ...row,
                    submittedCount: count?.submittedCount || 0,
                    submitted: req.user.role === "student" && !!count?.studentIds.includes(req.user.id)
                };
            })
        });
    });

    router.post("/", async (req, res) => {
        if (req.user.role !== "teacher") return fail(res, 403, "只有教師可以發布作業。");
        const { courseId, title, description, dueAt } = req.body || {};
        const maxScore = req.body?.maxScore === undefined ? 100 : req.body.maxScore;
        if (typeof courseId !== "string" || !courseId) return fail(res, 400, "請指定課程。");
        if (typeof title !== "string" || !title.trim() || title.trim().length > 100) {
            return fail(res, 400, "作業標題為 1 至 100 字。");
        }
        if (typeof description !== "string" || !description.trim() || description.trim().length > 2000) {
            return fail(res, 400, "作業說明為 1 至 2000 字。");
        }
        if (!Number.isFinite(maxScore) || maxScore < 0.01 || maxScore > 100000) {
            return fail(res, 400, "配分須為 0.01 至 100000 分。");
        }
        const deadline = typeof dueAt === "string" ? new Date(dueAt) : null;
        if (!deadline || Number.isNaN(deadline.getTime())) {
            return fail(res, 400, "請輸入有效的截止日期與時間。");
        }
        const course = await getAccessibleCourse(courseId, req.user);
        if (!course) return fail(res, 404, "找不到這門課程，或你不是授課教師。");
        const now = new Date();
        const assignment = {
            id: "assignment-" + randomUUID(),
            courseId,
            title: title.trim(),
            description: description.trim(),
            maxScore,
            dueAt: deadline,
            teacherId: req.user.id,
            teacherName: req.user.name,
            attachments: [],
            createdAt: now,
            updatedAt: now
        };
        await assignments.insertOne(assignment);
        res.status(201).json({ success: true, assignment });
    });

    router.patch("/:id", async (req, res) => {
        if (req.user.role !== "teacher") return fail(res, 403, "只有授課教師可以修改作業。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "找不到作業，或你沒有修改權限。");
        }

        const { title, description, dueAt } = req.body || {};
        if (typeof title !== "string" || !title.trim() || title.trim().length > 100) {
            return fail(res, 400, "作業標題為 1 至 100 字。");
        }
        if (typeof description !== "string" || !description.trim() || description.trim().length > 2000) {
            return fail(res, 400, "作業說明為 1 至 2000 字。");
        }
        const deadline = typeof dueAt === "string" ? new Date(dueAt) : null;
        if (!deadline || Number.isNaN(deadline.getTime())) {
            return fail(res, 400, "請輸入有效的截止日期與時間。");
        }

        const updatedAt = new Date();
        const updateResult = await assignments.updateOne(
            { id: assignment.id, courseId: course.id },
            { $set: { title: title.trim(), description: description.trim(), dueAt: deadline, updatedAt } }
        );
        if (!updateResult.matchedCount) return fail(res, 404, "作業已不存在，無法儲存修改。");
        const updatedAssignment = await assignments.findOne({ id: assignment.id });
        if (!updatedAssignment) return fail(res, 404, "作業已不存在，無法讀取修改結果。");
        res.json({ success: true, assignment: updatedAssignment });
    });

    router.post("/:id/attachments", rawFile, async (req, res) => {
        if (req.user.role !== "teacher") return fail(res, 403, "只有教師可以新增作業附件。");
        const details = await requireUpload(req, res);
        if (!details) return;
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "找不到作業，或你不是授課教師。");
        }
        const file = await uploadFile(assignmentFiles, req.body, details, {
            kind: "assignment", assignmentId: assignment.id, courseId: course.id, ownerId: req.user.id
        });
        try {
            await assignments.updateOne(
                { id: assignment.id, teacherId: req.user.id },
                { $push: { attachments: file }, $set: { updatedAt: new Date() } }
            );
        } catch (error) {
            await assignmentFiles.delete(new ObjectId(file.id));
            throw error;
        }
        res.status(201).json({ success: true, file });
    });

    router.post("/:id/submissions/drafts/files", rawFile, async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以新增草稿檔案。");
        const details = await requireUpload(req, res);
        if (!details) return;
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法新增草稿。");
        }
        const now = new Date();
        const draft = await ensureActiveDraft(assignment, course, req.user, now);
        const file = await uploadFile(submissionFiles, req.body, details, {
            kind: "submission", status: "draft", assignmentId: assignment.id, courseId: course.id,
            studentId: req.user.id, ownerId: req.user.id, draftId: draft.draftId
        });
        const draftFile = { ...file, status: "draft", uploadedAt: now, submittedAt: null, draftId: draft.draftId };
        try {
            await drafts.updateOne(
                { draftId: draft.draftId, status: "draft" },
                { $push: { files: draftFile }, $set: { updatedAt: now, studentName: req.user.name } }
            );
        } catch (error) {
            await submissionFiles.delete(new ObjectId(file.id));
            throw error;
        }
        res.status(201).json({ success: true, file: draftFile });
    });

    router.post("/:id/submissions/files", rawFile, async (req, res, next) => {
        req.url = req.url.replace(/\/files$/, "/drafts/files");
        return router.handle(req, res, next);
    });

    router.patch("/:id/submissions/drafts/text", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以儲存草稿。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法修改草稿。");
        }
        const text = typeof req.body?.text === "string" ? req.body.text.trim() : null;
        if (text === null) return fail(res, 400, "請提供草稿文字內容。");
        if (text.length > 5000) return fail(res, 400, "文字內容最多 5000 字。");
        const now = new Date();
        const draft = await ensureActiveDraft(assignment, course, req.user, now);
        await drafts.updateOne(
            { draftId: draft.draftId, status: "draft" },
            { $set: { text, updatedAt: now, studentName: req.user.name } }
        );
        res.json({ success: true, draftText: text });
    });

    router.post("/:id/submissions/formal/files", rawFile, async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以繳交作業。");
        const details = await requireUpload(req, res);
        if (!details) return;
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法新增正式繳交檔案。");
        }
        const now = new Date();
        const file = await uploadFile(submissionFiles, req.body, details, {
            kind: "submission", status: "pending", assignmentId: assignment.id, courseId: course.id,
            studentId: req.user.id, ownerId: req.user.id
        });
        res.status(201).json({ success: true, file: { ...file, status: "pending", uploadedAt: now } });
    });

    router.patch("/:id/submissions/formal/draft", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以儲存正式繳交內容。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法修改正式繳交內容。");
        }
        const text = typeof req.body?.text === "string" ? req.body.text.trim() : null;
        if (text === null) return fail(res, 400, "請提供正式繳交說明。");
        if (text.length > 5000) return fail(res, 400, "文字內容最多 5000 字。");
        const now = new Date();
        await pendingSubmissions.updateOne(
            { assignmentId: assignment.id, studentId: req.user.id },
            {
                $set: { text, updatedAt: now },
                $setOnInsert: {
                    id: "pending-submission-" + randomUUID(),
                    assignmentId: assignment.id,
                    courseId: course.id,
                    studentId: req.user.id,
                    fileIds: [],
                    createdAt: now
                }
            },
            { upsert: true }
        );
        res.json({ success: true, text });
    });

    router.post("/:id/submissions", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以繳交作業。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法繳交。");
        }
        if (req.body?.text !== undefined && typeof req.body.text !== "string") {
            return fail(res, 400, "正式繳交說明格式無效。");
        }
        if (req.body?.fileIds !== undefined && !Array.isArray(req.body.fileIds)) {
            return fail(res, 400, "正式繳交檔案資料無效。");
        }
        const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
        const suppliedRequestId = req.body?.requestId;
        const requestId = typeof suppliedRequestId === "string" && suppliedRequestId
            ? suppliedRequestId
            : randomUUID();
        const fileIds = Array.isArray(req.body?.fileIds) ? req.body.fileIds : [];
        if (text.length > 5000) return fail(res, 400, "文字內容最多 5000 字。");
        if (requestId.length > 100) return fail(res, 400, "提交識別碼無效。");
        if (fileIds.some(id => typeof id !== "string" || !ObjectId.isValid(id)) ||
            new Set(fileIds).size !== fileIds.length) {
            return fail(res, 400, "正式繳交檔案資料無效，請重新選擇檔案。");
        }

        const now = new Date();
        const submissionId = "submission-" + randomUUID();
        const submissionFilter = {
            assignmentId: assignment.id,
            studentId: req.user.id,
            requestId
        };
        const previousSubmission = await submissions.findOne(submissionFilter);
        if (previousSubmission) {
            return res.json({ success: true, submission: previousSubmission });
        }
        await pendingSubmissions.updateOne(
            { assignmentId: assignment.id, studentId: req.user.id },
            {
                $set: { text, fileIds, requestId, updatedAt: now },
                $setOnInsert: {
                    id: "pending-submission-" + randomUUID(),
                    assignmentId: assignment.id,
                    courseId: course.id,
                    studentId: req.user.id,
                    createdAt: now
                }
            },
            { upsert: true }
        );
        let result;
        try {
            result = await db.client.withSession(session => session.withTransaction(async () => {
                const existing = await submissions.findOne({
                    assignmentId: assignment.id, studentId: req.user.id, requestId
                }, { session });
                if (existing) return { submission: existing };
                if (new Date(assignment.dueAt) <= new Date()) return { deadline: true };

                const draft = await drafts.findOne({
                    assignmentId: assignment.id, studentId: req.user.id, status: "draft"
                }, { sort: { updatedAt: -1 }, session });
                const submittedFiles = fileIds.length ? await submissionFiles.find({
                    _id: { $in: fileIds.map(id => new ObjectId(id)) },
                    "metadata.kind": "submission",
                    "metadata.status": "pending",
                    "metadata.assignmentId": assignment.id,
                    "metadata.studentId": req.user.id
                }, { session }).toArray() : [];
                if (submittedFiles.length !== fileIds.length) return { invalidFiles: true };

                const draftText = draft?.text || "";
                const draftFiles = draft?.files || [];
                if (!text && !fileIds.length && !draftText && !draftFiles.length) return { empty: true };

                const submission = {
                    id: submissionId,
                    submissionId,
                    requestId,
                    draftId: draft?.draftId || null,
                    draftSnapshot: draft ? {
                        draftId: draft.draftId,
                        text: draftText,
                        files: draftFiles,
                        capturedAt: now
                    } : null,
                    assignmentId: assignment.id,
                    courseId: course.id,
                    studentId: req.user.id,
                    studentName: req.user.name,
                    text,
                    files: submittedFiles.map(file => ({
                        id: file._id.toString(),
                        filename: file.filename,
                        contentType: file.metadata.contentType,
                        length: file.length,
                        status: "submitted",
                        uploadedAt: file.uploadDate,
                        submittedAt: now
                    })),
                    submittedAt: now,
                    status: "submitted"
                };
                await submissions.insertOne(submission, { session });
                if (fileIds.length) {
                    await db.collection("submissionFiles.files").updateMany(
                        { _id: { $in: fileIds.map(id => new ObjectId(id)) } },
                        { $set: { "metadata.status": "submitted", "metadata.submissionId": submissionId } },
                        { session }
                    );
                }
                if (draft) {
                    await drafts.updateOne(
                        { draftId: draft.draftId, status: "draft" },
                        { $set: { status: "submitted", submissionId, submittedAt: now, updatedAt: now } },
                        { session }
                    );
                    const draftFileIds = draftFiles.map(file => file.id)
                        .filter(ObjectId.isValid).map(id => new ObjectId(id));
                    if (draftFileIds.length) {
                        await db.collection("submissionFiles.files").updateMany(
                            { _id: { $in: draftFileIds } },
                            { $set: { "metadata.linkedSubmissionId": submissionId } },
                            { session }
                        );
                    }
                }
                await pendingSubmissions.deleteOne(
                    { assignmentId: assignment.id, studentId: req.user.id },
                    { session }
                );
                return { submission };
            }));
        } catch (error) {
            if (error.code !== 11000) throw error;
            const existing = await submissions.findOne({
                assignmentId: assignment.id, studentId: req.user.id, requestId
            });
            if (!existing) throw error;
            result = { submission: existing };
        }
        if (result.deadline) return fail(res, 409, "作業已截止，無法繳交。");
        if (result.invalidFiles) return fail(res, 400, "正式繳交檔案已失效，請重新上傳。");
        if (result.empty) {
            await pendingSubmissions.deleteOne({
                assignmentId: assignment.id, studentId: req.user.id
            });
            return fail(res, 400, "請輸入文字內容或選擇繳交檔案。");
        }
        res.json({ success: true, submission: result.submission });
    });

    router.post("/:id/submissions/submit", async (req, res, next) => {
        req.url = req.url.replace(/\/submit$/, "");
        return router.handle(req, res, next);
    });

    async function deleteOwnSubmissionRecord(req, res, submissionId) {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以刪除自己的繳交紀錄。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) return fail(res, 404, "找不到作業或你沒有查看權限。");
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法刪除繳交紀錄。");
        }
        const row = await submissions.findOne({
            assignmentId: assignment.id,
            studentId: req.user.id,
            ...(submissionId ? { submissionId } : {})
        }, { sort: { submittedAt: -1 } });
        if (!row) return fail(res, 404, "找不到自己的繳交紀錄。");

        const fileIds = (row.files || [])
            .map(file => file.id)
            .filter(ObjectId.isValid)
            .map(id => new ObjectId(id));
        await db.client.withSession(session => session.withTransaction(async () => {
            await submissions.deleteOne({ submissionId: row.submissionId }, { session });
            if (fileIds.length) {
                await db.collection("submissionFiles.files").deleteMany(
                    { _id: { $in: fileIds } },
                    { session }
                );
                await db.collection("submissionFiles.chunks").deleteMany(
                    { files_id: { $in: fileIds } },
                    { session }
                );
            }
            if (row.draftId) {
                await drafts.updateOne(
                    { draftId: row.draftId, status: "submitted", submissionId: row.submissionId },
                    {
                        $set: { status: "draft", updatedAt: new Date() },
                        $unset: { submissionId: "", submittedAt: "" }
                    },
                    { session }
                );
                const draftFileIds = (row.draftSnapshot?.files || [])
                    .map(file => file.id)
                    .filter(ObjectId.isValid)
                    .map(id => new ObjectId(id));
                if (draftFileIds.length) {
                    await db.collection("submissionFiles.files").updateMany(
                        { _id: { $in: draftFileIds } },
                        { $unset: { "metadata.linkedSubmissionId": "" } },
                        { session }
                    );
                }
            }
        }));
        res.json({ success: true });
    }

    router.delete("/:id/submissions/:submissionId", async (req, res) => {
        return deleteOwnSubmissionRecord(req, res, req.params.submissionId);
    });

    router.delete("/:id/submissions", async (req, res) => {
        return deleteOwnSubmissionRecord(req, res);
    });

    router.delete("/:id/submissions/formal/files/:fileId", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以刪除自己的正式繳交附件。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) return fail(res, 404, "找不到作業或你沒有查看權限。");
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法刪除正式繳交附件。");
        }
        if (!ObjectId.isValid(req.params.fileId)) return fail(res, 404, "找不到正式繳交附件。");
        const [file] = await submissionFiles.find({
            _id: new ObjectId(req.params.fileId),
            "metadata.kind": "submission",
            "metadata.status": "pending",
            "metadata.assignmentId": assignment.id,
            "metadata.studentId": req.user.id
        }).limit(1).toArray();
        if (!file) return fail(res, 404, "找不到尚未提交的正式繳交附件。");
        await submissionFiles.delete(file._id);
        await pendingSubmissions.updateOne(
            { assignmentId: assignment.id, studentId: req.user.id },
            { $pull: { fileIds: req.params.fileId }, $set: { updatedAt: new Date() } }
        );
        res.json({ success: true });
    });

    router.delete("/:id/submissions/drafts/files/:fileId", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以刪除草稿檔案。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) return fail(res, 404, "找不到作業或你沒有查看權限。");
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法刪除草稿。");
        }
        if (!ObjectId.isValid(req.params.fileId)) return fail(res, 404, "找不到草稿檔案。");
        const draft = await getActiveDraft(assignment.id, req.user.id);
        const file = (draft?.files || []).find(item => item.id === req.params.fileId);
        if (!file) return fail(res, 404, "找不到尚未繳交的草稿檔案。");
        await submissionFiles.delete(new ObjectId(file.id));
        await drafts.updateOne(
            { draftId: draft.draftId, status: "draft" },
            { $pull: { files: { id: req.params.fileId } }, $set: { updatedAt: new Date() } }
        );
        res.json({ success: true });
    });

    router.get("/:id/submissions", async (req, res) => {
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "找不到作業，或你沒有查看權限。");
        }
        const eligibleStudentIds = await getEligibleStudentIds(course);
        const filter = {
            assignmentId: assignment.id,
            courseId: course.id,
            studentId: { $in: eligibleStudentIds },
            submissionId: { $type: "string", $ne: "" },
            status: "submitted",
            submittedAt: { $type: "date" }
        };
        if (req.user.role === "student") filter.studentId = req.user.id;
        const rows = await submissions.find(filter).sort({ submittedAt: -1, _id: -1 }).toArray();
        const memberIds = req.user.role === "teacher"
            ? eligibleStudentIds
            : [...new Set(rows.map(row => row.studentId))];
        const members = await users.find({ id: { $in: memberIds }, role: "student" }, {
            projection: { _id: 0, id: 1, name: 1, studentNumber: 1 }
        }).toArray();
        const names = new Map(members.map(member => [member.id, member]));
        const submissionsView = rows.map(row => ({
            ...row,
            studentName: names.get(row.studentId)?.name || row.studentName,
            studentNumber: names.get(row.studentId)?.studentNumber || "",
            files: row.files || [],
            draftSnapshot: row.draftSnapshot || null
        }));
        if (req.user.role === "teacher") {
            submissionsView.sort((left, right) => {
                const numberResult = studentNumberComparator(left.studentNumber, right.studentNumber);
                if (numberResult !== 0) return numberResult;
                return String(left.studentName).localeCompare(String(right.studentName), "zh-Hant");
            });
            const submissionsByStudent = new Map();
            for (const submission of submissionsView) {
                const studentSubmissions = submissionsByStudent.get(submission.studentId) || new Map();
                if (!studentSubmissions.has(submission.submissionId)) {
                    studentSubmissions.set(submission.submissionId, submission);
                }
                submissionsByStudent.set(submission.studentId, studentSubmissions);
            }
            const students = members.map(student => {
                const studentSubmissions = submissionsByStudent.get(student.id) || new Map();
                return {
                    ...student,
                    submitted: studentSubmissions.size > 0,
                    submittedAt: studentSubmissions.values().next().value?.submittedAt || null,
                    submissionCount: studentSubmissions.size
                };
            });
            students.sort((left, right) => {
                const numberResult = studentNumberComparator(left.studentNumber, right.studentNumber);
                if (numberResult !== 0) return numberResult;
                return String(left.name).localeCompare(String(right.name), "zh-Hant");
            });
            const notSubmitted = students.filter(student => !student.submitted);
            return res.json({ success: true, submissions: submissionsView, students, notSubmitted });
        }
        if (req.user.role === "student") {
            const [draft, pendingFiles, formalDraft] = await Promise.all([
                getActiveDraft(assignment.id, req.user.id),
                submissionFiles.find({
                    "metadata.kind": "submission",
                    "metadata.status": "pending",
                    "metadata.assignmentId": assignment.id,
                    "metadata.studentId": req.user.id
                }).toArray(),
                pendingSubmissions.findOne({
                    assignmentId: assignment.id, studentId: req.user.id
                })
            ]);
            return res.json({
                success: true,
                submissions: submissionsView,
                draft: draft ? { ...draft, id: draft.draftId } : null,
                formalDraft: formalDraft ? { text: formalDraft.text || "" } : null,
                pendingFiles: pendingFiles.map(file => ({
                    id: file._id.toString(),
                    filename: file.filename,
                    contentType: file.metadata.contentType,
                    length: file.length,
                    status: "pending",
                    uploadedAt: file.uploadDate
                }))
            });
        }
        res.json({ success: true, submissions: submissionsView });
    });

    router.get("/:id/submissions/students/:studentId", async (req, res) => {
        if (req.user.role !== "teacher") {
            return fail(res, 403, "只有授課教師可以查看學生繳交內容。");
        }
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, "找不到作業或你沒有查看權限。");
        }
        const eligibleStudentIds = await getEligibleStudentIds(course);
        if (!eligibleStudentIds.includes(req.params.studentId)) {
            return fail(res, 404, "找不到這位課程學生。");
        }
        const student = await users.findOne({
            id: req.params.studentId,
            role: "student"
        }, {
            projection: { _id: 0, id: 1, name: 1, studentNumber: 1 }
        });
        if (!student) return fail(res, 404, "找不到這位課程學生。");

        const rows = await submissions.find({
            assignmentId: assignment.id,
            courseId: course.id,
            studentId: student.id,
            submissionId: { $type: "string", $ne: "" },
            status: "submitted",
            submittedAt: { $type: "date" }
        }).sort({ submittedAt: -1, _id: -1 }).toArray();
        const uniqueRows = [...new Map(rows.map(row => [row.submissionId, row])).values()];
        const attemptNumbers = new Map(
            [...uniqueRows].reverse().map((row, index) => [row.submissionId, index + 1])
        );
        res.json({
            success: true,
            assignment: { id: assignment.id, title: assignment.title, courseId: course.id },
            student,
            submissionCount: uniqueRows.length,
            submissions: uniqueRows.map(row => ({
                submissionId: row.submissionId,
                attemptNumber: attemptNumbers.get(row.submissionId),
                submittedAt: row.submittedAt,
                text: row.text || "",
                files: row.files || [],
                draftSnapshot: row.draftSnapshot || null
            }))
        });
    });

    router.get("/files/:fileId", async (req, res) => {
        if (!ObjectId.isValid(req.params.fileId)) return fail(res, 404, "找不到檔案。");
        const id = new ObjectId(req.params.fileId);
        const [assignmentRows, submissionRows] = await Promise.all([
            assignmentFiles.find({ _id: id }).limit(1).toArray(),
            submissionFiles.find({ _id: id }).limit(1).toArray()
        ]);
        const file = assignmentRows[0] || submissionRows[0];
        if (!file) return fail(res, 404, "找不到檔案。");
        const metadata = file.metadata || {};
        const { assignment, course } = await getAccessibleAssignment(metadata.assignmentId, req.user);
        if (!assignment || !course || metadata.courseId !== course.id) {
            return fail(res, 404, "找不到檔案，或你沒有查看權限。");
        }
        if (metadata.kind === "submission" &&
            (req.user.role === "student" && metadata.studentId !== req.user.id)) {
            return fail(res, 404, "找不到檔案，或你沒有查看權限。");
        }
        if (metadata.kind === "submission" && req.user.role === "teacher") {
            if (!(course.studentIds || []).includes(metadata.studentId)) {
                return fail(res, 404, "找不到檔案，或你沒有查看權限。");
            }
            const fileId = file._id.toString();
            const linkedSubmission = metadata.status === "submitted"
                ? await submissions.findOne({
                    assignmentId: assignment.id,
                    courseId: course.id,
                    studentId: metadata.studentId,
                    status: "submitted",
                    ...(metadata.submissionId ? { submissionId: metadata.submissionId } : {}),
                    "files.id": fileId
                })
                : metadata.status === "draft" && metadata.linkedSubmissionId
                    ? await submissions.findOne({
                    submissionId: metadata.linkedSubmissionId,
                    assignmentId: assignment.id,
                    courseId: course.id,
                    studentId: metadata.studentId,
                    status: "submitted"
                })
                    : null;
            const referencedBySubmission = linkedSubmission &&
                (metadata.status === "submitted"
                    ? linkedSubmission.files
                    : linkedSubmission.draftSnapshot?.files
                )?.some(item => item.id === fileId);
            if (!referencedBySubmission) {
                return fail(res, 404, "找不到檔案，或你沒有查看權限。");
            }
        }
        if (metadata.kind === "submission" && metadata.status === "pending") {
            return fail(res, 404, "找不到檔案，或你沒有查看權限。");
        }
        const contentType = metadata.contentType || "application/octet-stream";
        const canPreview = contentType === "application/pdf" || contentType.startsWith("image/");
        const disposition = req.query.preview === "1" && canPreview ? "inline" : "attachment";
        res.set("Content-Type", contentType);
        res.set("Content-Disposition", disposition + "; filename*=UTF-8''" + encodeURIComponent(file.filename));
        res.set("X-Content-Type-Options", "nosniff");
        const stream = (metadata.kind === "submission" ? submissionFiles : assignmentFiles).openDownloadStream(id);
        stream.on("error", error => {
            if (!res.headersSent) fail(res, 404, "找不到檔案。");
            else res.destroy(error);
        });
        stream.pipe(res);
    });

    router.get("/:id", async (req, res) => {
        const { assignment } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment) return fail(res, 404, "找不到作業，或你沒有查看權限。");
        res.json({ success: true, assignment });
    });

    router.use((req, res) => fail(res, 404, "找不到作業服務路徑。"));

    return router;
}

module.exports = { createAssignmentRouter, MAX_FILE_SIZE };
