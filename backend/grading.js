"use strict";

const express = require("express");

function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

function requireRole(role) {
    return (req, res, next) => {
        if (req.user.role !== role) return fail(res, 403, "目前的身分無法執行此操作。");
        next();
    };
}

function assignmentTitle(assignment) {
    return assignment.title || assignment.name || "未命名作業";
}

function maxScoreOf(assignment) {
    return Number.isFinite(assignment.maxScore) && assignment.maxScore > 0 ? assignment.maxScore : 100;
}

function createGradingRouter(db) {
    const router = express.Router();
    const courses = db.collection("courses");
    const assignments = db.collection("assignments");
    const submissions = db.collection("assignmentSubmissions");
    const grades = db.collection("grades");
    const users = db.collection("users");

    // 教師只能查看自己課程的作業與繳交資料。
    router.get("/teacher/courses/:courseId/assignments", requireRole("teacher"), async (req, res) => {
        const course = await courses.findOne({ id: req.params.courseId, teacherId: req.user.id }, {
            projection: { _id: 0, id: 1, name: 1 }
        });
        if (!course) return fail(res, 404, "找不到課程，或你沒有查看權限。");

        const rows = await assignments.find({ courseId: course.id }).sort({ createdAt: 1, id: 1 }).toArray();
        const assignmentIds = rows.map(row => row.id);
        const [submitted, savedGrades] = assignmentIds.length ? await Promise.all([
            submissions.find({ assignmentId: { $in: assignmentIds }, status: "submitted" })
                .sort({ submittedAt: -1, _id: -1 }).toArray(),
            grades.find({ assignmentId: { $in: assignmentIds } }).toArray()
        ]) : [[], []];
        const studentIds = [...new Set(submitted.map(row => row.studentId).filter(Boolean))];
        const students = studentIds.length ? await users.find({ id: { $in: studentIds }, role: "student" }, {
            projection: { _id: 0, id: 1, name: 1, email: 1 }
        }).toArray() : [];
        const studentMap = new Map(students.map(student => [student.id, student]));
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
                files: (submission.files || []).filter(file => file.status !== "draft").map(file => ({
                    id: file.id,
                    filename: file.filename
                }))
            });
        }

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
            assignments: rows.map(row => ({
                id: row.id,
                title: assignmentTitle(row),
                maxScore: maxScoreOf(row),
                dueAt: row.dueAt || row.deadline || null,
                submissions: byAssignment.get(row.id) || []
            }))
        });
    });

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

    // 學生只能查詢自己已繳交作業的批改結果。
    router.get("/student/courses/:courseId/grades", requireRole("student"), async (req, res) => {
        const course = await courses.findOne({ id: req.params.courseId, studentIds: req.user.id }, {
            projection: { _id: 0, id: 1, name: 1 }
        });
        if (!course) return fail(res, 404, "找不到課程，或你沒有查看權限。");

        const rows = await assignments.find({ courseId: course.id }).sort({ createdAt: 1, id: 1 }).toArray();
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
        const gradeMap = new Map(savedGrades.map(row => [row.assignmentId, row]));

        res.json({
            success: true,
            course,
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
