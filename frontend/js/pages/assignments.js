"use strict";

// 依截止時間和角色建立作業卡片，顯示全班進度或個人繳交狀態。
function renderAssignmentCard(assignment, user, memberCount) {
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
        const pendingCount = Math.max(0, memberCount - submittedCount);
        submissionStatus.classList.add("is-progress");
        submissionStatus.textContent = "已繳交 " + submittedCount + " 人 · 未繳交 " + pendingCount + " 人";
    } else {
        submissionStatus.classList.add(assignment.submitted ? "is-submitted" : "is-pending");
        submissionStatus.textContent = assignment.submitted ? "已繳交" : "未繳交";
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

// 依截止狀態篩選作業卡片，同步標示目前選取的篩選按鈕。
function setAssignmentFilter(filter) {
    for (const button of document.querySelectorAll("[data-assignment-filter]")) {
        const selected = button.dataset.assignmentFilter === filter;
        button.setAttribute("aria-pressed", String(selected));
    }
    for (const card of document.querySelectorAll("#assignment-list .assignment-card")) {
        card.hidden = filter !== "all" && card.dataset.deadlineState !== filter;
    }
}

// 核對登入者與課程，依角色設定發布入口並載入作業清單。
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
        // 點擊篩選按鈕時讀取其設定值，切換要顯示的作業。
        button.onclick = () => setAssignmentFilter(button.dataset.assignmentFilter);
    }

    try {
        const result = await getCourseAssignments(courseId);
        const assignments = result.assignments;
        // 為各作業補上修課人數並建立卡片，一次替換清單內容。
        const cards = document.createDocumentFragment();
        for (const assignment of assignments) {
            cards.append(renderAssignmentCard(assignment, user, result.memberCount));
        }
        list.replaceChildren(cards);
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
