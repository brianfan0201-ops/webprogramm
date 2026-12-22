"use strict";

// 發送評分請求並解析 JSON，依回應處理登入失效或操作錯誤。
async function gradingRequest(path, method = "GET", data) {
    const options = { method, cache: "no-store", signal: AbortSignal.timeout(20000) };
    if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    let response;
    let result;
    try {
        // 將相對路徑接到評分 API，依指定方法送出請求。
        response = await fetch("/api/grading" + path, options);
        result = await response.json();
    } catch {
        throw new Error("無法連線到成績服務，請確認伺服器已啟動並重新整理頁面。");
    }
    if (response.status === 401 || result.mustChangePassword) {
        if (result.mustChangePassword) endSession("reset_required");
        else endSession(result.reason);
        throw new Error("請重新登入。");
    }
    if (!response.ok || !result.success) throw new Error(result.message || "成績服務暫時無法使用。");
    return result;
}

// 將課程識別碼帶入教師路徑，查詢作業、歷次繳交與評分。
function getTeacherAssignments(courseId) {
    return gradingRequest("/teacher/courses/" + encodeURIComponent(courseId) + "/assignments");
}

// 依課程識別碼呼叫學生端 API，取得本人的成績與回饋。
function getStudentGrades(courseId) {
    return gradingRequest("/student/courses/" + encodeURIComponent(courseId) + "/grades");
}

// 以作業及學生識別碼指定評分對象，透過 PUT 儲存分數與回饋。
function saveGrade(assignmentId, studentId, score, feedback) {
    return gradingRequest(
        "/assignments/" + encodeURIComponent(assignmentId) + "/students/" + encodeURIComponent(studentId) + "/grade",
        "PUT",
        { score, feedback }
    );
}
