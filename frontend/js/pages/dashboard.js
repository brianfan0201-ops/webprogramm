"use strict";

const searchInput = document.getElementById("course-search");
const listError = document.getElementById("course-list-error");
const listStatus = document.getElementById("course-list-status");
const createForm = document.getElementById("create-course-form");
const joinForm = document.getElementById("join-course-form");

function makeCourseCard(course, user) {
    const template = document.getElementById("course-card-template");
    const card = template.content.firstElementChild.cloneNode(true);
    card.dataset.courseId = course.id;
    card.querySelector("h4").textContent = course.number + " · " + course.name;
    card.querySelector('[data-field="description"]').textContent = course.description;
    card.querySelector('[data-field="teacher"]').textContent = "授課教師：" + course.teacherName;
    const count = card.querySelector('[data-field="member-count"]');
    count.hidden = user.role !== "teacher";
    count.textContent = "修課人數：" + course.students.length + " 人";

    const link = card.querySelector("a");
    link.href = "course.html?id=" + encodeURIComponent(course.id);
    link.setAttribute("aria-label", "進入課程：" + course.name);
    return card;
}

function renderCourseList() {
    const user = requireLogin();
    if (!user) return;

    const list = document.getElementById(user.role + "-course-list");
    const empty = document.getElementById("course-empty-state");
    const keyword = searchInput.value.trim().toLowerCase();
    list.replaceChildren();
    listError.textContent = "";
    listStatus.textContent = "";
    empty.hidden = true;

    try {
        const courses = readCourses().filter(course => canViewCourse(course, user));
        document.getElementById("course-count").textContent = courses.length;
        for (const course of courses) {
            const text = [course.name, course.number, course.teacherName].join(" ");
            if (text.toLowerCase().includes(keyword)) {
                list.append(makeCourseCard(course, user));
            }
        }
        // 搜尋無結果與尚未選課是兩種不同狀態。
        empty.hidden = courses.length > 0;
        if (keyword && courses.length > 0) {
            listStatus.textContent = list.childElementCount
                ? "找到 " + list.childElementCount + " 門課程"
                : "找不到符合的課程，請試試其他關鍵字。";
        }
    } catch (error) {
        document.getElementById("course-count").textContent = "—";
        listError.textContent = error.message;
    }
}

function setFormOpen(form, open) {
    const button = document.querySelector('[aria-controls="' + form.id + '"]');
    form.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    form.querySelector(".form-error").textContent = "";
    form.reset();
    if (open) form.querySelector("input").focus();
}

function bindCourseForm(form, action) {
    const button = document.querySelector('[aria-controls="' + form.id + '"]');
    button.addEventListener("click", function () {
        setFormOpen(form, form.hidden);
    });
    form.querySelector("[data-action]").addEventListener("click", function () {
        setFormOpen(form, false);
        button.focus();
    });
    form.addEventListener("submit", function (event) {
        event.preventDefault();
        try {
            const message = action();
            setFormOpen(form, false);
            searchInput.value = "";
            renderCourseList();
            listStatus.textContent = message;
            document.getElementById("course-list").scrollIntoView({ block: "start" });
            button.focus({ preventScroll: true });
        } catch (error) {
            form.querySelector(".form-error").textContent = error.message;
        }
    });
}

bindCourseForm(createForm, function () {
    const course = createCourse(createForm.elements.name.value, createForm.elements.description.value);
    return "已建立「" + course.name + "」，加入代碼為 " + course.code + "。";
});

bindCourseForm(joinForm, function () {
    const course = joinCourse(joinForm.elements.code.value);
    return "已加入「" + course.name + "」。";
});

async function initializeDashboard() {
    const user = await loadProtectedUser();
    if (!user) return;

    displayCurrentUser(user);
    applyRoleVisibility(user.role);
    document.getElementById("welcome-message").textContent = user.role === "teacher"
        ? "教師您好，歡迎管理您的課程。"
        : "同學您好，歡迎查看您的課程。";
    document.getElementById("logout-btn").disabled = false;
    setFormOpen(createForm, false);
    setFormOpen(joinForm, false);
    try {
        await initializeCourses();
        renderCourseList();
    } catch (error) {
        listError.textContent = error.message;
        document.getElementById("course-count").textContent = "—";
    }
    document.body.hidden = false;
}

searchInput.addEventListener("input", renderCourseList);
document.getElementById("course-search-btn").addEventListener("click", renderCourseList);
document.getElementById("logout-btn").addEventListener("click", logout);
window.addEventListener("storage", function (event) {
    if (event.key === COURSE_STORAGE_KEY && getCurrentUser()) renderCourseList();
});
window.addEventListener("pageshow", initializeDashboard);
window.addEventListener("pagehide", hideProtectedPage);
