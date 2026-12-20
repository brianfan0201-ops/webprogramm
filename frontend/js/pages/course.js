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

function courseAssignmentCard(assignment, user, memberCount, grade, gradeLoadError) {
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
        const submissionStatus = assignment.submitted ? "已繳交"
            : new Date(assignment.dueAt) <= new Date() ? "已截止" : "未繳交";
        const gradeStatus = !assignment.submitted ? "尚未繳交"
            : gradeLoadError ? "成績載入失敗"
                : grade?.grade
                    ? grade.grade.score + " / " + grade.assignment.maxScore + " 分"
                    : "尚未批改";
        status.textContent = "繳交狀態：" + submissionStatus + "；成績：" + gradeStatus;
    }

    const link = document.createElement("a");
    link.href = "submit.html?id=" + encodeURIComponent(assignment.id);
    link.textContent = user.role === "teacher" ? "查看繳交" : "查看作業／繳交";
    card.append(title, deadline, status, link);
    return card;
}

function renderCourseAssignments(assignments, user, memberCount, gradesByAssignment, gradeLoadError) {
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
        target.append(courseAssignmentCard(
            assignment, user, memberCount, gradesByAssignment.get(assignment.id), gradeLoadError
        ));
    }
}

async function refreshCourseAssignments(user, course, version) {
    const error = document.getElementById(user.role === "teacher"
        ? "teacher-assignment-error"
        : "student-assignment-error");
    try {
        const result = await getCourseAssignments(course.id);
        let gradesByAssignment = new Map();
        let gradeLoadError = "";
        if (user.role === "student") {
            try {
                const gradeResult = await getStudentGrades(course.id);
                gradesByAssignment = new Map(gradeResult.grades.map(row => [row.assignment.id, row]));
            } catch (requestError) {
                gradeLoadError = requestError.message;
            }
        }
        if (version !== detailVersion) return;
        error.textContent = gradeLoadError ? "成績載入失敗：" + gradeLoadError : "";
        renderCourseAssignments(
            result.assignments, user, result.memberCount, gradesByAssignment, gradeLoadError
        );
    } catch (requestError) {
        if (version !== detailVersion) return;
        document.getElementById("teacher-assignment-list").replaceChildren();
        document.getElementById("student-assignment-list").replaceChildren();
        error.textContent = requestError.message;
    }
}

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
    }
    document.getElementById("student-assignment-section").hidden = user.role !== "student";
}

function showCourseError(message) {
    document.title = "無法開啟課程 | MiniClass";
    courseTitle.textContent = "無法開啟課程";
    courseStatus.textContent = "";
    courseError.textContent = message;
    for (const section of document.querySelectorAll("main > section")) {
        section.hidden = true;
    }
}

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

deleteButton.addEventListener("click", function () {
    setCoursePanel(deletePanel.hidden ? deletePanel : null);
    if (!deletePanel.hidden) deletePanel.querySelector("[data-action]").focus();
});

editPanel.querySelector("[data-action]").addEventListener("click", function () {
    setCoursePanel(null);
    editButton.focus();
});
deletePanel.querySelector("[data-action]").addEventListener("click", function () {
    setCoursePanel(null);
    deleteButton.focus();
});

function setSaving(pending) {
    editButton.disabled = saveButton.disabled = pending;
    deleteButton.disabled = confirmDeleteButton.disabled = pending || !canDelete;
    editPanel.querySelector("[data-action]").disabled = pending;
    deletePanel.querySelector("[data-action]").disabled = pending;
}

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

document.getElementById("copy-code-btn").addEventListener("click", async function () {
    const code = document.getElementById("course-code").textContent;
    try {
        await navigator.clipboard.writeText(code);
        copyStatus.textContent = "已複製課程代碼。";
    } catch {
        copyStatus.textContent = "無法自動複製，請手動複製代碼 " + code + "。";
    }
});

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
window.addEventListener("profilechange", () => {
    const user = getCurrentUser();
    if (user?.role === "teacher") document.getElementById("course-teacher").textContent = user.name;
});
document.addEventListener("visibilitychange", function () {
    const user = getCurrentUser();
    if (user && !document.hidden && !document.body.hidden && editPanel.hidden && deletePanel.hidden && !saveButton.disabled) {
        refreshCourse(user);
    }
});
