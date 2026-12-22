"use strict";

const { isIP } = require("node:net");
const { connectDatabase, ensureIndexes, reportError } = require("./database");
const { createApp } = require("./app");
const { getPeriods } = require("./periods");

// 沒有設定或只填空白時，使用預設值。
function readSetting(value, defaultValue) {
    if (value === undefined || value === null) return defaultValue;
    const text = value.trim();
    if (text === "") return defaultValue;
    return text;
}

// 驗證主機、連接埠和代理設定，依環境決定是否強制 HTTPS。
function serverOptions(env) {
    const host = readSetting(env.HOST, "127.0.0.1");
    const port = readSetting(env.PORT, "3000");
    const proxy = readSetting(env.TRUST_PROXY, "0");
    if (!isIP(host) && host !== "localhost") throw new RangeError("HOST 請填入 IP 位址或 localhost。");
    if (!/^\d+$/.test(port) || Number(port) > 65535) throw new RangeError("PORT 請填入 0 至 65535 的整數。");
    if (proxy !== "0" && proxy !== "1") throw new RangeError("TRUST_PROXY 只接受 0 或 1。");
    const local = ["127.0.0.1", "::1", "localhost"].includes(host);
    return {
        host, port: Number(port), trustProxy: proxy === "1",
        requireHttps: !local || env.NODE_ENV === "production" || proxy === "1"
    };
}

// 連上資料庫並初始化索引與時段，再啟動伺服器和定期檢查。
async function start({ host, port, ...options }) {
    const { client, db } = await connectDatabase();
    try {
        await ensureIndexes(db);
        await getPeriods(db);
        // 監聽失敗就關閉資料庫，成功則啟動排程並顯示服務位址。
        const server = createApp(db, options).listen(port, host, async error => {
            if (error) {
                await client.close();
                return reportError(error);
            }
            let busy = false;
            // 每十秒檢查一次時段，前次尚未完成就跳過本次。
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
            // 伺服器關閉時清除計時器，停止檢查時段。
            server.once("close", () => clearInterval(timer));
            const address = (isIP(host) === 6 ? "[" + host + "]" : host) + ":" + server.address().port;
            if (options.requireHttps) {
                console.log("MiniClass 已連上 MongoDB，監聽 " + address + "，API 需要 HTTPS。");
            } else {
                console.log("MiniClass 已連上 MongoDB，請開啟 http://" + address + "/login.html");
            }
        });
        // 收到終止訊號後停止接收新請求，等待現有連線結束。
        function stop() {
            // 伺服器關閉後再中斷 MongoDB 連線，讓處理中的請求能完成。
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
