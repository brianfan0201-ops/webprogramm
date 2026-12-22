"use strict";

const courseId = new URLSearchParams(window.location.search).get("id");
const courseTitle = document.getElementById("course-title");
const courseError = document.getElementById("course-error");
const courseStatus = document.getElementById("course-status");
const editForm = document.getElementById("edit-course-form");
const editButton = document.getElementById("edit-course-btn");
const deleteButton = document.getElementById("delete-course-btn");
const editPanel = document.getElementById("edit-course-panel");
const deletePanel = document.getElementById("delete-course-confirmation");
const copyStatus = document.getElementById("copy-code-status");
const confirmDeleteButton = document.getElementById("confirm-delete-course-btn");
const saveButton = document.getElementById("save-course-btn");
let detailVersion = 0;
let creationOpen = false;
let canDelete = false;
let currentCapacity;
const capacityInput = document.getElementById("edit-capacity");

// 建立作業卡片，依角色顯示全班繳交人數或個人狀態與截止時間。
function courseAssignmentCard(assignment, user, memberCount) {
    const card = document.createElement("article");
    card.className = "card assignment-card";
    card.dataset.assignmentId = assignment.id;

    const title = document.createElement("h4");
    title.textContent = assignment.title;
    const deadline = document.createElement("p");
    deadline.textContent = "截止日期：" + new Date(assignment.dueAt).toLocaleString("zh-TW", {
        timeZone: "Asia/Taipei"
    });
    const status = document.createElement("p");
    if (user.role === "teacher") {
        status.textContent = "繳交人數：" + assignment.submittedCount + " / " + memberCount + " 人";
    } else {
        let state = "未繳交";
        if (assignment.submitted) state = "已繳交";
        else if (new Date(assignment.dueAt) <= new Date()) state = "已截止";
        status.textContent = "繳交狀態：" + state;
    }

    const link = document.createElement("a");
    link.href = "submit.html?id=" + encodeURIComponent(assignment.id);
    link.textContent = user.role === "teacher" ? "查看繳交" : "查看作業／繳交";
    card.append(title, deadline, status, link);
    return card;
}

// 清空舊清單，將作業卡片加入對應角色的區塊並切換空白提示。
function renderCourseAssignments(assignments, user, memberCount) {
    const teacherList = document.getElementById("teacher-assignment-list");
    const studentList = document.getElementById("student-assignment-list");
    teacherList.replaceChildren();
    studentList.replaceChildren();
    document.getElementById("teacher-assignments-empty").hidden =
        user.role !== "teacher" || assignments.length > 0;
    document.getElementById("student-assignments-empty").hidden =
        user.role !== "student" || assignments.length > 0;
    for (const assignment of assignments) {
        const target = user.role === "teacher" ? teacherList : studentList;
        target.append(courseAssignmentCard(assignment, user, memberCount));
    }
}

// 查詢課程作業，比對請求版本後才更新清單或顯示錯誤。
async function refreshCourseAssignments(user, course, version) {
    const error = document.getElementById(user.role === "teacher"
        ? "teacher-assignment-error"
        : "student-assignment-error");
    try {
        const result = await getCourseAssignments(course.id);
        if (version !== detailVersion) return;
        error.textContent = "";
        renderCourseAssignments(result.assignments, user, result.memberCount);
    } catch (requestError) {
        if (version !== detailVersion) return;
        document.getElementById("teacher-assignment-list").replaceChildren();
        document.getElementById("student-assignment-list").replaceChildren();
        error.textContent = requestError.message;
    }
}

// 將學生姓名與信箱逐列填入名單，無人修課時改顯示提示。
function renderMembers(students) {
    const list = document.getElementById("member-list");
    list.replaceChildren();
    document.getElementById("members-empty").hidden = students.length > 0;
    list.closest("table").hidden = students.length === 0;

    for (const student of students) {
        const row = document.createElement("tr");
        row.dataset.userId = student.id;
        const name = document.createElement("th");
        name.scope = "row";
        name.textContent = student.name;
        const email = document.createElement("td");
        email.textContent = student.email;
        row.append(name, email);
        list.append(row);
    }
}

// 填入課程詳情，依身分、時段和人數設定可用連結與管理操作。
function renderCourse(course, user) {
    document.title = course.name + " | MiniClass";
    document.getElementById("main-content").dataset.courseId = course.id;
    courseTitle.textContent = course.name;
    courseError.textContent = "";
    document.getElementById("course-info").hidden = false;
    document.getElementById("course-number").textContent = course.number;
    document.getElementById("course-teacher").textContent = course.teacherName;
    document.getElementById("course-description").textContent = course.description;
    document.getElementById("course-capacity").textContent = course.capacity + " 人";
    document.getElementById("course-pending").textContent = course.pendingCount + " 人";
    currentCapacity = course.capacity;
    capacityInput.min = Math.max(1, course.memberCount);
    capacityInput.disabled = !creationOpen || course.pendingCount > 0;
    for (const count of document.querySelectorAll('[data-field="member-count"]')) {
        count.textContent = course.memberCount;
    }

    applyRoleVisibility(user.role);
    if (user.role === "teacher") {
        document.getElementById("course-code").textContent = course.code;
        canDelete = !course.memberCount && !course.pendingCount;
        deleteButton.disabled = confirmDeleteButton.disabled = !canDelete;
        deleteButton.title = canDelete ? "" : "仍有待分發或修課學生，無法刪除課程。名單異動請聯絡管理員。";
        document.getElementById("delete-course-warning").textContent =
            "確定要刪除「" + course.name + "」嗎？刪除後無法復原。";
        document.getElementById("view-assignment-link").href =
            "assignment.html?courseId=" + encodeURIComponent(course.id);
        document.getElementById("grade-course-link").href =
            "grading.html?courseId=" + encodeURIComponent(course.id);
    } else {
        document.getElementById("student-grades-link").href =
            "grading.html?courseId=" + encodeURIComponent(course.id);
    }
    document.getElementById("student-assignment-section").hidden = user.role !== "student";
}

// 課程載入失敗時隱藏各內容區塊，更新頁面標題並顯示原因。
function showCourseError(message) {
    document.title = "無法開啟課程 | MiniClass";
    courseTitle.textContent = "無法開啟課程";
    courseStatus.textContent = "";
    courseError.textContent = message;
    for (const section of document.querySelectorAll("main > section")) {
        section.hidden = true;
    }
}

// 切換編輯與刪除面板，同步展開狀態並清除先前的操作訊息。
function setCoursePanel(panel) {
    editPanel.hidden = panel !== editPanel;
    deletePanel.hidden = panel !== deletePanel;
    editButton.setAttribute("aria-expanded", String(!editPanel.hidden));
    deleteButton.setAttribute("aria-expanded", String(!deletePanel.hidden));
    document.getElementById("edit-course-error").textContent = "";
    document.getElementById("delete-course-error").textContent = "";
    courseStatus.textContent = "";
    copyStatus.textContent = "";
}

// 切換編輯面板，開啟時帶入目前課名、說明與名額。
editButton.addEventListener("click", function () {
    if (!editPanel.hidden) {
        setCoursePanel(null);
        return;
    }
    setCoursePanel(editPanel);
    editForm.elements.name.value = courseTitle.textContent;
    editForm.elements.description.value = document.getElementById("course-description").textContent;
    capacityInput.value = currentCapacity;
    editForm.elements.name.focus();
});

// 切換刪除確認面板，展開時將焦點移至面板內的操作按鈕。
deleteButton.addEventListener("click", function () {
    setCoursePanel(deletePanel.hidden ? deletePanel : null);
    if (!deletePanel.hidden) deletePanel.querySelector("[data-action]").focus();
});

// 取消編輯時收起面板，將焦點移回編輯按鈕。
editPanel.querySelector("[data-action]").addEventListener("click", function () {
    setCoursePanel(null);
    editButton.focus();
});
// 取消刪除時收起確認面板，將焦點移回刪除按鈕。
deletePanel.querySelector("[data-action]").addEventListener("click", function () {
    setCoursePanel(null);
    deleteButton.focus();
});

// 依儲存進度與刪除資格啟停按鈕，避免重複操作。
function setSaving(pending) {
    editButton.disabled = saveButton.disabled = pending;
    deleteButton.disabled = confirmDeleteButton.disabled = pending || !canDelete;
    editPanel.querySelector("[data-action]").disabled = pending;
    deletePanel.querySelector("[data-action]").disabled = pending;
}

// 儲存課程後刷新詳情與名單，名額僅在可編輯且有變更時送出。
editForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (saveButton.disabled) return;
    setSaving(true);
    try {
        const capacity = capacityInput.disabled || capacityInput.valueAsNumber === currentCapacity
            ? undefined : capacityInput.valueAsNumber;
        const course = await updateCourse(courseId, editForm.elements.name.value, editForm.elements.description.value, capacity);
        setCoursePanel(null);
        renderCourse(course, getCurrentUser());
        await refreshMembers(++detailVersion);
        courseStatus.textContent = "課程資訊已更新。";
    } catch (error) {
        document.getElementById("edit-course-error").textContent = error.message;
    } finally {
        setSaving(false);
        if (editPanel.hidden) editButton.focus();
    }
});

// 確認後停用操作並刪除課程，成功返回課程清單，失敗則顯示原因。
confirmDeleteButton.addEventListener("click", async function () {
    if (confirmDeleteButton.disabled) return;
    setSaving(true);
    try {
        await deleteCourse(courseId);
        window.location.replace("index.html#course-list");
    } catch (error) {
        setSaving(false);
        document.getElementById("delete-course-error").textContent = error.message;
    }
});

// 將課程代碼寫入剪貼簿，失敗時顯示代碼供手動複製。
document.getElementById("copy-code-btn").addEventListener("click", async function () {
    const code = document.getElementById("course-code").textContent;
    try {
        await navigator.clipboard.writeText(code);
        copyStatus.textContent = "已複製課程代碼。";
    } catch {
        copyStatus.textContent = "無法自動複製，請手動複製代碼 " + code + "。";
    }
});

// 取得正式名單，僅用最新請求的結果更新表格與修課人數。
async function refreshMembers(version) {
    const memberError = document.getElementById("member-list-error");
    try {
        const members = await getCourseMembers(courseId);
        if (version !== detailVersion) return;
        memberError.textContent = "";
        renderMembers(members);
        for (const count of document.querySelectorAll('[data-field="member-count"]')) {
            count.textContent = members.length;
        }
    } catch (error) {
        if (version !== detailVersion) return;
        renderMembers([]);
        document.getElementById("members-empty").hidden = true;
        memberError.textContent = error.message;
    }
}

// 載入課程、時段與作業，教師另載入名單，並以版本號排除舊回應。
async function refreshCourse(user) {
    const version = ++detailVersion;
    try {
        if (!courseId) throw new Error("缺少課程 ID，請從我的課程重新進入。");
        const { course, periods } = await getCourse(courseId);
        if (version !== detailVersion) return;
        creationOpen = periods.create.open;
        renderCourse(course, user);
        if (user.role === "teacher") await refreshMembers(version);
        await refreshCourseAssignments(user, course, version);
    } catch (error) {
        if (version === detailVersion) showCourseError(error.message);
    }
}

// 驗證登入後重設管理面板，載入課程資料再顯示頁面。
async function initializeCourse() {
    const user = await loadProtectedUser();
    if (!user) return;

    displayCurrentUser(user);
    document.getElementById("logout-btn").disabled = false;
    setCoursePanel(null);
    setSaving(false);
    await refreshCourse(user);
    document.body.hidden = false;
}

document.getElementById("logout-btn").addEventListener("click", logout);
window.addEventListener("pageshow", initializeCourse);
window.addEventListener("pagehide", hideProtectedPage);
// 收到個人資料變更通知時，以目前教師姓名更新授課欄位。
window.addEventListener("profilechange", () => {
    const user = getCurrentUser();
    if (user && user.role === "teacher") document.getElementById("course-teacher").textContent = user.name;
});
// 返回頁面時若已登入且未操作管理面板，就重新載入課程。
document.addEventListener("visibilitychange", function () {
    const user = getCurrentUser();
    if (user && !document.hidden && !document.body.hidden && editPanel.hidden && deletePanel.hidden && !saveButton.disabled) {
        refreshCourse(user);
    }
});
