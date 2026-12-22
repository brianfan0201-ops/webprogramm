"use strict";

// 檢查作業回應格式並解析 JSON，依結果處理登入失效與操作錯誤。
async function assignmentResponse(response) {
    const contentType = response.headers.get("content-type") || "未提供 Content-Type";
    if (!contentType.includes("application/json")) {
        throw new Error(
            "作業 API 回傳非 JSON（HTTP " + response.status + "，" + contentType +
            "）。請確認伺服器已重新啟動，且目前開啟的是這個專案的伺服器。"
        );
    }
    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error("作業 API 回傳的 JSON 格式無效（HTTP " + response.status + "）。請檢查伺服器錯誤紀錄。");
    }
    if (response.status === 401 || result.mustChangePassword) {
        if (result.mustChangePassword) endSession("reset_required");
        else endSession(result.reason);
        throw new Error("請重新登入。");
    }
    if (!response.ok || !result.success) {
        throw new Error(result.message || "作業操作失敗。");
    }
    return result;
}

// 組合作業 API 請求，必要時加入 JSON 內容，再交由共用流程解析。
async function assignmentRequest(path, method = "GET", data) {
    const options = { method, cache: "no-store", signal: AbortSignal.timeout(20000) };
    if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    let response;
    try {
        // 將相對路徑接到作業 API，依指定方法送出請求。
        response = await fetch("/api/assignments" + path, options);
    } catch {
        throw new Error("無法連線到作業服務，請確認伺服器已啟動。");
    }
    return assignmentResponse(response);
}

// 將編碼後的檔名放入標頭，上傳檔案並區分逾時與連線錯誤。
async function assignmentFileRequest(path, file) {
    let response;
    try {
        // 用 POST 傳送原始檔案內容，設定一分鐘上傳期限。
        response = await fetch("/api/assignments" + path, {
            method: "POST",
            cache: "no-store",
            signal: AbortSignal.timeout(60000),
            headers: {
                "Content-Type": "application/octet-stream",
                "X-File-Name": encodeURIComponent(file.name)
            },
            body: file
        });
    } catch (error) {
        if (error.name === "AbortError" || error.name === "TimeoutError") {
            throw new Error("檔案上傳逾時，請稍後重試。");
        }
        throw new Error("無法連線到作業服務，請確認伺服器已啟動。");
    }
    return assignmentResponse(response);
}

// 依課程識別碼取得作業清單、修課人數與繳交統計。
async function getCourseAssignments(courseId) {
    return assignmentRequest("/course/" + encodeURIComponent(courseId));
}

// 將作業識別碼編入路徑，從回應取出單份作業詳情。
async function getAssignment(id) {
    const result = await assignmentRequest("/" + encodeURIComponent(id));
    return result.assignment;
}

// 以 POST 送出作業欄位，取回新發布的作業。
async function createAssignment(data) {
    const result = await assignmentRequest("/", "POST", data);
    return result.assignment;
}

// 將教師檔案傳至指定作業的附件路徑，取得附件資訊。
async function uploadAssignmentAttachment(id, file) {
    const result = await assignmentFileRequest("/" + encodeURIComponent(id) + "/attachments", file);
    return result.file;
}

// 向指定作業送出繳交內容，取回正式繳交紀錄。
async function submitAssignment(id, data) {
    const result = await assignmentRequest("/" + encodeURIComponent(id) + "/submissions", "POST", data);
    return result.submission;
}

// 將檔案傳至學生草稿路徑，取回草稿附件資訊。
async function uploadSubmissionFile(id, file) {
    const result = await assignmentFileRequest("/" + encodeURIComponent(id) + "/submissions/drafts/files", file);
    return result.file;
}

// 上傳正式附件並取得待提交檔案資訊，供後續繳交使用。
async function uploadFormalSubmissionFile(id, file) {
    const result = await assignmentFileRequest("/" + encodeURIComponent(id) + "/submissions/formal/files", file);
    return result.file;
}

// 以 PATCH 暫存正式繳交說明，與一般草稿文字分開保存。
async function saveFormalSubmissionDraft(id, text) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/formal/draft", "PATCH", { text });
}

// 用 PATCH 更新草稿文字，取回伺服器儲存的內容。
async function saveSubmissionDraft(id, text) {
    const result = await assignmentRequest("/" + encodeURIComponent(id) + "/submissions/drafts/text", "PATCH", { text });
    return result.draftText;
}

// 依作業與檔案識別碼送出 DELETE，移除指定草稿附件。
async function deleteSubmissionDraftFile(id, fileId) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/drafts/files/" + encodeURIComponent(fileId), "DELETE");
}

// 依作業與檔案識別碼刪除尚未提交的正式附件。
async function deletePendingSubmissionFile(id, fileId) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/formal/files/" + encodeURIComponent(fileId), "DELETE");
}

// 透過提交路徑送出內容，取回包含現有草稿快照的繳交紀錄。
async function submitAssignmentDrafts(id, data = {}) {
    const result = await assignmentRequest("/" + encodeURIComponent(id) + "/submissions/submit", "POST", data);
    return result.submission;
}

// 指定作業與繳交識別碼，刪除本人的單次繳交紀錄。
async function deleteOwnSubmission(id, submissionId) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/" + encodeURIComponent(submissionId), "DELETE");
}

// 查詢指定作業的繳交路徑，取得目前角色可見的紀錄。
async function getAssignmentSubmissions(id) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions");
}

// 將作業與學生識別碼編入路徑，供教師查詢該生歷次繳交。
async function getTeacherStudentSubmissions(assignmentId, studentId) {
    return assignmentRequest(
        "/" + encodeURIComponent(assignmentId) + "/submissions/students/" + encodeURIComponent(studentId)
    );
}

// 將檔案識別碼編碼後接到下載路徑，產生附件網址。
function assignmentFileUrl(file) {
    return "/api/assignments/files/" + encodeURIComponent(file.id);
}

// 檢查檔案類型，只為圖片和 PDF 的下載網址加入預覽參數。
function assignmentFilePreviewUrl(file) {
    const type = file.contentType || "";
    const canPreview = type === "application/pdf" || type.startsWith("image/");
    const url = assignmentFileUrl(file);
    if (canPreview) return url + "?preview=1";
    return url;
}
