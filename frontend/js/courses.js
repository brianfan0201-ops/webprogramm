"use strict";

// 發送課程請求，由伺服器依登入憑證篩選資料，前端處理限流與登入失效。
async function courseRequest(path = "", method = "GET", data) {
    const options = { method, cache: "no-store", signal: AbortSignal.timeout(20000) };
    if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    let response;
    let result;
    try {
        // 將相對路徑接到課程 API，依指定方法送出請求。
        response = await fetch("/api/courses" + path, options);
        result = await response.json();
    } catch {
        throw new Error("無法連線到課程服務，請確認伺服器已啟動，並重新整理確認課程狀態。");
    }
    if (response.status === 429) throw new Error(result.message + "請於 " + result.retryAfter + " 秒後再試。");
    if (response.status === 401 || result.mustChangePassword) {
        if (result.mustChangePassword) endSession("reset_required");
        else endSession(result.reason);
        throw new Error("請重新登入。");
    }
    if (!response.ok || !result.success) {
        throw new Error(result.message || "課程操作失敗，請稍後重試。");
    }
    return result;
}

// 查詢課程根路徑，取得首頁所需的課程、時段與選課資訊。
function getDashboard() {
    return courseRequest();
}

// 將課程識別碼編入網址，取得課程詳情與目前時段。
function getCourse(id) {
    return courseRequest("/" + encodeURIComponent(id));
}

// 查詢指定課程的成員路徑，從回應取出正式修課名單。
async function getCourseMembers(id) {
    const result = await courseRequest("/" + encodeURIComponent(id) + "/members");
    return result.members;
}

// 以 POST 送出課名、說明與名額，取得新建立的課程。
async function createCourse(name, description, capacity) {
    const result = await courseRequest("", "POST", { name, description, capacity });
    return result.course;
}

// 將課程識別碼或代碼連同當前梯次送出，登記待分發課程。
function registerCourse(fields, roundId) {
    return courseRequest("/join", "POST", { ...fields, roundId });
}

// 以課程識別碼指定取消對象，送出梯次以撤回本輪登記。
function cancelRegistration(id, roundId) {
    return courseRequest("/" + encodeURIComponent(id) + "/cancel", "POST", { roundId });
}

// 用 PATCH 送出修改欄位，取回更新後的課程。
async function updateCourse(id, name, description, capacity) {
    const result = await courseRequest("/" + encodeURIComponent(id), "PATCH", { name, description, capacity });
    return result.course;
}

// 將課程識別碼編入網址，送出 DELETE 並等待刪除完成。
async function deleteCourse(id) {
    await courseRequest("/" + encodeURIComponent(id), "DELETE");
}
