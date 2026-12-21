"use strict";

const { randomBytes } = require("node:crypto");
const { connectDatabase, ensureIndexes, reportError } = require("./database");
const { hashPassword } = require("./password");
const accounts = require("./data/users.json");
const sampleCourses = require("./data/courses.json");
const { DEFAULT_CAPACITY } = require("./periods");
const adminCommand = require("./admin-command");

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

async function seedCourses(db) {
    for (const { id, email, role } of accounts) {
        const account = await db.collection("users").findOne({ id, email, role }, { projection: { _id: 1 } });
        if (!account) throw new Error("MISSING_DEMO_USERS");
    }
    const result = await db.collection("courses").bulkWrite(sampleCourses.map(course => ({
        updateOne: {
            filter: { id: course.id, teacherId: course.teacherId },
            update: { $setOnInsert: { ...course, capacity: DEFAULT_CAPACITY, pendingIds: [] } },
            upsert: true
        }
    })));
    return result.upsertedCount;
}

async function main() {
    const { client, db } = await connectDatabase();
    try {
        if (process.argv.includes("--courses-only")) {
            await ensureIndexes(db);
        } else {
            console.log("新帳號的隨機密碼只顯示一次，請妥善保存。");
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
