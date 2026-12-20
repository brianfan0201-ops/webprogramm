"use strict";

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
        endSession(result.mustChangePassword ? "reset_required" : result.reason);
        throw new Error("請重新登入。");
    }
    if (!response.ok || !result.success) {
        throw new Error(result.message || "作業操作失敗。");
    }
    return result;
}

async function assignmentRequest(path, method = "GET", data) {
    const options = { method, cache: "no-store", signal: AbortSignal.timeout(20000) };
    if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    let response;
    try {
        response = await fetch("/api/assignments" + path, options);
    } catch {
        throw new Error("無法連線到作業服務，請確認伺服器已啟動。");
    }
    return assignmentResponse(response);
}

async function assignmentFileRequest(path, file) {
    let response;
    try {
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

async function getCourseAssignments(courseId) {
    return assignmentRequest("/course/" + encodeURIComponent(courseId));
}

async function getAssignment(id) {
    return (await assignmentRequest("/" + encodeURIComponent(id))).assignment;
}

async function updateAssignment(id, data) {
    return (await assignmentRequest("/" + encodeURIComponent(id), "PATCH", data)).assignment;
}

async function createAssignment(data) {
    return (await assignmentRequest("/", "POST", data)).assignment;
}

async function uploadAssignmentAttachment(id, file) {
    return (await assignmentFileRequest("/" + encodeURIComponent(id) + "/attachments", file)).file;
}

async function submitAssignment(id, data) {
    return (await assignmentRequest("/" + encodeURIComponent(id) + "/submissions", "POST", data)).submission;
}

async function uploadSubmissionFile(id, file) {
    return (await assignmentFileRequest("/" + encodeURIComponent(id) + "/submissions/drafts/files", file)).file;
}

async function uploadFormalSubmissionFile(id, file) {
    return (await assignmentFileRequest("/" + encodeURIComponent(id) + "/submissions/formal/files", file)).file;
}

async function saveFormalSubmissionDraft(id, text) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/formal/draft", "PATCH", { text });
}

async function saveSubmissionDraft(id, text) {
    return (await assignmentRequest("/" + encodeURIComponent(id) + "/submissions/drafts/text", "PATCH", { text })).draftText;
}

async function deleteSubmissionDraftFile(id, fileId) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/drafts/files/" + encodeURIComponent(fileId), "DELETE");
}

async function deletePendingSubmissionFile(id, fileId) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/formal/files/" + encodeURIComponent(fileId), "DELETE");
}

async function submitAssignmentDrafts(id, data = {}) {
    return (await assignmentRequest("/" + encodeURIComponent(id) + "/submissions/submit", "POST", data)).submission;
}

async function deleteOwnSubmission(id, submissionId) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions/" + encodeURIComponent(submissionId), "DELETE");
}

async function getAssignmentSubmissions(id) {
    return assignmentRequest("/" + encodeURIComponent(id) + "/submissions");
}

async function getTeacherStudentSubmissions(assignmentId, studentId) {
    return assignmentRequest(
        "/" + encodeURIComponent(assignmentId) + "/submissions/students/" + encodeURIComponent(studentId)
    );
}

function assignmentFileUrl(file) {
    return "/api/assignments/files/" + encodeURIComponent(file.id);
}

function assignmentFilePreviewUrl(file) {
    const type = file.contentType || "";
    const canPreview = type === "application/pdf" || type.startsWith("image/");
    return assignmentFileUrl(file) + (canPreview ? "?preview=1" : "");
}
