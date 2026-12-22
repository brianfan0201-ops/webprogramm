"use strict";

const { connectDatabase, reportError } = require("./database");
const adminCommand = require("./admin-command");

// 試讀一筆使用者資料來確認連線與權限，完成後關閉連線。
async function check() {
    const { client, db } = await connectDatabase();
    try {
        const user = await db.collection("users").findOne({}, { projection: { _id: 1 } });
        console.log("MongoDB 連線成功，已確認可讀取 " + db.databaseName + ".users。");
        if (!user) console.log("目前尚無帳號。如需範例資料，可執行 " + adminCommand("db:seed") + "。");
    } finally {
        await client.close();
    }
}

check().catch(reportError);
