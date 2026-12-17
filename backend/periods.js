"use strict";

const { randomInt, randomUUID } = require("node:crypto");

const DAY = 86400000;
const DEFAULT_CAPACITY = 30;

function capacityOf(course) {
    return course.capacity ?? Math.max(DEFAULT_CAPACITY, course.studentIds.length);
}

function parseTime(value) {
    const local = value?.replace(" ", "T");
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
    const date = new Date(local + ":00+08:00");
    if (Number.isNaN(date.getTime())) return null;
    // 拒絕 2 月 30 日等會被 Date 自動進位的日期。
    return new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 16) === local ? date : null;
}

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

function statusOf(period, now = new Date()) {
    const { startAt = null, endAt = null, repeatDays = 0 } = period || {};
    const open = !!startAt && startAt <= now && (!endAt || now < endAt);
    return { open, startAt, endAt, repeatDays, roundId: period?.roundId ?? null };
}

// 未超額時直接錄取。超額時以 Fisher-Yates 抽出不重複的名額。
function draw(applicants, seats) {
    if (applicants.length <= seats) return [...applicants];
    const pool = [...applicants];
    for (let i = 0; i < seats; i++) {
        const j = randomInt(i, pool.length);
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, seats);
}

async function settle(db, session, period, closedAt) {
    const courses = db.collection("courses");
    const rows = await courses.find({ "pendingIds.0": { $exists: true } }, { session }).toArray();
    if (!rows.length) return;
    const ids = [...new Set(rows.flatMap(course => course.pendingIds))];
    const eligible = new Set(await db.collection("users").distinct("id", {
        id: { $in: ids }, role: "student", disabled: { $ne: true }, reviewStatus: { $ne: "pending" }
    }, { session }));
    for (const course of rows) {
        const seats = Math.max(0, capacityOf(course) - course.studentIds.length);
        const applicants = course.pendingIds.filter(id => eligible.has(id));
        const winners = new Set(draw(applicants, seats));
        const results = applicants.map(studentId => ({
            studentId, roundId: period.roundId, courseId: course.id, name: course.name, number: course.number,
            closedAt, lottery: applicants.length > seats, won: winners.has(studentId)
        }));
        if (results.length) await db.collection("enrollmentResults").insertMany(results, { session });
        await courses.updateOne({ _id: course._id }, {
            $addToSet: { studentIds: { $each: [...winners] } },
            $set: { pendingIds: [] }
        }, { session });
    }
}

// 關閉、抽籤、寫入名單及公布結果同時提交。同一輪即使多台後端都排程，也只結算一次。
async function changePeriod(db, kind, action, range, clock = () => new Date()) {
    if (!["create", "select"].includes(kind) || !["open", "close", "schedule", "advance"].includes(action)) {
        throw new RangeError("無效的時段或操作。");
    }
    const periods = db.collection("periods");
    return db.client.withSession(session => session.withTransaction(async () => {
        const previous = await periods.findOne({ _id: kind }, { session });
        const now = clock();
        const due = previous?.endAt && previous.endAt <= now;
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
        const roundId = next.startAt ? (active ? previous.roundId : randomUUID()) : null;
        const record = { _id: kind, ...next, roundId };
        await periods.replaceOne({ _id: kind }, record, { session, upsert: true });
        if (kind === "select" && (due || (active && action === "close"))) {
            await settle(db, session, previous, due ? previous.endAt : now);
        }
        return statusOf(record, now);
    }));
}

// 排程器、伺服器啟動及讀取頁面時都可補跑逾期的時段。
async function getPeriods(db, clock = () => new Date()) {
    const rows = await db.collection("periods").find({ _id: { $in: ["create", "select"] } }).toArray();
    const now = clock();
    const state = {};
    for (const kind of ["create", "select"]) {
        const row = rows.find(p => p._id === kind);
        state[kind] = row?.endAt && row.endAt <= now
            ? await changePeriod(db, kind, "advance", null, clock)
            : statusOf(row, now);
    }
    return state;
}

// 登記和關閉都寫入同一份時段文件，讓截止前後的並行操作依序完成。
async function duringPeriod(db, kind, operation) {
    await getPeriods(db);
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
