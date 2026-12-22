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

// 以指定狀態碼和訊息回傳統一格式的作業錯誤。
function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

// 解碼檔名並移除路徑，檢查長度、控制字元與允許的副檔名。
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

// 將檔案內容與相關資訊寫入 GridFS，完成後回傳檔案摘要。
function uploadFile(bucket, body, details, metadata) {
    // 以 Promise 包裝上傳串流，監聽失敗與完成事件後寫入內容。
    return new Promise((resolve, reject) => {
        const stream = bucket.openUploadStream(details.filename, {
            metadata: { ...metadata, contentType: details.contentType }
        });
        stream.once("error", reject);
        // 上傳完成後取出檔案識別碼，連同檔名、格式與大小回傳。
        stream.once("finish", () => resolve({
            id: stream.id.toString(),
            filename: details.filename,
            contentType: details.contentType,
            length: body.length
        }));
        stream.end(body);
    });
}

// 舊資料可能沒有附件欄位，沒有附件時回傳空清單。
function submissionFilesOf(record) {
    if (!record || !record.files) return [];
    return record.files;
}

function attachmentIds(record) {
    const ids = [];
    for (const file of submissionFilesOf(record)) {
        if (ObjectId.isValid(file.id)) ids.push(new ObjectId(file.id));
    }
    return ids;
}

// 將學號切成數字與文字逐段比較，讓數字段依實際數值排序。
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
    let leftParts = a.match(/\d+|\D+/g);
    let rightParts = b.match(/\d+|\D+/g);
    if (!leftParts) leftParts = [];
    if (!rightParts) rightParts = [];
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

// 建立作業路由，分別管理教材附件、學生草稿與正式繳交資料。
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

    // 依作業與學生查詢尚未提交的草稿，取最近更新的一筆。
    async function getActiveDraft(assignmentId, studentId) {
        return drafts.findOne({ assignmentId, studentId, status: "draft" }, {
            sort: { updatedAt: -1 }
        });
    }

    // 沿用現有草稿，缺少時建立空稿，若同時建立則重查既有紀錄。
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

    // 比對修課名單與學生帳號，取得可列入繳交統計的學生識別碼。
    async function getEligibleStudentIds(course) {
        if (!Array.isArray(course.studentIds)) return [];
        const enrolledIds = Array.from(new Set(course.studentIds));
        if (!enrolledIds.length) return [];
        const students = await users.find({
            id: { $in: enrolledIds },
            role: "student"
        }, {
            projection: { _id: 0, id: 1 }
        }).toArray();
        // 取出查到的學生識別碼，透過集合排除重複值。
        const ids = new Set();
        for (const student of students) ids.add(student.id);
        return Array.from(ids);
    }

    // 依角色比對授課教師或修課名單，僅查詢有權存取的課程。
    async function getAccessibleCourse(courseId, user) {
        if (!courseId) return null;
        const allowed = user.role === "teacher"
            ? { id: courseId, teacherId: user.id }
            : { id: courseId, studentIds: user.id };
        return courses.findOne(allowed);
    }

    // 先查作業再核對所屬課程權限，成功時一併回傳兩者。
    async function getAccessibleAssignment(id, user) {
        const assignment = await assignments.findOne({ id });
        if (!assignment) return { error: "找不到作業。" };
        const course = await getAccessibleCourse(assignment.courseId, user);
        if (!course) return { error: "找不到作業，或你沒有查看權限。" };
        return { assignment, course };
    }

    // 確認上傳內容為非空二進位資料，再檢查檔名與格式。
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

    // 確認課程權限後列出作業，按作業統計已正式繳交的修課學生人數。
    router.get("/course/:courseId", async (req, res) => {
        const course = await getAccessibleCourse(req.params.courseId, req.user);
        if (!course) return fail(res, 404, "找不到這門課程，或你沒有查看權限。");
        const [rows, eligibleStudentIds] = await Promise.all([
            assignments.find({ courseId: course.id }).sort({ dueAt: 1, createdAt: -1 }).toArray(),
            getEligibleStudentIds(course)
        ]);
        // 收集課程內的作業識別碼，限定繳交統計的範圍。
        const ids = rows.map(row => row.id);
        let counts = [];
        if (ids.length > 0) {
            counts = await submissions.aggregate([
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
            ]).toArray();
        }
        // 用作業識別碼索引統計結果，方便逐筆查詢繳交人數。
        const stats = new Map();
        for (const count of counts) stats.set(count._id, count);

        for (const row of rows) {
            const count = stats.get(row.id);
            row.submittedCount = 0;
            row.submitted = false;
            if (count) {
                row.submittedCount = count.submittedCount;
                if (req.user.role === "student") {
                    row.submitted = count.studentIds.includes(req.user.id);
                }
            }
        }
        res.json({ success: true, memberCount: eligibleStudentIds.length, assignments: rows });
    });

    // 驗證作業欄位、配分、期限及授課權限，再建立作業。
    router.post("/", async (req, res) => {
        if (req.user.role !== "teacher") return fail(res, 403, "只有教師可以發布作業。");
        const { courseId, title, description, dueAt, maxScore = 100 } = req.body || {};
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

    // 核對教師權限與格式後上傳附件，更新作業失敗時移除檔案。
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

    // 確認修課資格及期限後上傳檔案，將檔案掛到學生目前的草稿。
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

    // 改寫舊版上傳路徑，交由草稿檔案路由處理。
    router.post("/:id/submissions/files", rawFile, async (req, res, next) => {
        req.url = req.url.replace(/\/files$/, "/drafts/files");
        return router.handle(req, res, next);
    });

    // 在截止前檢查學生權限與文字長度，建立或更新個人草稿。
    router.patch("/:id/submissions/drafts/text", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以儲存草稿。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法修改草稿。");
        }
        if (!req.body || typeof req.body.text !== "string") return fail(res, 400, "請提供草稿文字內容。");
        const text = req.body.text.trim();
        if (text.length > 5000) return fail(res, 400, "文字內容最多 5000 字。");
        const now = new Date();
        const draft = await ensureActiveDraft(assignment, course, req.user, now);
        await drafts.updateOne(
            { draftId: draft.draftId, status: "draft" },
            { $set: { text, updatedAt: now, studentName: req.user.name } }
        );
        res.json({ success: true, draftText: text });
    });

    // 截止前驗證學生與檔案，將正式附件上傳並標為待提交。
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

    // 驗證權限、期限與字數後，依作業和學生暫存正式繳交說明。
    router.patch("/:id/submissions/formal/draft", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以儲存正式繳交內容。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法修改正式繳交內容。");
        }
        if (!req.body || typeof req.body.text !== "string") return fail(res, 400, "請提供正式繳交說明。");
        const text = req.body.text.trim();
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

    // 驗證期限與繳交內容，以請求識別碼避免重複提交並保留草稿快照。
    router.post("/:id/submissions", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以繳交作業。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法繳交。");
        }
        let body = req.body;
        if (!body) body = {};
        if (body.text !== undefined && typeof body.text !== "string") {
            return fail(res, 400, "正式繳交說明格式無效。");
        }
        if (body.fileIds !== undefined && !Array.isArray(body.fileIds)) {
            return fail(res, 400, "正式繳交檔案資料無效。");
        }
        let text = "";
        if (body.text) text = body.text.trim();
        let requestId = body.requestId;
        if (typeof requestId !== "string" || !requestId) requestId = randomUUID();
        let fileIds = body.fileIds;
        if (!fileIds) fileIds = [];
        if (text.length > 5000) return fail(res, 400, "文字內容最多 5000 字。");
        if (requestId.length > 100) return fail(res, 400, "提交識別碼無效。");
        // 逐一驗證檔案識別碼格式，再用集合檢查是否重複。
        const seenIds = new Set();
        const objectIds = [];
        for (const id of fileIds) {
            if (typeof id !== "string" || !ObjectId.isValid(id) || seenIds.has(id)) {
                return fail(res, 400, "正式繳交檔案資料無效，請重新選擇檔案。");
            }
            seenIds.add(id);
            objectIds.push(new ObjectId(id));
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
            // 在同一筆交易中重查期限與檔案歸屬，寫入繳交紀錄並清除暫存。
            result = await db.client.withSession(session => session.withTransaction(async () => {
                const existing = await submissions.findOne({
                    assignmentId: assignment.id, studentId: req.user.id, requestId
                }, { session });
                if (existing) return { submission: existing };
                if (new Date(assignment.dueAt) <= new Date()) return { deadline: true };

                const draft = await drafts.findOne({
                    assignmentId: assignment.id, studentId: req.user.id, status: "draft"
                }, { sort: { updatedAt: -1 }, session });
                let submittedFiles = [];
                if (objectIds.length > 0) {
                    submittedFiles = await submissionFiles.find({
                        _id: { $in: objectIds },
                        "metadata.kind": "submission",
                        "metadata.status": "pending",
                        "metadata.assignmentId": assignment.id,
                        "metadata.studentId": req.user.id
                    }, { session }).toArray();
                }
                if (submittedFiles.length !== fileIds.length) return { invalidFiles: true };

                const draftFiles = submissionFilesOf(draft);
                let draftText = "";
                let draftId = null;
                let draftSnapshot = null;
                if (draft) {
                    draftText = draft.text || "";
                    draftId = draft.draftId || null;
                    draftSnapshot = { draftId: draft.draftId, text: draftText, files: draftFiles, capturedAt: now };
                }
                if (!text && !fileIds.length && !draftText && !draftFiles.length) return { empty: true };

                const submission = {
                    id: submissionId,
                    submissionId,
                    requestId,
                    draftId,
                    draftSnapshot,
                    assignmentId: assignment.id,
                    courseId: course.id,
                    studentId: req.user.id,
                    studentName: req.user.name,
                    text,
                    // 取出檔案資訊並標記繳交時間，組成正式附件清單。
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
                        { _id: { $in: objectIds } },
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
                    // 收集草稿附件的識別碼，準備連結正式繳交紀錄。
                    const draftFileIds = attachmentIds(draft);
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

    // 移除網址末尾的 submit，轉交共用的正式繳交路由。
    router.post("/:id/submissions/submit", async (req, res, next) => {
        req.url = req.url.replace(/\/submit$/, "");
        return router.handle(req, res, next);
    });

    // 核對學生身分和期限，刪除本人指定或最新的繳交並還原關聯草稿。
    async function deleteOwnSubmissionRecord(req, res, submissionId) {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以刪除自己的繳交紀錄。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) return fail(res, 404, "找不到作業或你沒有查看權限。");
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法刪除繳交紀錄。");
        }
        const filter = { assignmentId: assignment.id, studentId: req.user.id };
        if (submissionId) filter.submissionId = submissionId;
        const row = await submissions.findOne(filter, { sort: { submittedAt: -1 } });
        if (!row) return fail(res, 404, "找不到自己的繳交紀錄。");

        const fileIds = attachmentIds(row);
        // 將刪除繳交、清除正式附件與還原草稿放在同一筆交易中。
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
                const draftFileIds = attachmentIds(row.draftSnapshot);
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

    // 讀取路徑中的繳交識別碼，交由共用流程刪除本人指定的紀錄。
    router.delete("/:id/submissions/:submissionId", async (req, res) => {
        return deleteOwnSubmissionRecord(req, res, req.params.submissionId);
    });

    // 省略繳交識別碼，由共用流程刪除本人最近一次繳交。
    router.delete("/:id/submissions", async (req, res) => {
        return deleteOwnSubmissionRecord(req, res);
    });

    // 截止前核對附件屬於本人的待提交檔案，再移除檔案與暫存清單項目。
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

    // 截止前查找本人草稿中的附件，刪除檔案並更新草稿清單。
    router.delete("/:id/submissions/drafts/files/:fileId", async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以刪除草稿檔案。");
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) return fail(res, 404, "找不到作業或你沒有查看權限。");
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法刪除草稿。");
        }
        if (!ObjectId.isValid(req.params.fileId)) return fail(res, 404, "找不到草稿檔案。");
        const draft = await getActiveDraft(assignment.id, req.user.id);
        // 用路徑指定的識別碼比對草稿附件，避免刪除其他檔案。
        const file = submissionFilesOf(draft).find(item => item.id === req.params.fileId);
        if (!file) return fail(res, 404, "找不到尚未繳交的草稿檔案。");
        await submissionFiles.delete(new ObjectId(file.id));
        await drafts.updateOne(
            { draftId: draft.draftId, status: "draft" },
            { $pull: { files: { id: req.params.fileId } }, $set: { updatedAt: new Date() } }
        );
        res.json({ success: true });
    });

    // 依角色查詢繳交紀錄，教師另取得名單，學生另取得個人草稿與暫存。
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
        // 教師查詢全班，學生則從本人繳交紀錄取出不重複的學生識別碼。
        let memberIds = eligibleStudentIds;
        if (req.user.role !== "teacher") {
            const ids = new Set();
            for (const row of rows) ids.add(row.studentId);
            memberIds = Array.from(ids);
        }
        const members = await users.find({ id: { $in: memberIds }, role: "student" }, {
            projection: { _id: 0, id: 1, name: 1, studentNumber: 1 }
        }).toArray();
        // 依學生識別碼建立對照表，用於查找姓名與學號。
        const names = new Map();
        for (const member of members) names.set(member.id, member);

        const submissionsView = [];
        for (const row of rows) {
            const member = names.get(row.studentId);
            let studentName = row.studentName;
            let studentNumber = "";
            if (member && member.name) studentName = member.name;
            if (member && member.studentNumber) studentNumber = member.studentNumber;
            submissionsView.push({
                ...row,
                studentName,
                studentNumber,
                files: submissionFilesOf(row),
                draftSnapshot: row.draftSnapshot || null
            });
        }
        if (req.user.role === "teacher") {
            // 先按學號排列繳交紀錄，學號相同時再比較姓名。
            submissionsView.sort((left, right) => {
                const numberResult = studentNumberComparator(left.studentNumber, right.studentNumber);
                if (numberResult !== 0) return numberResult;
                return String(left.studentName).localeCompare(String(right.studentName), "zh-Hant");
            });
            // 紀錄已按時間由新到舊排列，同一筆繳交只計算一次。
            const submissionsByStudent = new Map();
            for (const submission of submissionsView) {
                let summary = submissionsByStudent.get(submission.studentId);
                if (!summary) {
                    summary = { ids: new Set(), latest: submission.submittedAt };
                    submissionsByStudent.set(submission.studentId, summary);
                }
                summary.ids.add(submission.submissionId);
            }
            const students = [];
            for (const student of members) {
                const summary = submissionsByStudent.get(student.id);
                let submittedAt = null;
                let submissionCount = 0;
                if (summary) {
                    submittedAt = summary.latest || null;
                    submissionCount = summary.ids.size;
                }
                students.push({ ...student, submitted: submissionCount > 0, submittedAt, submissionCount });
            }
            // 先按學號再按姓名排序，產生教師查看的學生名單。
            students.sort((left, right) => {
                const numberResult = studentNumberComparator(left.studentNumber, right.studentNumber);
                if (numberResult !== 0) return numberResult;
                return String(left.name).localeCompare(String(right.name), "zh-Hant");
            });
            // 篩出沒有正式繳交紀錄的學生，組成未繳名單。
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
                // 將待提交檔案轉成前端可用的附件摘要，保留上傳時間。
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

    // 核對授課及修課關係，查詢指定學生的歷次繳交並標示次序。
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
        // 以繳交識別碼建立對照表，合併重複的繳交紀錄。
        const uniqueRows = new Map();
        for (const row of rows) uniqueRows.set(row.submissionId, row);

        // 最新的紀錄在前，所以從總次數往回編號。
        const history = [];
        let attemptNumber = uniqueRows.size;
        for (const row of uniqueRows.values()) {
            history.push({
                submissionId: row.submissionId,
                attemptNumber,
                submittedAt: row.submittedAt,
                text: row.text || "",
                files: submissionFilesOf(row),
                draftSnapshot: row.draftSnapshot || null
            });
            attemptNumber--;
        }
        res.json({
            success: true,
            assignment: { id: assignment.id, title: assignment.title, courseId: course.id },
            student,
            submissionCount: history.length,
            submissions: history
        });
    });

    // 檢查課程與檔案權限後以串流傳送，僅允許圖片和 PDF 線上預覽。
    router.get("/files/:fileId", async (req, res) => {
        if (!ObjectId.isValid(req.params.fileId)) return fail(res, 404, "找不到檔案。");
        const id = new ObjectId(req.params.fileId);
        const [assignmentRows, submissionRows] = await Promise.all([
            assignmentFiles.find({ _id: id }).limit(1).toArray(),
            submissionFiles.find({ _id: id }).limit(1).toArray()
        ]);
        const file = assignmentRows[0] || submissionRows[0];
        if (!file) return fail(res, 404, "找不到檔案。");
        let metadata = file.metadata;
        if (!metadata) metadata = {};
        const { assignment, course } = await getAccessibleAssignment(metadata.assignmentId, req.user);
        if (!assignment || !course || metadata.courseId !== course.id) {
            return fail(res, 404, "找不到檔案，或你沒有查看權限。");
        }
        if (metadata.kind === "submission" &&
            (req.user.role === "student" && metadata.studentId !== req.user.id)) {
            return fail(res, 404, "找不到檔案，或你沒有查看權限。");
        }
        if (metadata.kind === "submission" && req.user.role === "teacher") {
            if (!course.studentIds || !course.studentIds.includes(metadata.studentId)) {
                return fail(res, 404, "找不到檔案，或你沒有查看權限。");
            }
            const fileId = file._id.toString();
            const filter = {
                assignmentId: assignment.id,
                courseId: course.id,
                studentId: metadata.studentId,
                status: "submitted"
            };
            let referencedFiles = [];
            if (metadata.status === "submitted") {
                filter["files.id"] = fileId;
                if (metadata.submissionId) filter.submissionId = metadata.submissionId;
                const linkedSubmission = await submissions.findOne(filter);
                referencedFiles = submissionFilesOf(linkedSubmission);
            } else if (metadata.status === "draft" && metadata.linkedSubmissionId) {
                filter.submissionId = metadata.linkedSubmissionId;
                const linkedSubmission = await submissions.findOne(filter);
                if (linkedSubmission) referencedFiles = submissionFilesOf(linkedSubmission.draftSnapshot);
            }
            // 即使已查到繳交紀錄，仍要確認檔案確實在正式附件或草稿快照內。
            const referencedBySubmission = referencedFiles.some(item => item.id === fileId);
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
        // 串流失敗時若尚未送出標頭就回傳 404，否則中止傳輸。
        stream.on("error", error => {
            if (!res.headersSent) fail(res, 404, "找不到檔案。");
            else res.destroy(error);
        });
        stream.pipe(res);
    });

    // 依識別碼查詢作業，確認課程存取權限後回傳詳情。
    router.get("/:id", async (req, res) => {
        const { assignment } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment) return fail(res, 404, "找不到作業，或你沒有查看權限。");
        res.json({ success: true, assignment });
    });

    // 攔截未匹配的作業路徑，統一回傳 404。
    router.use((req, res) => fail(res, 404, "找不到作業服務路徑。"));

    return router;
}

module.exports = { createAssignmentRouter, MAX_FILE_SIZE };
