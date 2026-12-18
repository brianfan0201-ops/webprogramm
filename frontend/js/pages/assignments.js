"use strict";

function renderAssignmentCard(assignment, user) {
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
    const count = document.createElement("span");
    count.textContent = user.role === "teacher"
        ? "繳交：" + assignment.submittedCount + " / " + assignment.memberCount + " 人"
        : assignment.submitted ? "已繳交" : overdue ? "已截止" : "待繳交";
    meta.append(deadline, count);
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

    try {
        const result = await getCourseAssignments(courseId);
        const assignments = result.assignments;
        list.replaceChildren(...assignments.map(assignment => renderAssignmentCard({
            ...assignment,
            memberCount: result.memberCount
        }, user)));
        empty.hidden = assignments.length > 0;
        const submitted = assignments.reduce((total, item) => total + item.submittedCount, 0);
        const expected = assignments.length * result.memberCount;
        document.getElementById("summary-assignment-count").textContent = String(assignments.length);
        document.getElementById("summary-submitted-count").textContent =
            user.role === "teacher" ? String(submitted) : String(assignments.filter(item => item.submitted).length);
        document.getElementById("summary-pending-count").textContent =
            user.role === "teacher" ? String(Math.max(0, expected - submitted))
                : String(assignments.filter(item => !item.submitted && new Date(item.dueAt) > new Date()).length);
        setAssignmentFilter("all");
    } catch (requestError) {
        error.textContent = requestError.message;
        list.replaceChildren();
        empty.hidden = true;
    }
    document.body.hidden = false;
}

window.addEventListener("pageshow", initializeAssignmentPage);
