"use strict";

const { randomInt, randomUUID } = require("node:crypto");

const DAY = 86400000;
const DEFAULT_CAPACITY = 30;

// 讀取名額，未設定時取預設值與目前修課人數中的較大值。
function capacityOf(course) {
    if (course.capacity !== null && course.capacity !== undefined) return course.capacity;
    return Math.max(DEFAULT_CAPACITY, course.studentIds.length);
}

// 以臺北時間解析日期，再比對原字串排除格式錯誤或不存在的日期。
function parseTime(value) {
    if (value === null || value === undefined) return null;
    const local = value.replace(" ", "T");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
    const date = new Date(local + ":00+08:00");
    if (Number.isNaN(date.getTime())) return null;
    // 拒絕 2 月 30 日等會被 Date 自動進位的日期。
    return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 16) === local ? date : null;
}

// 檢查起訖順序、截止時間及重複間隔，建立不重疊的排程。
function schedule(start, end, repeat = "0", now = new Date()) {
    const startAt = parseTime(start);
    const endAt = parseTime(end);
    const repeatDays = Number(repeat);
    if (!startAt || !endAt || startAt >= endAt || endAt <= now) {
        throw new RangeError("請指定有效的起訖時間，結束必須晚於開始及現在。格式為 YYYY-MM-DD HH:mm（GMT+8）。");
    }
    if (!/^\d+$/.test(repeat) || repeatDays > 3650 ||
        (repeatDays && endAt - startAt >= repeatDays * DAY)) {
        throw new RangeError("重複間隔須為 1 至 3650 天且長於單次時段，0 表示不重複。");
    }
    return { startAt, endAt, repeatDays };
}

// 比對目前時間與起訖範圍，回傳開放狀態及梯次資訊。
function statusOf(period, now = new Date()) {
    if (!period) return { open: false, startAt: null, endAt: null, repeatDays: 0, roundId: null };
    const { startAt = null, endAt = null, repeatDays = 0, roundId = null } = period;
    const open = Boolean(startAt) && startAt <= now && (!endAt || now < endAt);
    return { open, startAt, endAt, repeatDays, roundId };
}

// 未超額時直接錄取。超額時以 Fisher-Yates 抽出不重複的名額。
function draw(applicants, seats) {
    const pool = applicants.slice();
    if (pool.length <= seats) return pool;
    for (let i = 0; i < seats; i++) {
        const j = randomInt(i, pool.length);
        const temp = pool[i];
        pool[i] = pool[j];
        pool[j] = temp;
    }
    return pool.slice(0, seats);
}

// 依剩餘名額分發合格學生，寫入結果與正式名單後清空登記。
async function settle(db, session, period, closedAt) {
    const courses = db.collection("courses");
    const rows = await courses.find({ "pendingIds.0": { $exists: true } }, { session }).toArray();
    if (!rows.length) return;
    // 合併各課程的待分發名單並去重，供批次核對選課資格。
    const pendingIds = new Set();
    for (const course of rows) {
        for (const id of course.pendingIds) pendingIds.add(id);
    }
    const ids = Array.from(pendingIds);
    const eligible = new Set(await db.collection("users").distinct("id", {
        id: { $in: ids }, role: "student", disabled: { $ne: true }, reviewStatus: { $ne: "pending" }
    }, { session }));
    for (const course of rows) {
        const seats = Math.max(0, capacityOf(course) - course.studentIds.length);
        // 比對合格帳號集合，排除已失去選課資格的登記者。
        const applicants = course.pendingIds.filter(id => eligible.has(id));
        const winners = new Set(draw(applicants, seats));
        // 逐人記錄梯次、課程、是否抽籤與錄取結果。
        const results = [];
        for (const studentId of applicants) {
            results.push({
                studentId, roundId: period.roundId, courseId: course.id, name: course.name, number: course.number,
                closedAt, lottery: applicants.length > seats, won: winners.has(studentId)
            });
        }
        if (results.length) await db.collection("enrollmentResults").insertMany(results, { session });
        await courses.updateOne({ _id: course._id }, {
            $addToSet: { studentIds: { $each: Array.from(winners) } },
            $set: { pendingIds: [] }
        }, { session });
    }
}

// 依指令與目前時間調整開課或選課時段，必要時結算上一梯次。
async function changePeriod(db, kind, action, range, clock = () => new Date()) {
    if (!["create", "select"].includes(kind) || !["open", "close", "schedule", "advance"].includes(action)) {
        throw new RangeError("無效的時段或操作。");
    }
    const periods = db.collection("periods");
    // 在同一筆交易更新時段與分發結果，避免多台伺服器重複結算。
    return db.client.withSession(session => session.withTransaction(async () => {
        const previous = await periods.findOne({ _id: kind }, { session });
        const now = clock();
        const due = previous && previous.endAt && previous.endAt <= now;
        if (action === "advance" && !due) return statusOf(previous, now);
        const active = statusOf(previous, now).open;
        if (action === "schedule" && (!range || range.endAt <= now || (active && range.startAt > now))) {
            throw new RangeError("請先關閉進行中的時段，再設定未來時段。結束時間必須晚於現在。");
        }
        let next = {};
        if (action === "open") next = { startAt: now };
        if (action === "schedule") next = range;
        if (action === "advance" && previous.repeatDays) {
            const step = previous.repeatDays * DAY;
            const offset = (Math.floor((now - previous.endAt) / step) + 1) * step;
            next = {
                startAt: new Date(previous.startAt.getTime() + offset),
                endAt: new Date(previous.endAt.getTime() + offset),
                repeatDays: previous.repeatDays
            };
        }
        let roundId = null;
        if (next.startAt) roundId = active ? previous.roundId : randomUUID();
        const record = { _id: kind, ...next, roundId };
        await periods.replaceOne({ _id: kind }, record, { session, upsert: true });
        if (kind === "select" && (due || (active && action === "close"))) {
            await settle(db, session, previous, due ? previous.endAt : now);
        }
        return statusOf(record, now);
    }));
}

// 讀取開課與選課時段，依目前時間推進已截止的梯次。
async function getPeriods(db, clock = () => new Date()) {
    const rows = await db.collection("periods").find({ _id: { $in: ["create", "select"] } }).toArray();
    const now = clock();
    const state = {};
    for (const kind of ["create", "select"]) {
        // 依時段類型找出對應紀錄，供檢查截止時間。
        const row = rows.find(p => p._id === kind);
        if (row && row.endAt && row.endAt <= now) {
            state[kind] = await changePeriod(db, kind, "advance", null, clock);
        } else {
            state[kind] = statusOf(row, now);
        }
    }
    return state;
}

// 先補處理逾期時段，再透過同一份時段文件協調開放期間的操作與關閉順序。
async function duringPeriod(db, kind, operation) {
    await getPeriods(db);
    // 在交易中更新開放時段的版本號，成功後才執行指定操作。
    return db.client.withSession(session => session.withTransaction(async () => {
        const now = new Date();
        const period = await db.collection("periods").findOneAndUpdate({
            _id: kind, startAt: { $lte: now }, $or: [{ endAt: null }, { endAt: { $gt: now } }]
        }, { $inc: { revision: 1 } }, { session });
        if (!period) return { status: 403, message: kind === "select" ? "目前不在選課時段內。" : "目前不在開課時段內。" };
        return operation(session, period);
    }));
}

module.exports = { capacityOf, DEFAULT_CAPACITY, schedule, draw, getPeriods, changePeriod, duringPeriod };
