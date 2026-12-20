"use strict";

const { isIP } = require("node:net");
const { connectDatabase, ensureIndexes, reportError } = require("./database");
const { createApp } = require("./app");
const { getPeriods } = require("./periods");

function serverOptions(env) {
    const host = env.HOST?.trim() || "127.0.0.1";
    const port = env.PORT?.trim() || "3000";
    const proxy = env.TRUST_PROXY?.trim() || "0";
    if (!isIP(host) && host !== "localhost") throw new RangeError("HOST 請填入 IP 位址或 localhost。");
    if (!/^\d+$/.test(port) || Number(port) > 65535) throw new RangeError("PORT 請填入 0 至 65535 的整數。");
    if (proxy !== "0" && proxy !== "1") throw new RangeError("TRUST_PROXY 只接受 0 或 1。");
    const local = ["127.0.0.1", "::1", "localhost"].includes(host);
    return {
        host, port: Number(port), trustProxy: proxy === "1",
        requireHttps: !local || env.NODE_ENV === "production" || proxy === "1"
    };
}

async function start({ host, port, ...options }) {
    const { client, db } = await connectDatabase();
    try {
        await ensureIndexes(db);
        await getPeriods(db);
        const server = createApp(db, options).listen(port, host, async error => {
            if (error) {
                await client.close();
                return reportError(error);
            }
            let busy = false;
            const timer = setInterval(async () => {
                if (busy) return;
                busy = true;
                try {
                    await getPeriods(db);
                } catch {
                    console.error("時段檢查失敗，將自動重試。");
                } finally {
                    busy = false;
                }
            }, 10000);
            server.once("close", () => clearInterval(timer));
            const address = (isIP(host) === 6 ? "[" + host + "]" : host) + ":" + server.address().port;
            if (options.requireHttps) {
                console.log("MiniClass 已連上 MongoDB，監聽 " + address + "，API 需要 HTTPS。");
            } else {
                console.log("MiniClass 已連上 MongoDB，請開啟 http://" + address + "/login.html");
            }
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

if (require.main === module) {
    try {
        start(serverOptions(process.env)).catch(reportError);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}

module.exports = { serverOptions };
