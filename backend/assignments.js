"use strict";

const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { GridFSBucket, ObjectId } = require("mongodb");
const express = require("express");

const MAX_FILE_SIZE = 10 * 1024 * 1024;
const FILE_TYPES = {
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".gif": "image/gif",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".ppt": "application/vnd.ms-powerpoint",
    ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ".webp": "image/webp",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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

async function updateSubmission(submissions, filter, update) {
    try {
        await submissions.updateOne(filter, update, { upsert: true });
    } catch (error) {
        if (error.code !== 11000) throw error;
        await submissions.updateOne(filter, update);
    }
    return submissions.findOne(filter);
}

function createAssignmentRouter(db) {
    const router = express.Router();
    const courses = db.collection("courses");
    const users = db.collection("users");
    const assignments = db.collection("assignments");
    const submissions = db.collection("assignmentSubmissions");
    const assignmentFiles = new GridFSBucket(db, { bucketName: "assignmentFiles" });
    const submissionFiles = new GridFSBucket(db, { bucketName: "submissionFiles" });
    const rawFile = express.raw({ type: "application/octet-stream", limit: MAX_FILE_SIZE });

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
            fail(res, 400, "檔案名稱或格式不支援，請上傳 PDF、圖片或 Office 文件。");
            return null;
        }
        return details;
    }

    router.get("/course/:courseId", async (req, res) => {
        const course = await getAccessibleCourse(req.params.courseId, req.user);
        if (!course) return fail(res, 404, "找不到這門課程，或你沒有查看權限。");
        const rows = await assignments.find({ courseId: course.id }).sort({ dueAt: 1, createdAt: -1 }).toArray();
        const ids = rows.map(row => row.id);
        const counts = ids.length ? await submissions.aggregate([
            { $match: { assignmentId: { $in: ids } } },
            { $group: { _id: "$assignmentId", submittedCount: { $sum: 1 }, studentIds: { $addToSet: "$studentId" } } }
        ]).toArray() : [];
        const stats = new Map(counts.map(row => [row._id, row]));
        res.json({
            success: true,
            memberCount: course.studentIds?.length || 0,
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
        if (typeof courseId !== "string" || !courseId) return fail(res, 400, "請指定課程。");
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
        const course = await getAccessibleCourse(courseId, req.user);
        if (!course) return fail(res, 404, "找不到這門課程，或你不是授課教師。");
        const now = new Date();
        const assignment = {
            id: "assignment-" + randomUUID(),
            courseId,
            title: title.trim(),
            description: description.trim(),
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

    router.post("/:id/submissions/files", rawFile, async (req, res) => {
        if (req.user.role !== "student") return fail(res, 403, "只有學生可以上傳繳交檔案。");
        const details = await requireUpload(req, res);
        if (!details) return;
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "你不是這門課程的修課學生。");
        }
        if (new Date(assignment.dueAt) <= new Date()) {
            return fail(res, 409, "作業已截止，無法繳交。");
        }
        const now = new Date();
        const file = await uploadFile(submissionFiles, req.body, details, {
            kind: "submission", assignmentId: assignment.id, courseId: course.id,
            studentId: req.user.id, ownerId: req.user.id
        });
        try {
            await updateSubmission(submissions, {
                assignmentId: assignment.id, studentId: req.user.id
            }, {
                $set: { studentName: req.user.name, updatedAt: now, status: "submitted" },
                $setOnInsert: {
                    id: "submission-" + randomUUID(), assignmentId: assignment.id,
                    courseId: course.id, studentId: req.user.id, text: "",
                    submittedAt: now
                },
                $push: { files: file }
            });
        } catch (error) {
            await submissionFiles.delete(new ObjectId(file.id));
            throw error;
        }
        res.status(201).json({ success: true, file });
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
        const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
        if (text.length > 5000) return fail(res, 400, "文字內容最多 5000 字。");
        const filter = { assignmentId: assignment.id, studentId: req.user.id };
        const existing = await submissions.findOne(filter);
        if (!text && !existing?.files?.length) {
            return fail(res, 400, "請輸入文字內容或選擇繳交檔案。");
        }
        const now = new Date();
        await updateSubmission(submissions, filter, {
            $set: { text, studentName: req.user.name, updatedAt: now, status: "submitted" },
            $setOnInsert: {
                id: "submission-" + randomUUID(), assignmentId: assignment.id,
                courseId: course.id, studentId: req.user.id, submittedAt: now, files: []
            }
        });
        res.json({ success: true, submission: await submissions.findOne(filter) });
    });

    router.get("/:id/submissions", async (req, res) => {
        const { assignment, course } = await getAccessibleAssignment(req.params.id, req.user);
        if (!assignment || !course) {
            return fail(res, 404, assignment?.error || "找不到作業，或你沒有查看權限。");
        }
        const filter = { assignmentId: assignment.id };
        if (req.user.role === "student") filter.studentId = req.user.id;
        const rows = await submissions.find(filter).sort({ submittedAt: -1 }).toArray();
        const ids = [...new Set(rows.map(row => row.studentId))];
        const members = await users.find({ id: { $in: ids } }, {
            projection: { _id: 0, id: 1, name: 1, studentNumber: 1 }
        }).toArray();
        const names = new Map(members.map(member => [member.id, member]));
        res.json({
            success: true,
            submissions: rows.map(row => ({
                ...row,
                studentName: names.get(row.studentId)?.name || row.studentName,
                studentNumber: names.get(row.studentId)?.studentNumber || ""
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
        if (!assignment || !course) return fail(res, 404, "找不到檔案，或你沒有查看權限。");
        if (metadata.kind === "submission" &&
            (req.user.role === "student" && metadata.studentId !== req.user.id)) {
            return fail(res, 404, "找不到檔案，或你沒有查看權限。");
        }
        res.set("Content-Type", metadata.contentType || "application/octet-stream");
        res.set("Content-Disposition", "attachment; filename*=UTF-8''" + encodeURIComponent(file.filename));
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
