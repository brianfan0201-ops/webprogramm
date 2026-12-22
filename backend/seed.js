"use strict";

const { randomBytes } = require("node:crypto");
const { connectDatabase, ensureIndexes, reportError } = require("./database");
const { hashPassword } = require("./password");
const accounts = require("./data/users.json");
const sampleCourses = require("./data/courses.json");
const { DEFAULT_CAPACITY } = require("./periods");
const adminCommand = require("./admin-command");

// 以隨機密碼建立缺少的範例帳號，成功新增才通知呼叫端。
async function seedUsers(db, onCreated) {
    await ensureIndexes(db);
    for (const account of accounts) {
        const password = randomBytes(12).toString("base64url");
        const passwordHash = await hashPassword(password);
        const result = await db.collection("users").updateOne(
            { id: account.id, email: account.email },
            { $setOnInsert: { ...account, passwordHash, createdAt: new Date() } },
            { upsert: true }
        );
        if (result.upsertedCount) onCreated(account.email, password);
    }
}

// 確認範例師生帳號齊全，再批次補建課程並回傳新增數量。
async function seedCourses(db) {
    for (const { id, email, role } of accounts) {
        const account = await db.collection("users").findOne({ id, email, role }, { projection: { _id: 1 } });
        if (!account) throw new Error("MISSING_DEMO_USERS");
    }
    // 將各課程轉為批次寫入指令，只在新增時設定名額與待分發名單。
    const operations = [];
    for (const course of sampleCourses) {
        const newCourse = { ...course, capacity: DEFAULT_CAPACITY, pendingIds: [] };
        operations.push({
            updateOne: {
                filter: { id: course.id, teacherId: course.teacherId },
                update: { $setOnInsert: newCourse },
                upsert: true
            }
        });
    }
    const result = await db.collection("courses").bulkWrite(operations);
    return result.upsertedCount;
}

// 依參數選擇是否建立帳號，再匯入範例課程並關閉連線。
async function main() {
    const { client, db } = await connectDatabase();
    try {
        if (process.argv.includes("--courses-only")) {
            await ensureIndexes(db);
        } else {
            console.log("新帳號的隨機密碼只顯示一次，請妥善保存。");
            // 僅在新增帳號時輸出信箱與隨機密碼，供首次登入使用。
            await seedUsers(db, (email, password) => console.log(email, password));
            console.log("測試帳號已準備好，既有帳號與密碼均保持不變。");
        }
        const added = await seedCourses(db);
        console.log("已新增 " + added + " 門範例課程，既有課程與修課名單保持不變。");
    } catch (error) {
        if (error.message !== "MISSING_DEMO_USERS") throw error;
        console.error("缺少範例師生帳號，請先執行 " + adminCommand("db:seed") + "。");
        process.exitCode = 1;
    } finally {
        await client.close();
    }
}

if (require.main === module) main().catch(reportError);
module.exports = { seedUsers, seedCourses };
