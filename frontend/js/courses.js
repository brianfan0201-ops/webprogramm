"use strict";

// 課程資料由伺服器依 Session 篩選，前端只送出表單欄位。
async function courseRequest(path = "", method = "GET", data) {
    const options = { method, cache: "no-store", signal: AbortSignal.timeout(20000) };
    if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    let response;
    let result;
    try {
        response = await fetch("/api/courses" + path, options);
        result = await response.json();
    } catch {
        throw new Error("無法連線到課程服務，請確認伺服器已啟動，並重新整理確認課程狀態。");
    }
    if (response.status === 429) throw new Error(result.message + "請於 " + result.retryAfter + " 秒後再試。");
    if (response.status === 401 || result.mustChangePassword) {
        endSession(result.mustChangePassword ? "reset_required" : result.reason);
        throw new Error("請重新登入。");
    }
    if (!response.ok || !result.success) {
        throw new Error(result.message || "課程操作失敗，請稍後重試。");
    }
    return result;
}

function getDashboard() {
    return courseRequest();
}

function getCourse(id) {
    return courseRequest("/" + encodeURIComponent(id));
}

async function getCourseMembers(id) {
    return (await courseRequest("/" + encodeURIComponent(id) + "/members")).members;
}

async function createCourse(name, description, capacity) {
    return (await courseRequest("", "POST", { name, description, capacity })).course;
}

function registerCourse(fields, roundId) {
    return courseRequest("/join", "POST", { ...fields, roundId });
}

function cancelRegistration(id, roundId) {
    return courseRequest("/" + encodeURIComponent(id) + "/cancel", "POST", { roundId });
}

async function updateCourse(id, name, description, capacity) {
    return (await courseRequest("/" + encodeURIComponent(id), "PATCH", { name, description, capacity })).course;
}

async function deleteCourse(id) {
    await courseRequest("/" + encodeURIComponent(id), "DELETE");
}
