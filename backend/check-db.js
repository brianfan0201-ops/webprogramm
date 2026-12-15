"use strict";

const { connectDatabase, reportError } = require("./database");

async function check() {
    const { client, db } = await connectDatabase();
    try {
        const user = await db.collection("users").findOne({}, { projection: { _id: 1 } });
        console.log("MongoDB 連線成功，已確認可讀取 " + db.databaseName + ".users。");
        if (!user) console.log("目前尚無帳號，請執行 " + (process.platform === "win32" ? "npm.cmd" : "npm") + " run db:seed。");
    } finally {
        await client.close();
    }
}

check().catch(reportError);
