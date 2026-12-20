"use strict";

async function gradingRequest(path, method = "GET", data) {
    const options = { method, cache: "no-store", signal: AbortSignal.timeout(20000) };
    if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    let response;
    let result;
    try {
        response = await fetch("/api/grading" + path, options);
        result = await response.json();
    } catch {
        throw new Error("無法連線到成績服務，請確認伺服器已啟動並重新整理頁面。");
    }
    if (response.status === 401 || result.mustChangePassword) {
        endSession(result.mustChangePassword ? "reset_required" : result.reason);
        throw new Error("請重新登入。");
    }
    if (!response.ok || !result.success) throw new Error(result.message || "成績服務暫時無法使用。");
    return result;
}

function getTeacherAssignments(courseId) {
    return gradingRequest("/teacher/courses/" + encodeURIComponent(courseId) + "/assignments");
}

function getStudentGrades(courseId) {
    return gradingRequest("/student/courses/" + encodeURIComponent(courseId) + "/grades");
}

function saveGrade(assignmentId, studentId, score, feedback) {
    return gradingRequest(
        "/assignments/" + encodeURIComponent(assignmentId) + "/students/" + encodeURIComponent(studentId) + "/grade",
        "PUT",
        { score, feedback }
    );
}
