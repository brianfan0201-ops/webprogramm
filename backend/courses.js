"use strict";

const express = require("express");
const { randomInt, randomUUID } = require("node:crypto");

const { DEFAULT_CAPACITY, capacityOf, duringPeriod, getPeriods } = require("./periods");

function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

function requireRole(role) {
    return (req, res, next) => {
        if (req.user.role !== role) return fail(res, 403, "目前的身分無法執行此操作。");
        next();
    };
}

// 直接把課程歸屬放入 MongoDB 查詢條件，不能透過請求指定使用者。
function myCourses(user) {
    return user.role === "teacher" ? { teacherId: user.id } : { studentIds: user.id };
}

function courseFields(body, partial = false) {
    const fields = {};
    for (const [key, limit] of [["name", 100], ["description", 1000]]) {
        const value = body?.[key];
        if (partial && value === undefined) continue;
        if (typeof value !== "string" || !value.trim() || value.length > limit) return null;
        fields[key] = value.trim();
    }
    if (!partial || body?.capacity !== undefined) {
        const capacity = body?.capacity === undefined ? DEFAULT_CAPACITY : body.capacity;
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) return null;
        fields.capacity = capacity;
    }
    return Object.keys(fields).length ? fields : null;
}

function courseView(course, teacherName, showCode) {
    const { id, number, name, description, teacherId, studentIds } = course;
    const view = { id, number, name, description, teacherId, teacherName, memberCount: studentIds.length };
    view.capacity = capacityOf(course);
    view.pendingCount = course.pendingIds?.length || 0;
    if (showCode) view.code = course.code;
    return view;
}

function createCourseRouter(db) {
    const router = express.Router();
    const courses = db.collection("courses");
    const users = db.collection("users");
    const teacherOnly = requireRole("teacher");
    const notFound = "找不到這門課程，或你沒有查看權限。";
    const invalidFields = "請填寫課程名稱與描述，名稱最多 100 字，描述最多 1000 字，名額須為 1 至 10000 的整數。";

    // 一次查齊學生所有課程的教師姓名，課程本身只需保存帳號 ID。
    async function views(rows, user) {
        if (user.role === "teacher") {
            return rows.map(row => courseView(row, user.name, true));
        }
        const ids = [...new Set(rows.map(row => row.teacherId))];
        const teachers = await users.find({ id: { $in: ids }, role: "teacher" }, {
            projection: { _id: 0, id: 1, name: 1 }
        }).toArray();
        const names = new Map(teachers.map(teacher => [teacher.id, teacher.name]));
        return rows.map(row => courseView(row, names.get(row.teacherId) || "未知教師", false));
    }

    router.get("/", async (req, res) => {
        const periods = await getPeriods(db);
        const student = req.user.role === "student";
        const rows = await courses.find(student ? {} : myCourses(req.user)).sort({ createdAt: -1, id: 1 }).toArray();
        const all = await views(rows, req.user);
        if (!student) return res.json({ success: true, courses: all, periods });

        const enrolled = [];
        const catalog = [];
        for (const [i, row] of rows.entries()) {
            if (row.studentIds.includes(req.user.id)) enrolled.push(all[i]);
            else catalog.push({ ...all[i], pending: !!row.pendingIds?.includes(req.user.id) });
        }
        const results = await db.collection("enrollmentResults").find({ studentId: req.user.id }, {
            projection: { _id: 0, studentId: 0 }
        }).sort({ closedAt: -1, number: 1 }).toArray();
        const changes = await db.collection("enrollmentChanges").find({ studentId: req.user.id }, {
            projection: { _id: 0, courseId: 1, name: 1, number: 1, action: 1, changedAt: 1 }
        }).sort({ changedAt: -1 }).toArray();
        res.json({ success: true, courses: enrolled, periods, catalog, results, changes });
    });

    router.post("/", teacherOnly, async (req, res) => {
        const fields = courseFields(req.body);
        if (!fields) return fail(res, 400, invalidFields);

        // 由唯一索引處理同時開課，課號或代碼碰撞時重新產生。
        for (let attempt = 0; attempt < 5; attempt++) {
            const course = {
                id: "course-" + randomUUID(),
                number: "CS" + randomInt(100000, 1000000),
                code: randomInt(36 ** 6).toString(36).padStart(6, "0").toUpperCase(),
                ...fields,
                teacherId: req.user.id,
                studentIds: [],
                pendingIds: [],
                createdAt: new Date()
            };
            try {
                const result = await duringPeriod(db, "create", session => courses.insertOne(course, { session }));
                if (result.message) return fail(res, result.status, result.message);
                return res.status(201).json({ success: true, course: courseView(course, req.user.name, true) });
            } catch (error) {
                if (error.code !== 11000) throw error;
            }
        }
        fail(res, 503, "無法產生可用的課號或加入代碼，請重試。");
    });

    // 代碼及課名搜尋共用登記流程，不能直接寫入正式名單。
    router.post("/join", requireRole("student"), async (req, res) => {
        const { courseId, code, roundId } = req.body || {};
        if (typeof roundId !== "string" || !roundId.trim()) return fail(res, 400, "請提供選課梯次。");
        const filter = {};
        if (typeof courseId === "string" && courseId) filter.id = courseId;
        else if (typeof code === "string" && /^[a-z0-9]{6}$/i.test(code.trim())) filter.code = code.trim().toUpperCase();
        else return fail(res, 400, "請選擇課程或輸入 6 碼課程代碼。");

        const result = await duringPeriod(db, "select", async (session, period) => {
            if (roundId !== period.roundId) {
                return { status: 409, message: "選課梯次已變更，請重新整理。" };
            }
            const eligible = await db.collection("users").findOne({
                id: req.user.id, role: "student", disabled: { $ne: true }, reviewStatus: { $ne: "pending" }
            }, { session, projection: { _id: 1 } });
            if (!eligible) return { status: 403, message: "目前沒有選課資格。" };
            const course = await courses.findOne(filter, { session });
            if (!course) return { status: 404, message: "找不到這門課程，請確認課程代碼。" };
            if (course.studentIds.includes(req.user.id) || course.pendingIds?.includes(req.user.id)) {
                return { status: 409, message: "你已修讀或登記這門課程。" };
            }
            if (course.studentIds.length >= capacityOf(course)) return { status: 409, message: "本課程已無剩餘名額。" };
            await courses.updateOne({ _id: course._id }, { $addToSet: { pendingIds: req.user.id } }, { session });
            return { courseId: course.id, name: course.name };
        });
        if (result.message) return fail(res, result.status, result.message);
        res.json({ success: true, status: "pending", ...result });
    });

    // 只能撤回本人的當期登記，與截止分發共用同一把時段鎖。
    router.post("/:id/cancel", requireRole("student"), async (req, res) => {
        const roundId = req.body?.roundId;
        if (typeof roundId !== "string" || !roundId.trim()) return fail(res, 400, "請提供選課梯次。");
        const result = await duringPeriod(db, "select", async (session, period) => {
            if (roundId !== period.roundId) return { status: 409, message: "選課梯次已變更，請重新整理。" };
            const course = await courses.findOneAndUpdate(
                { id: req.params.id, pendingIds: req.user.id },
                { $pull: { pendingIds: req.user.id } },
                { session, projection: { name: 1 } }
            );
            if (!course) return { status: 409, message: "你沒有這門課程的待分發登記。" };
            return { name: course.name };
        });
        if (result.message) return fail(res, result.status, result.message);
        res.json({ success: true, status: "cancelled", ...result });
    });

    router.get("/:id", async (req, res) => {
        const periods = await getPeriods(db);
        const course = await courses.findOne({ id: req.params.id, ...myCourses(req.user) });
        if (!course) return fail(res, 404, notFound);
        const [view] = await views([course], req.user);
        res.json({ success: true, course: view, periods });
    });

    router.patch("/:id", teacherOnly, async (req, res) => {
        const fields = courseFields(req.body, true);
        if (!fields) return fail(res, 400, invalidFields);
        const filter = { id: req.params.id, teacherId: req.user.id };
        const edit = session => courses.findOneAndUpdate(filter, { $set: fields }, { session, returnDocument: "after" });
        let course;
        if (fields.capacity !== undefined) {
            // 開放後若已有人登記，不能臨時更動本輪名額。
            filter["pendingIds.0"] = { $exists: false };
            filter.$expr = { $lte: [{ $size: "$studentIds" }, fields.capacity] };
            course = await duringPeriod(db, "create", edit);
            if (course?.message) return fail(res, course.status, course.message);
            if (!course && await courses.findOne({ id: req.params.id, teacherId: req.user.id })) {
                return fail(res, 409, "已有登記時不可調整名額，且名額不可低於修課人數。");
            }
        } else {
            course = await edit();
        }
        if (!course) return fail(res, 404, notFound);
        res.json({ success: true, course: courseView(course, req.user.name, true) });
    });

    router.delete("/:id", teacherOnly, async (req, res) => {
        const filter = { id: req.params.id, teacherId: req.user.id };
        const result = await courses.deleteOne({
            ...filter, "pendingIds.0": { $exists: false }, "studentIds.0": { $exists: false }
        });
        if (!result.deletedCount && await courses.findOne(filter)) {
            return fail(res, 409, "仍有待分發或修課學生，無法刪除課程。名單異動請聯絡管理員。");
        }
        if (!result.deletedCount) return fail(res, 404, notFound);
        res.json({ success: true });
    });

    router.get("/:id/members", teacherOnly, async (req, res) => {
        await getPeriods(db);
        const course = await courses.findOne({ id: req.params.id, teacherId: req.user.id });
        if (!course) return fail(res, 404, notFound);
        const members = await users.find({ id: { $in: course.studentIds }, role: "student" }, {
            projection: { _id: 0, id: 1, name: 1, email: 1 }
        }).sort({ name: 1, id: 1 }).toArray();
        res.json({ success: true, members });
    });

    return router;
}

module.exports = { createCourseRouter };
