"use strict";

const express = require("express");

// 用指定狀態碼和訊息回傳統一格式的評分錯誤。
function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

// 建立評分權限中介函式，保留路由允許的角色供請求比對。
function requireRole(role) {
    // 核對登入角色，符合才放行，否則回傳 403。
    return (req, res, next) => {
        if (req.user.role !== role) return fail(res, 403, "目前的身分無法執行此操作。");
        next();
    };
}

// 依序讀取標題與舊版名稱，兩者都缺少時顯示未命名作業。
function assignmentTitle(assignment) {
    return assignment.title || assignment.name || "未命名作業";
}

// 讀取作業滿分，若非有限正數則預設為 100 分。
function maxScoreOf(assignment) {
    return Number.isFinite(assignment.maxScore) && assignment.maxScore > 0 ? assignment.maxScore : 100;
}

// 建立評分路由，依角色提供批改、儲存分數與成績查詢。
function createGradingRouter(db) {
    const router = express.Router();
    const courses = db.collection("courses");
    const assignments = db.collection("assignments");
    const submissions = db.collection("assignmentSubmissions");
    const grades = db.collection("grades");
    const users = db.collection("users");

    // 確認教師為授課者後，依作業與學生彙整歷次繳交及評分。
    router.get("/teacher/courses/:courseId/assignments", requireRole("teacher"), async (req, res) => {
        const course = await courses.findOne({ id: req.params.courseId, teacherId: req.user.id }, {
            projection: { _id: 0, id: 1, name: 1 }
        });
        if (!course) return fail(res, 404, "找不到課程，或你沒有查看權限。");

        const rows = await assignments.find({ courseId: course.id }).sort({ createdAt: 1, id: 1 }).toArray();
        // 收集課內作業識別碼，供批次查詢繳交紀錄與成績。
        const assignmentIds = rows.map(row => row.id);
        const [submitted, savedGrades] = assignmentIds.length ? await Promise.all([
            submissions.find({ assignmentId: { $in: assignmentIds }, status: "submitted" })
                .sort({ submittedAt: -1, _id: -1 }).toArray(),
            grades.find({ assignmentId: { $in: assignmentIds } }).toArray()
        ]) : [[], []];
        // 從繳交紀錄取出學生識別碼，排除空值並去重。
        const studentIds = [...new Set(submitted.map(row => row.studentId).filter(Boolean))];
        const students = studentIds.length ? await users.find({ id: { $in: studentIds }, role: "student" }, {
            projection: { _id: 0, id: 1, name: 1, email: 1 }
        }).toArray() : [];
        // 以學生識別碼建立對照表，供繳交紀錄查找個人資料。
        const studentMap = new Map(students.map(student => [student.id, student]));
        // 以作業與學生識別碼組成索引，對應每位學生的評分。
        const gradeMap = new Map(savedGrades.map(grade => [`${grade.assignmentId}:${grade.studentId}`, grade]));
        const groupedSubmissions = new Map();
        const assignmentIdSet = new Set(assignmentIds);

        for (const submission of submitted) {
            const student = studentMap.get(submission.studentId);
            if (!student || !assignmentIdSet.has(submission.assignmentId)) continue;
            const key = `${submission.assignmentId}:${submission.studentId}`;
            let group = groupedSubmissions.get(key);
            if (!group) {
                const grade = gradeMap.get(key);
                group = {
                    assignmentId: submission.assignmentId,
                    student,
                    submissions: [],
                    grade: grade ? {
                        score: grade.score,
                        feedback: grade.feedback || "",
                        gradedAt: grade.gradedAt
                    } : null
                };
                groupedSubmissions.set(key, group);
            }
            group.submissions.push({
                id: submission.submissionId || submission.id,
                submittedAt: submission.submittedAt || submission.createdAt || null,
                text: submission.text || "",
                // 排除草稿，只提供正式檔案的識別碼與檔名。
                files: (submission.files || []).filter(file => file.status !== "draft").map(file => ({
                    id: file.id,
                    filename: file.filename
                }))
            });
        }

        // 為每份作業建立空清單，以便依作業歸類繳交紀錄。
        const byAssignment = new Map(rows.map(row => [row.id, []]));
        for (const group of groupedSubmissions.values()) {
            byAssignment.get(group.assignmentId).push({
                student: group.student,
                submission: group.submissions[0],
                submissions: group.submissions,
                grade: group.grade
            });
        }

        res.json({
            success: true,
            course,
            // 整理作業標題、滿分與期限，附上該作業的繳交清單。
            assignments: rows.map(row => ({
                id: row.id,
                title: assignmentTitle(row),
                maxScore: maxScoreOf(row),
                dueAt: row.dueAt || row.deadline || null,
                submissions: byAssignment.get(row.id) || []
            }))
        });
    });

    // 核對授課權限、分數範圍與繳交紀錄，再新增或更新分數和回饋。
    router.put("/assignments/:assignmentId/students/:studentId/grade", requireRole("teacher"), async (req, res) => {
        const { score, feedback = "" } = req.body || {};
        if (!Number.isFinite(score) || typeof feedback !== "string" || feedback.length > 2000) {
            return fail(res, 400, "請輸入有效分數與 2000 字內的回饋。");
        }
        const assignment = await assignments.findOne({ id: req.params.assignmentId });
        if (!assignment) return fail(res, 404, "找不到這份作業。");
        const course = await courses.findOne({ id: assignment.courseId, teacherId: req.user.id }, {
            projection: { _id: 1 }
        });
        if (!course) return fail(res, 403, "你沒有批改這份作業的權限。");
        const maxScore = maxScoreOf(assignment);
        if (score < 0 || score > maxScore) return fail(res, 400, `分數須介於 0 至 ${maxScore} 分。`);

        const submission = await submissions.findOne({
            assignmentId: assignment.id, studentId: req.params.studentId, status: { $ne: "draft" }
        }, { projection: { _id: 1 } });
        if (!submission) return fail(res, 404, "找不到這位學生的繳交資料。");

        const gradedAt = new Date();
        await grades.updateOne(
            { assignmentId: assignment.id, studentId: req.params.studentId },
            { $set: {
                assignmentId: assignment.id,
                courseId: assignment.courseId,
                studentId: req.params.studentId,
                score,
                feedback: feedback.trim(),
                gradedBy: req.user.id,
                gradedAt
            } },
            { upsert: true }
        );
        res.json({ success: true, grade: { score, feedback: feedback.trim(), gradedAt } });
    });

    // 確認修課資格後，逐份列出作業與本人最近繳交時間及評分。
    router.get("/student/courses/:courseId/grades", requireRole("student"), async (req, res) => {
        const course = await courses.findOne({ id: req.params.courseId, studentIds: req.user.id }, {
            projection: { _id: 0, id: 1, name: 1 }
        });
        if (!course) return fail(res, 404, "找不到課程，或你沒有查看權限。");

        const rows = await assignments.find({ courseId: course.id }).sort({ createdAt: 1, id: 1 }).toArray();
        // 收集課內作業識別碼，用來查詢本人的繳交與評分紀錄。
        const ids = rows.map(row => row.id);
        const [mine, savedGrades] = ids.length ? await Promise.all([
            submissions.find({
                assignmentId: { $in: ids }, studentId: req.user.id, status: { $ne: "draft" }
            }).sort({ submittedAt: -1, _id: -1 }).toArray(),
            grades.find({ assignmentId: { $in: ids }, studentId: req.user.id }).toArray()
        ]) : [[], []];
        const submissionMap = new Map();
        for (const submission of mine) {
            if (!submissionMap.has(submission.assignmentId)) {
                submissionMap.set(submission.assignmentId, submission);
            }
        }
        // 以作業識別碼索引個人成績，供作業清單逐筆查找。
        const gradeMap = new Map(savedGrades.map(row => [row.assignmentId, row]));

        res.json({
            success: true,
            course,
            // 依作業配對最近一次繳交與評分，缺少的紀錄以空值表示。
            grades: rows.map(row => {
                const submission = submissionMap.get(row.id);
                const grade = gradeMap.get(row.id);
                return {
                    assignment: {
                        id: row.id,
                        title: assignmentTitle(row),
                        maxScore: maxScoreOf(row),
                        dueAt: row.dueAt || row.deadline || null
                    },
                    submittedAt: submission?.submittedAt || submission?.createdAt || null,
                    grade: grade ? { score: grade.score, feedback: grade.feedback || "", gradedAt: grade.gradedAt } : null
                };
            })
        });
    });

    return router;
}

module.exports = { createGradingRouter };
