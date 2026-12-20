"use strict";

const courseId = new URLSearchParams(window.location.search).get("courseId");
const requestedAssignmentId = new URLSearchParams(window.location.search).get("assignmentId");
const requestedStudentId = new URLSearchParams(window.location.search).get("studentId");
const pageTitle = document.getElementById("grading-title");
const pageError = document.getElementById("grading-error");
const pageStatus = document.getElementById("grading-status");
const teacherPanel = document.getElementById("teacher-grading");
const assignmentSelect = document.getElementById("assignment-select");
const submissionList = document.getElementById("submission-list");
const teacherEmpty = document.getElementById("teacher-empty");
const studentList = document.getElementById("student-grade-list");
const studentEmpty = document.getElementById("student-empty");
let assignmentRows = [];

function formatDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("zh-TW");
}

function addText(parent, tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    parent.append(element);
    return element;
}

function renderSubmissionAttempt(submission, attemptNumber, latest = false) {
    const section = document.createElement("section");
    section.className = "submission-attempt";
    addText(
        section,
        "h4",
        "第 " + attemptNumber + " 次繳交" + (latest ? "（最新）" : "")
    );
    addText(section, "p", "繳交時間：" + formatDate(submission.submittedAt));
    if (submission.text) addText(section, "p", submission.text);
    for (const file of submission.files || []) {
        const link = document.createElement("a");
        link.className = "attachment-item";
        link.textContent = file.filename || "下載繳交檔案";
        link.href = "/api/assignments/files/" + encodeURIComponent(file.id);
        section.append(link);
    }
    return section;
}

function renderSubmission(row, assignment) {
    const card = document.createElement("article");
    card.className = "card grading-card";
    addText(card, "h3", row.student.name);
    addText(card, "p", row.student.email);
    const history = row.submissions?.length ? row.submissions : [row.submission];
    const latestSubmission = row.submission || history[0];
    addText(card, "p", "繳交次數：" + history.length);
    card.append(renderSubmissionAttempt(latestSubmission, history.length, true));

    if (history.length > 1) {
        const previous = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "查看之前的繳交（" + (history.length - 1) + " 次）";
        previous.append(summary);
        for (let index = 1; index < history.length; index++) {
            previous.append(renderSubmissionAttempt(history[index], history.length - index));
        }
        card.append(previous);
    }

    const form = document.createElement("form");
    form.className = "grade-form";
    form.noValidate = false;
    addText(form, "p", "此評分以學生最新一次繳交為準。");
    const scoreLabel = document.createElement("label");
    scoreLabel.className = "form-label";
    scoreLabel.textContent = "分數（0–" + assignment.maxScore + "）";
    const score = document.createElement("input");
    score.className = "form-control";
    score.type = "number";
    score.name = "score";
    score.min = "0";
    score.max = String(assignment.maxScore);
    score.step = "any";
    score.required = true;
    if (row.grade) score.value = row.grade.score;
    scoreLabel.append(score);
    form.append(scoreLabel);

    const feedbackLabel = document.createElement("label");
    feedbackLabel.className = "form-label";
    feedbackLabel.textContent = "教師回饋（選填，最多 2000 字）";
    const feedback = document.createElement("textarea");
    feedback.className = "form-control";
    feedback.name = "feedback";
    feedback.rows = 3;
    feedback.maxLength = 2000;
    feedback.value = row.grade?.feedback || "";
    feedbackLabel.append(feedback);
    form.append(feedbackLabel);

    const message = document.createElement("p");
    message.className = "form-error";
    message.setAttribute("role", "alert");
    form.append(message);
    const save = document.createElement("button");
    save.className = "btn btn-primary";
    save.type = "submit";
    save.textContent = row.grade ? "更新評分" : "儲存評分";
    form.append(save);
    const saved = document.createElement("p");
    saved.setAttribute("role", "status");
    if (row.grade) saved.textContent = "上次評分：" + formatDate(row.grade.gradedAt);
    form.append(saved);

    form.addEventListener("submit", async event => {
        event.preventDefault();
        message.textContent = "";
        save.disabled = true;
        try {
            const result = await saveGrade(assignment.id, row.student.id, score.valueAsNumber, feedback.value);
            save.textContent = "更新評分";
            saved.textContent = "已儲存：" + formatDate(result.grade.gradedAt);
            pageStatus.textContent = "已儲存「" + row.student.name + "」的評分。";
        } catch (error) {
            message.textContent = error.message;
        } finally {
            save.disabled = false;
        }
    });

    card.append(form);
    return card;
}

function renderTeacherAssignment() {
    submissionList.replaceChildren();
    const assignment = assignmentRows.find(row => row.id === assignmentSelect.value);
    if (!assignment) {
        teacherEmpty.hidden = false;
        teacherEmpty.textContent = assignmentRows.length ? "請選擇作業。" : "這門課目前尚未發布作業。";
        return;
    }
    const submissions = requestedStudentId
        ? assignment.submissions.filter(row => row.student.id === requestedStudentId)
        : assignment.submissions;
    teacherEmpty.hidden = submissions.length > 0;
    teacherEmpty.textContent = requestedStudentId
        ? "此學生目前沒有可批改的正式繳交。"
        : "目前沒有學生繳交這份作業。";
    for (const row of submissions) submissionList.append(renderSubmission(row, assignment));
}

function renderStudentGrades(rows) {
    studentList.replaceChildren();
    studentEmpty.hidden = rows.length > 0;
    for (const row of rows) {
        const card = document.createElement("article");
        card.className = "card grading-card";
        addText(card, "h3", row.assignment.title);
        addText(card, "p", "繳交時間：" + formatDate(row.submittedAt));
        if (!row.submittedAt) {
            addText(card, "p", "尚未繳交", "grade-pending");
        } else if (!row.grade) {
            addText(card, "p", "已繳交，等待教師批改", "grade-pending");
        } else {
            addText(card, "p", "成績：" + row.grade.score + " / " + row.assignment.maxScore);
            addText(card, "p", "評分時間：" + formatDate(row.grade.gradedAt));
            addText(card, "h4", "教師回饋");
            addText(card, "p", row.grade.feedback || "教師未提供文字回饋。");
        }
        studentList.append(card);
    }
}

async function initializeGrading() {
    const user = await loadProtectedUser();
    if (!user) return;
    displayCurrentUser(user);
    applyRoleVisibility(user.role);
    document.getElementById("logout-btn").disabled = false;
    document.getElementById("back-to-course").href = courseId
        ? "course.html?id=" + encodeURIComponent(courseId)
        : "index.html#course-list";
    pageError.textContent = "";
    pageStatus.textContent = "";

    if (!courseId) {
        pageError.textContent = "缺少課程 ID，請從課程頁重新進入。";
        document.body.hidden = false;
        return;
    }

    try {
        if (user.role === "teacher") {
            const result = await getTeacherAssignments(courseId);
            pageTitle.textContent = "批改與評分｜" + result.course.name;
            teacherPanel.hidden = false;
            assignmentRows = result.assignments;
            assignmentSelect.replaceChildren();
            for (const assignment of assignmentRows) {
                const option = document.createElement("option");
                option.value = assignment.id;
                option.textContent = assignment.title;
                assignmentSelect.append(option);
            }
            if (requestedStudentId && !requestedAssignmentId) {
                pageError.textContent = "批改連結缺少作業 ID。";
            } else if (requestedAssignmentId) {
                const targetAssignment = assignmentRows.find(row => row.id === requestedAssignmentId);
                document.getElementById("assignment-picker-group").hidden = true;
                if (!targetAssignment) {
                    pageError.textContent = "找不到這份作業，或你沒有查看權限。";
                } else {
                    assignmentSelect.value = targetAssignment.id;
                    if (requestedStudentId) {
                        pageTitle.textContent = "批改成績｜" + targetAssignment.title;
                        const backLink = document.getElementById("grading-back-to-assignment");
                        backLink.href = "submit.html?id=" + encodeURIComponent(targetAssignment.id);
                        backLink.hidden = false;
                    }
                    renderTeacherAssignment();
                }
            } else {
                renderTeacherAssignment();
            }
        } else {
            const result = await getStudentGrades(courseId);
            pageTitle.textContent = "我的成績｜" + result.course.name;
            renderStudentGrades(result.grades);
        }
    } catch (error) {
        pageError.textContent = error.message;
    }
    document.body.hidden = false;
}

assignmentSelect.addEventListener("change", renderTeacherAssignment);
document.getElementById("logout-btn").addEventListener("click", logout);
window.addEventListener("pageshow", initializeGrading);
window.addEventListener("pagehide", hideProtectedPage);
