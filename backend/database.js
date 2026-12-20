"use strict";

const { MongoClient, ObjectId } = require("mongodb");
const dns = require("node:dns");
const { isIPv4 } = require("node:net");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

// 部分 Windows 環境下 Node 只找到 127.0.0.1，無法解析 Atlas 的 SRV 記錄。
// 僅在本機 DNS 拒絕查詢時，以使用中的網卡 DNS 重試，不改動系統設定。
async function retryWithWindowsDns(error) {
    if (process.platform !== "win32" || error.code !== "ECONNREFUSED" ||
        error.syscall !== "querySrv" || !dns.getServers().every(ip => ip === "127.0.0.1" || ip === "::1")) {
        return false;
    }
    const command = [
        "[System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()",
        "Where-Object { $_.OperationalStatus -eq 'Up' -and $_.GetIPProperties().GatewayAddresses.Count -gt 0 }",
        "ForEach-Object { $_.GetIPProperties().DnsAddresses }",
        "ForEach-Object { $_.IPAddressToString }"
    ].join(" | ");
    try {
        const { stdout } = await promisify(execFile)("powershell.exe", [
            "-NoProfile", "-NonInteractive", "-Command", command
        ], { windowsHide: true, timeout: 5000 });
        const addresses = stdout.trim().split(/\s+/).filter(isIPv4);
        if (!addresses.length) return false;
        dns.setServers([...new Set(addresses)]);
        return true;
    } catch {
        return false;
    }
}

async function connectDatabase() {
    const uri = process.env.MONGODB_URI?.trim();
    if (!uri || /[<>]/.test(uri)) {
        throw new Error("MISSING_URI");
    }
    try {
        return await openDatabase(uri);
    } catch (error) {
        if (!await retryWithWindowsDns(error)) throw error;
        return openDatabase(uri);
    }
}

async function openDatabase(uri) {
    const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
    try {
        await client.connect();
        const db = client.db(process.env.MONGODB_DB?.trim() || "miniclass");
        await db.command({ ping: 1 });
        return { client, db };
    } catch (error) {
        await client.close();
        throw error;
    }
}

async function ensureIndexes(db) {
    await db.collection("users").createIndex({ email: 1 }, { unique: true });
    await db.collection("users").createIndex({ id: 1 }, { unique: true });
    // 舊帳號可能沒有編號。學號、教職員編號分別維持唯一。
    await db.collection("users").createIndex({ studentNumber: 1 }, {
        unique: true, partialFilterExpression: { studentNumber: { $type: "string" } }
    });
    await db.collection("users").createIndex({ staffNumber: 1 }, {
        unique: true, partialFilterExpression: { staffNumber: { $type: "string" } }
    });
    await db.collection("users").createIndex({ reviewExpiresAt: 1 }, {
        expireAfterSeconds: 0, partialFilterExpression: { reviewStatus: "pending" }
    });
    await db.collection("loginFailures").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    await db.collection("sessions").createIndex({ userId: 1 });
    await db.collection("grades").createIndex({ assignmentId: 1, studentId: 1 }, { unique: true });
    await db.collection("accountActions").createIndex({ userId: 1, changedAt: -1 });
    await db.collection("enrollmentChanges").createIndex({ studentId: 1, changedAt: -1 });
    await db.collection("enrollmentResults").createIndexes([
        { key: { roundId: 1, courseId: 1, studentId: 1 }, unique: true },
        { key: { studentId: 1, closedAt: -1 } }
    ]);
    for (const kind of ["create", "select"]) {
        await db.collection("periods").updateOne({ _id: kind }, { $setOnInsert: { roundId: null } }, { upsert: true });
    }
    await db.collection("courses").createIndexes([
        { key: { id: 1 }, unique: true },
        { key: { number: 1 }, unique: true },
        { key: { code: 1 }, unique: true },
        { key: { teacherId: 1 } },
        { key: { studentIds: 1 } }
    ]);
    await db.collection("assignments").createIndex({ id: 1 }, { unique: true });
    await db.collection("assignments").createIndex({ courseId: 1, dueAt: 1 });
    const submissionCollection = db.collection("assignmentSubmissions");
    await submissionCollection.createIndex({ assignmentId: 1, submittedAt: -1 });
    const indexes = await submissionCollection.indexes();
    const legacyUniqueIndex = indexes.find(index =>
        index.unique && index.key.assignmentId === 1 && index.key.studentId === 1 &&
        Object.keys(index.key).length === 2
    );
    if (legacyUniqueIndex) await submissionCollection.dropIndex(legacyUniqueIndex.name);
    const requestIdIndex = indexes.find(index =>
        index.unique && index.key.requestId === 1 && Object.keys(index.key).length === 1
    );
    if (requestIdIndex) await submissionCollection.dropIndex(requestIdIndex.name);
    await submissionCollection.createIndex({ submissionId: 1 }, { unique: true, sparse: true });
    await submissionCollection.createIndex(
        { assignmentId: 1, studentId: 1, requestId: 1 }, { unique: true, sparse: true }
    );
    await db.collection("assignmentDrafts").createIndexes([
        { key: { draftId: 1 }, unique: true },
        {
            key: { assignmentId: 1, studentId: 1 },
            unique: true,
            partialFilterExpression: { status: "draft" }
        }
    ]);
    await db.collection("assignmentPendingSubmissions").createIndex(
        { assignmentId: 1, studentId: 1 }, { unique: true }
    );
    const draftCollection = db.collection("assignmentDrafts");
    const legacyRows = await submissionCollection.find({
        submissionId: { $exists: false }
    }).toArray();
    for (const row of legacyRows) {
        const files = row.files || [];
        const draftFiles = files.filter(file => file.status === "draft");
        const formalFiles = files
            .filter(file => file.status !== "draft")
            .map(file => ({ ...file, status: "submitted" }));
        const hasFormalSubmission = row.status === "submitted" ||
            !!row.submittedAt || !!row.text || formalFiles.length > 0;
        const draftText = row.draftText || (!hasFormalSubmission ? row.text : "") || "";
        const hasDraft = !!draftText || draftFiles.length > 0;
        const draftId = "draft-legacy-" + row._id.toString();

        if (hasDraft) {
            const draft = {
                draftId,
                assignmentId: row.assignmentId,
                courseId: row.courseId,
                studentId: row.studentId,
                studentName: row.studentName,
                status: "draft",
                text: draftText,
                files: draftFiles.map(file => ({ ...file, status: "draft", draftId })),
                createdAt: row.createdAt || row.updatedAt || new Date(),
                updatedAt: row.updatedAt || new Date()
            };
            await draftCollection.updateOne(
                { draftId },
                { $setOnInsert: draft },
                { upsert: true }
            );
        }

        if (!hasFormalSubmission) {
            await submissionCollection.deleteOne({ _id: row._id });
            continue;
        }

        const submissionId = row.id || "submission-legacy-" + row._id.toString();
        await submissionCollection.updateOne(
            { _id: row._id },
            {
                $set: {
                    id: submissionId,
                    submissionId,
                    draftId: null,
                    draftSnapshot: null,
                    files: formalFiles,
                    status: "submitted"
                },
                $unset: { draftText: "" }
            }
        );
        if (draftFiles.length) {
            const draftFileIds = draftFiles.map(file => file.id)
                .filter(ObjectId.isValid).map(id => new ObjectId(id));
            if (draftFileIds.length) {
                await db.collection("submissionFiles.files").updateMany(
                    { _id: { $in: draftFileIds } },
                    { $set: { "metadata.draftId": draftId } }
                );
            }
        }
    }
    await db.collection("assignmentSubmissions").createIndex(
        { assignmentId: 1, status: 1, submittedAt: -1 }
    );
    await db.collection("assignmentSubmissions").createIndex(
        { studentId: 1, assignmentId: 1, updatedAt: -1 }
    );
    await db.collection("assignmentSubmissions").createIndex({ courseId: 1, submittedAt: -1 });
}

// 驅動程式的完整錯誤可能含有連線資訊，終端機只顯示排查提示。
function reportError(error) {
    if (error.message === "MISSING_URI" || error.name === "MongoParseError") {
        console.error("請在根目錄 .env 填入完整的 MONGODB_URI，並替換連線字串中的帳號與密碼。");
    } else if (error.syscall === "querySrv" || error.syscall === "queryTxt") {
        console.error("無法解析 Atlas DNS，請確認網路與主機名稱，或在 Atlas 關閉 SRV Connection String 後改用標準連線字串。");
    } else if ([13, 18, 8000].includes(error.code)) {
        console.error("請確認 Atlas Database User 的帳密和目標資料庫的 readWrite 權限。");
    } else if (error.code === 11000) {
        console.error("資料重複，請檢查帳號的 ID、Email 或課程的 ID、課號與加入代碼。");
    } else if (error.code === "EADDRINUSE") {
        console.error("連接埠已被使用，請修改 .env 的 PORT。");
    } else {
        console.error("連線或操作失敗，請檢查 Atlas 的 IP 存取清單、Cluster 主機名稱、網路及資料庫權限。");
    }
    process.exitCode = 1;
}

module.exports = { connectDatabase, ensureIndexes, reportError };
