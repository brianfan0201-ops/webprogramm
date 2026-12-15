"use strict";

const { connectDatabase, ensureIndexes, reportError } = require("./database");
const { createApp } = require("./app");

async function start() {
    const { client, db } = await connectDatabase();
    try {
        await ensureIndexes(db);
        const port = Number(process.env.PORT || 3000);
        const server = createApp(db).listen(port, "127.0.0.1", async error => {
            if (error) {
                await client.close();
                return reportError(error);
            }
            console.log("MiniClass 已連上 MongoDB，請開啟 http://127.0.0.1:" + server.address().port + "/login.html");
        });
        function stop() {
            server.close(() => client.close());
        }
        process.once("SIGINT", stop);
        process.once("SIGTERM", stop);
    } catch (error) {
        await client.close();
        throw error;
    }
}

start().catch(reportError);
