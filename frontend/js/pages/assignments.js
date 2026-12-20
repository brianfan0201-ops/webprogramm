"use strict";

function renderAssignmentCard(assignment, user, grade, gradeLoadError) {
    const now = new Date();
    const overdue = new Date(assignment.dueAt) <= now;
    const card = document.createElement("article");
    card.className = "card assignment-card";
    card.dataset.deadlineState = overdue ? "closed" : "open";
    card.dataset.assignmentId = assignment.id;
    card.id = assignment.id;

    const main = document.createElement("div");
    main.className = "assignment-card-main";
    const title = document.createElement("h3");
    title.textContent = assignment.title;
    const meta = document.createElement("div");
    meta.className = "assignment-card-meta";
    const deadline = document.createElement("span");
    deadline.textContent = "截止：" + new Date(assignment.dueAt).toLocaleString("zh-TW", {
        timeZone: "Asia/Taipei"
    });
    const submissionStatus = document.createElement("span");
    submissionStatus.className = "assignment-submission-status";
    if (user.role === "teacher") {
        const submittedCount = assignment.submittedCount || 0;
        const pendingCount = Math.max(0, assignment.memberCount - submittedCount);
        submissionStatus.classList.add("is-progress");
        submissionStatus.textContent = "已繳交 " + submittedCount + " 人 · 未繳交 " + pendingCount + " 人";
    } else {
        submissionStatus.classList.add(assignment.submitted ? "is-submitted" : "is-pending");
        const status = assignment.submitted ? "已繳交" : "未繳交";
        const gradeStatus = !assignment.submitted ? "尚未繳交"
            : gradeLoadError ? "成績載入失敗"
                : grade?.grade
                    ? grade.grade.score + " / " + grade.assignment.maxScore + " 分"
                    : "尚未批改";
        submissionStatus.textContent = status + " · 成績：" + gradeStatus;
    }
    meta.append(deadline, submissionStatus);
    main.append(title, meta);

    const actions = document.createElement("div");
    actions.className = "assignment-card-actions";
    const badge = document.createElement("span");
    badge.className = "status-badge" + (overdue ? " is-error" : "");
    badge.textContent = overdue ? "已截止" : "進行中";
    const link = document.createElement("a");
    link.className = "btn btn-secondary";
    link.href = "submit.html?id=" + encodeURIComponent(assignment.id);
    link.textContent = user.role === "teacher" ? "查看繳交" : "查看作業／繳交";
    actions.append(badge, link);

    const description = document.createElement("p");
    description.className = "assignment-card-description";
    description.textContent = assignment.description;
    card.append(main, actions, description);
    return card;
}

function setAssignmentFilter(filter) {
    for (const button of document.querySelectorAll("[data-assignment-filter]")) {
        const selected = button.dataset.assignmentFilter === filter;
        button.setAttribute("aria-pressed", String(selected));
    }
    for (const card of document.querySelectorAll("#assignment-list .assignment-card")) {
        card.hidden = filter !== "all" && card.dataset.deadlineState !== filter;
    }
}

async function initializeAssignmentPage() {
    const user = await loadProtectedUser();
    if (!user) return;
    displayCurrentUser(user);
    const logoutButton = document.getElementById("logout-btn");
    logoutButton.disabled = false;
    logoutButton.onclick = logout;

    const params = new URLSearchParams(window.location.search);
    const courseId = params.get("courseId");
    const list = document.getElementById("assignment-list");
    const error = document.getElementById("assignment-list-error");
    const empty = document.getElementById("assignment-list-empty");
    const publish = document.getElementById("publish-assignment-link");
    const back = document.getElementById("assignment-course-link");
    if (!courseId) {
        error.textContent = "缺少課程 ID，請從課程詳細頁重新進入。";
        list.hidden = true;
        publish.hidden = true;
        document.body.hidden = false;
        return;
    }

    back.href = "course.html?id=" + encodeURIComponent(courseId);
    publish.href = "assignment-create.html?courseId=" + encodeURIComponent(courseId);
    publish.hidden = user.role !== "teacher";
    for (const button of document.querySelectorAll("[data-assignment-filter]")) {
        button.onclick = () => setAssignmentFilter(button.dataset.assignmentFilter);
    }

    error.textContent = "";
    try {
        const result = await getCourseAssignments(courseId);
        const assignments = result.assignments;
        let gradesByAssignment = new Map();
        let gradeLoadError = "";
        if (user.role === "student") {
            try {
                const gradeResult = await getStudentGrades(courseId);
                gradesByAssignment = new Map(gradeResult.grades.map(row => [row.assignment.id, row]));
            } catch (requestError) {
                gradeLoadError = requestError.message;
                error.textContent = "成績載入失敗：" + requestError.message;
            }
        }
        list.replaceChildren(...assignments.map(assignment => renderAssignmentCard({
            ...assignment,
            memberCount: result.memberCount
        }, user, gradesByAssignment.get(assignment.id), gradeLoadError)));
        empty.hidden = assignments.length > 0;
        document.getElementById("summary-assignment-count").textContent = String(assignments.length);
        setAssignmentFilter("all");
    } catch (requestError) {
        error.textContent = requestError.message;
        list.replaceChildren();
        empty.hidden = true;
    }
    document.body.hidden = false;
}

window.addEventListener("pageshow", initializeAssignmentPage);
