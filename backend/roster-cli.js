"use strict";

const { connectDatabase, reportError } = require("./database");
const { getPeriods } = require("./periods");

const adminCommand = require("./admin-command");
// 將各組名單參數接到目前環境的管理指令，逐行列出用法。
const usage = [
    "courses",
    "list <課號>",
    "withdraw <課號> <學生ID> [--confirm]",
    "remove <課號> <學生ID> [--confirm]"
].map(args => adminCommand("roster") + " -- " + args).join("\n");

// 先結算逾期梯次，再將指定學生移出修課名單並記錄原因。
async function changeRoster(db, course, studentId, action) {
    // 先補結算已截止的梯次，避免事後釋出的名額改變該輪結果。
    await getPeriods(db);
    // 在同一筆交易核對並移除修課學生，同步寫入名單異動紀錄。
    return db.client.withSession(session => session.withTransaction(async () => {
        const row = await db.collection("courses").findOneAndUpdate(
            { _id: course._id, studentIds: studentId },
            { $pull: { studentIds: studentId } },
            { session }
        );
        if (!row) throw new RangeError("課程或修課名單已變更，請重新查詢。");
        await db.collection("enrollmentChanges").insertOne({
            courseId: row.id, number: row.number, name: row.name, studentId, action, changedAt: new Date()
        }, { session });
    }));
}

// 解析指令查詢課程與名單，退選或移除須帶確認參數才寫入。
async function main() {
    const args = process.argv.slice(2);
    const [action, input, studentId, flag] = args;
    if (!action || action === "help") return console.log(usage);
    const change = ["withdraw", "remove"].includes(action);
    let valid = false;
    if (action === "courses") valid = args.length === 1;
    else if (action === "list") valid = args.length === 2;
    else if (change && studentId) {
        valid = args.length === 3 || (args.length === 4 && flag === "--confirm");
    }
    if (!valid) {
        throw new RangeError(usage);
    }

    const { client, db } = await connectDatabase();
    try {
        const courses = db.collection("courses");
        if (action === "courses") {
            const rows = await courses.find({}, { projection: { number: 1, name: 1, studentIds: 1 } })
                .sort({ number: 1 }).toArray();
            // 從各課程取出課號與課名，按修課名單長度列出人數。
            const list = [];
            for (const row of rows) {
                list.push({ 課號: row.number, 課名: row.name, 修課人數: row.studentIds.length });
            }
            console.table(list);
            return;
        }
        const course = await courses.findOne({ number: input.trim().toUpperCase() });
        if (!course) throw new RangeError("找不到課號，請用 courses 查詢。");
        console.log(course.number, course.name, "修課人數", course.studentIds.length);
        const users = db.collection("users");
        const projection = { _id: 0, id: 1, name: 1, email: 1 };
        if (action === "list") {
            const members = await users.find({ id: { $in: course.studentIds }, role: "student" }, { projection })
                .sort({ name: 1, id: 1 }).toArray();
            console.table(members);
            return;
        }

        if (!course.studentIds.includes(studentId)) throw new RangeError("這位學生不在正式修課名單內。");
        const student = await users.findOne({ id: studentId, role: "student" }, { projection });
        if (!student) throw new RangeError("找不到學生帳號。");
        const label = action === "withdraw" ? "代辦退選" : "管理移除";
        console.log(label, student.id, student.name, student.email);
        if (!flag) {
            console.log("僅預覽，尚未變更名單。核對後在原指令末尾加上 --confirm 即可執行。");
            return;
        }
        await changeRoster(db, course, studentId, action);
        console.log("已完成" + label + "，並保留原分發紀錄。");
    } finally {
        await client.close();
    }
}

// 顯示名單操作錯誤並設定失敗代碼，其他例外由共用流程處理。
main().catch(error => {
    if (!(error instanceof RangeError)) return reportError(error);
    console.error(error.message);
    process.exitCode = 1;
});
