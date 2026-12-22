"use strict";

const express = require("express");
const { randomInt, randomUUID } = require("node:crypto");

const { DEFAULT_CAPACITY, capacityOf, duringPeriod, getPeriods } = require("./periods");

// 用指定狀態碼與訊息回傳統一格式的課程錯誤。
function fail(res, status, message) {
    return res.status(status).json({ success: false, message });
}

// 建立課程權限中介函式，將允許的角色保留供每次請求比對。
function requireRole(role) {
    // 比對登入角色，不符時拒絕請求，符合才交給下一步。
    return (req, res, next) => {
        if (req.user.role !== role) return fail(res, 403, "目前的身分無法執行此操作。");
        next();
    };
}

// 依登入者身分查詢本人授課或修讀的課程，避免由請求指定使用者。
function myCourses(user) {
    return user.role === "teacher" ? { teacherId: user.id } : { studentIds: user.id };
}

// 驗證課名、描述與名額，局部更新時略過未提供的欄位。
function courseFields(body, partial = false) {
    if (!body) return null;
    const fields = {};
    const limits = { name: 100, description: 1000 };
    for (const key of Object.keys(limits)) {
        const limit = limits[key];
        const value = body[key];
        if (partial && value === undefined) continue;
        if (typeof value !== "string" || !value.trim() || value.length > limit) return null;
        fields[key] = value.trim();
    }
    if (!partial || body.capacity !== undefined) {
        let capacity = body.capacity;
        if (capacity === undefined) capacity = DEFAULT_CAPACITY;
        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) return null;
        fields.capacity = capacity;
    }
    return Object.keys(fields).length ? fields : null;
}

// 統計修課與待分發人數，依權限決定是否附上課程代碼。
function courseView(course, teacherName, showCode) {
    const { id, number, name, description, teacherId, studentIds } = course;
    const view = { id, number, name, description, teacherId, teacherName, memberCount: studentIds.length };
    view.capacity = capacityOf(course);
    view.pendingCount = 0;
    if (course.pendingIds && course.pendingIds.length) view.pendingCount = course.pendingIds.length;
    if (showCode) view.code = course.code;
    return view;
}

// 建立課程路由，串接角色檢查、選課時段與課程資料。
function createCourseRouter(db) {
    const router = express.Router();
    const courses = db.collection("courses");
    const users = db.collection("users");
    const teacherOnly = requireRole("teacher");
    const notFound = "找不到這門課程，或你沒有查看權限。";
    const invalidFields = "請填寫課程名稱與描述，名稱最多 100 字，描述最多 1000 字，名額須為 1 至 10000 的整數。";

    // 依角色整理課程清單，學生端一次查齊所有授課教師姓名。
    async function views(rows, user) {
        if (user.role === "teacher") {
            // 用登入教師的姓名建立各課程摘要，並顯示加入代碼。
            return rows.map(row => courseView(row, user.name, true));
        }
        // 收集課程的教師識別碼並去重，供批次查詢使用。
        const teacherIds = new Set();
        for (const row of rows) teacherIds.add(row.teacherId);
        const ids = Array.from(teacherIds);
        const teachers = await users.find({ id: { $in: ids }, role: "teacher" }, {
            projection: { _id: 0, id: 1, name: 1 }
        }).toArray();
        // 以教師識別碼建立姓名對照表，供課程清單查找。
        const names = new Map();
        for (const teacher of teachers) names.set(teacher.id, teacher.name);
        const list = [];
        for (const row of rows) {
            const name = names.get(row.teacherId) || "未知教師";
            list.push(courseView(row, name, false));
        }
        return list;
    }

    // 依角色回傳課程與時段，學生另取得選課目錄、分發結果和異動紀錄。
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
            else catalog.push({ ...all[i], pending: Boolean(row.pendingIds && row.pendingIds.includes(req.user.id)) });
        }
        const results = await db.collection("enrollmentResults").find({ studentId: req.user.id }, {
            projection: { _id: 0, studentId: 0 }
        }).sort({ closedAt: -1, number: 1 }).toArray();
        const changes = await db.collection("enrollmentChanges").find({ studentId: req.user.id }, {
            projection: { _id: 0, courseId: 1, name: 1, number: 1, action: 1, changedAt: 1 }
        }).sort({ changedAt: -1 }).toArray();
        res.json({ success: true, courses: enrolled, periods, catalog, results, changes });
    });

    // 驗證開課資料並產生課號與代碼，在開放時段新增教師的課程。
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
                // 確認開課時段有效後，沿用同一筆交易寫入新課程。
                const result = await duringPeriod(db, "create", session => courses.insertOne(course, { session }));
                if (result.message) return fail(res, result.status, result.message);
                return res.status(201).json({ success: true, course: courseView(course, req.user.name, true) });
            } catch (error) {
                if (error.code !== 11000) throw error;
            }
        }
        fail(res, 503, "無法產生可用的課號或加入代碼，請重試。");
    });

    // 依課程識別碼或加入代碼受理選課，先列入待分發名單。
    router.post("/join", requireRole("student"), async (req, res) => {
        const { courseId, code, roundId } = req.body || {};
        if (typeof roundId !== "string" || !roundId.trim()) return fail(res, 400, "請提供選課梯次。");
        const filter = {};
        if (typeof courseId === "string" && courseId) filter.id = courseId;
        else if (typeof code === "string" && /^[a-z0-9]{6}$/i.test(code.trim())) filter.code = code.trim().toUpperCase();
        else return fail(res, 400, "請選擇課程或輸入 6 碼課程代碼。");

        // 核對梯次、資格、重複登記與剩餘名額後，將學生加入待分發名單。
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
            const enrolled = course.studentIds.includes(req.user.id);
            const pending = course.pendingIds && course.pendingIds.includes(req.user.id);
            if (enrolled || pending) {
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
        // 核對梯次後從待分發名單移除本人，若無登記則回報衝突。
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

    // 依課程識別碼及授課或修課關係查詢，回傳課程詳情與時段。
    router.get("/:id", async (req, res) => {
        const periods = await getPeriods(db);
        const course = await courses.findOne({ id: req.params.id, ...myCourses(req.user) });
        if (!course) return fail(res, 404, notFound);
        const [view] = await views([course], req.user);
        res.json({ success: true, course: view, periods });
    });

    // 驗證教師的課程修改，調整名額時另檢查開課時段與名單。
    router.patch("/:id", teacherOnly, async (req, res) => {
        const fields = courseFields(req.body, true);
        if (!fields) return fail(res, 400, invalidFields);
        const filter = { id: req.params.id, teacherId: req.user.id };
        // 依課程歸屬與名額條件更新指定欄位，取回修改後的課程。
        const edit = session => courses.findOneAndUpdate(filter, { $set: fields }, { session, returnDocument: "after" });
        let course;
        if (fields.capacity !== undefined) {
            // 開放後若已有人登記，不能臨時更動本輪名額。
            filter["pendingIds.0"] = { $exists: false };
            filter.$expr = { $lte: [{ $size: "$studentIds" }, fields.capacity] };
            course = await duringPeriod(db, "create", edit);
            if (course && course.message) return fail(res, course.status, course.message);
            if (!course && await courses.findOne({ id: req.params.id, teacherId: req.user.id })) {
                return fail(res, 409, "已有登記時不可調整名額，且名額不可低於修課人數。");
            }
        } else {
            course = await edit();
        }
        if (!course) return fail(res, 404, notFound);
        res.json({ success: true, course: courseView(course, req.user.name, true) });
    });

    // 僅在修課與待分發名單皆空時，刪除本人開設的課程。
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

    // 確認授課權限後，依正式名單查詢學生並按姓名排序。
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
