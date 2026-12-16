"use strict";

const { randomBytes } = require("node:crypto");
const { userInfo } = require("node:os");
const { connectDatabase, reportError } = require("./database");
const { hashPassword } = require("./password");

const usage = [
    "npm.cmd run user -- list",
    "npm.cmd run user -- pending",
    "npm.cmd run user -- <approve|reject> <使用者ID> [--confirm]",
    "npm.cmd run user -- search <學號、姓名、Email 或 ID 關鍵字>",
    "npm.cmd run user -- history <使用者ID>",
    "npm.cmd run user -- <disable|enable|logout|reset-password> <使用者ID> [--confirm]"
].join("\n");
const labels = {
    approve: "核准學生申請", reject: "退回學生申請", disable: "停用帳號",
    enable: "恢復帳號", logout: "強制登出", "reset-password": "重設密碼"
};
const projection = {
    _id: 0, id: 1, name: 1, email: 1, role: 1, disabled: 1, temporaryUntil: 1, studentNumber: 1, reviewStatus: 1
};

function status(user) {
    if (user.reviewStatus === "pending") return "待審核";
    if (user.disabled) return "已停用";
    if (user.temporaryUntil) return user.temporaryUntil > new Date() ? "待改密碼" : "臨時密碼已過期";
    return "正常";
}

function displayRow(user) {
    return {
        id: user.id, 學號: user.studentNumber || "—", name: user.name,
        email: user.email, role: user.role, status: status(user)
    };
}

function checkReview(user, action) {
    const pending = user.role === "student" && user.reviewStatus === "pending";
    if (action === "approve" || action === "reject") {
        if (!pending) throw new RangeError("只能審核待審中的學生申請。");
    } else if (pending) {
        throw new RangeError("此申請尚待審核，請使用 approve 或 reject。");
    }
}

async function review(db, user, action) {
    const operator = userInfo().username;
    await db.client.withSession(session => session.withTransaction(async () => {
        // 綁定該次申請的 ID，避免舊指令誤審同學號的下一次申請。
        const filter = {
            id: user.id, role: "student", reviewStatus: "pending",
            studentNumber: user.studentNumber, email: user.email, name: user.name
        };
        const now = new Date();
        const users = db.collection("users");
        if (action === "approve") {
            const result = await users.updateOne(filter, {
                $set: { reviewStatus: "approved", disabled: false, approvedAt: now }
            }, { session });
            if (!result.matchedCount) throw new RangeError("申請已變更，請重新查詢。");
        } else {
            // 退回只移除尚未核准的申請，讓本人可以更正學號或 Email 後重送。
            const result = await users.deleteOne(filter, { session });
            if (!result.deletedCount) throw new RangeError("申請已變更，請重新查詢。");
        }
        await db.collection("accountActions").insertOne({
            userId: user.id, action, operator, changedAt: now
        }, { session });
    }));
    console.log(action === "approve" ? "已核准，學生可登入。" : "已退回，學生可重新申請。");
}

async function execute(db, target, action) {
    const temporary = action === "reset-password" ? randomBytes(18).toString("base64url") : null;
    const passwordHash = temporary && await hashPassword(temporary);
    const operator = userInfo().username;
    const until = await db.client.withSession(session => session.withTransaction(async () => {
        const users = db.collection("users");
        const user = await users.findOne({ id: target.id }, { session, projection });
        if (!user || user.email !== target.email) throw new RangeError("帳號資料已變更，請重新查詢。");
        checkReview(user, action);
        if (action === "enable" && !user.disabled) throw new RangeError("帳號目前已啟用。");
        if (action !== "enable" && user.disabled) throw new RangeError("帳號已停用，請先恢復帳號。");
        const now = new Date();
        const update = { $set: {} };
        if (action === "disable" || action === "enable") update.$set.disabled = action === "disable";
        if (temporary) {
            update.$set.passwordHash = passwordHash;
            update.$set.temporaryUntil = new Date(now.getTime() + 30 * 60000);
            update.$unset = { temporaryUsedAt: "" };
        }
        if (action !== "enable") {
            const reason = { disable: "disabled", logout: "admin_logout", "reset-password": "password_reset" }[action];
            update.$inc = { passwordVersion: 1 };
            update.$set.sessionReason = reason;
            await db.collection("sessions").updateMany({
                userId: user.id, revokedReason: { $exists: false }
            }, { $set: { revokedReason: reason } }, { session });
        }
        await users.updateOne({ id: user.id }, update, { session });
        await db.collection("accountActions").insertOne({
            userId: user.id, action, operator, changedAt: now
        }, { session });
        return update.$set.temporaryUntil;
    }));
    console.log("已完成" + labels[action] + "。");
    if (temporary) {
        console.log("臨時密碼（僅顯示一次）", temporary);
        console.log("請私下交付本人，有效至", until.toLocaleString("zh-TW", { timeZone: "Asia/Taipei" }), "GMT+8。");
    }
}

async function main() {
    const args = process.argv.slice(2);
    const [action, input, flag] = args;
    if (!action || action === "help") return console.log(usage);
    const key = input?.trim();
    const read = ["list", "pending"].includes(action) && args.length === 1 ||
        ["search", "history"].includes(action) && key && args.length === 2;
    const change = Object.hasOwn(labels, action) && key &&
        (args.length === 2 || args.length === 3 && flag === "--confirm");
    if (!read && !change) throw new RangeError(usage);
    const { client, db } = await connectDatabase();
    try {
        const users = db.collection("users");
        if (["list", "search", "pending"].includes(action)) {
            const filter = action === "pending" ? { role: "student", reviewStatus: "pending" } : {};
            const sort = action === "pending" ? { createdAt: 1, id: 1 } : { name: 1, id: 1 };
            const rows = await users.find(filter, { projection }).sort(sort).toArray();
            const matches = rows.filter(row => !key || [row.id, row.email, row.name, row.studentNumber || ""].some(
                field => field.toLowerCase().includes(key.toLowerCase())
            ));
            if (action === "pending" && !matches.length) return console.log("目前沒有待審核的學生申請。");
            console.table(matches.map(displayRow));
            return;
        }
        const user = await users.findOne({ id: key }, { projection });
        if (user) console.table([displayRow(user)]);
        if (action === "history") {
            const rows = await db.collection("accountActions").find({ userId: key }).sort({ changedAt: -1 }).toArray();
            if (!user && !rows.length) throw new RangeError("找不到帳號或審核紀錄。");
            console.table(rows.map(row => ({
                時間: row.changedAt.toLocaleString("zh-TW", { timeZone: "Asia/Taipei" }),
                操作: labels[row.action], 主控使用者: row.operator
            })));
            return;
        }
        if (!user) throw new RangeError("找不到帳號，請用 search 查詢使用者 ID。");
        checkReview(user, action);
        const reviewing = action === "approve" || action === "reject";
        if (!flag) {
            console.log("預覽", labels[action], "。未變更資料，核對後在指令末尾加上 --confirm 執行。");
            if (action === "approve") console.log("請先向本人核對姓名、學號和 Email，確認這是本人送出的申請。");
            if (action === "reject") console.log("會移除這筆待審申請並釋出學號與 Email，保留審核紀錄。");
            if (!reviewing && action !== "enable") console.log("此操作會撤銷該帳號的全部登入憑證。");
            if (action === "reset-password") console.log("請先核實本人身分。原密碼會失效，臨時密碼限 30 分鐘內使用一次。");
            return;
        }
        if (reviewing) await review(db, user, action);
        else await execute(db, user, action);
    } finally {
        await client.close();
    }
}

main().catch(error => {
    if (!(error instanceof RangeError)) return reportError(error);
    console.error(error.message);
    process.exitCode = 1;
});
