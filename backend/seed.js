"use strict";

const { randomBytes } = require("node:crypto");
const { connectDatabase, ensureIndexes, reportError } = require("./database");
const { hashPassword } = require("./password");
const accounts = require("./data/users.json");

async function seedUsers(db, onCreated) {
    await ensureIndexes(db);
    for (const account of accounts) {
        const password = randomBytes(12).toString("base64url");
        const passwordHash = await hashPassword(password);
        const result = await db.collection("users").updateOne(
            { id: account.id, email: account.email },
            { $setOnInsert: { ...account, passwordHash } },
            { upsert: true }
        );
        if (result.upsertedCount) onCreated(account.email, password);
    }
}

async function main() {
    const { client, db } = await connectDatabase();
    try {
        console.log("新帳號的隨機密碼只顯示一次，請妥善保存。");
        await seedUsers(db, (email, password) => console.log(email, password));
        console.log("測試帳號已準備好，既有帳號與密碼均保持不變。");
    } finally {
        await client.close();
    }
}

if (require.main === module) main().catch(reportError);
module.exports = { seedUsers };
