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
    count.textContent = "修課人數：" + course.memberCount + " / " + course.capacity +
        (user.role === "teacher" ? " · 登記 " + course.pendingCount + " 人" : "");

    const link = card.querySelector("a");
    link.href = "course.html?id=" + encodeURIComponent(course.id);
    link.setAttribute("aria-label", "進入課程：" + course.name);
    return card;
}

// 只保留這次取得的課程供即時搜尋，不把名單或代碼寫入瀏覽器儲存空間。
let myCourses = [];
let listVersion = 0;

function renderCourseList() {
    const user = getCurrentUser();
    if (!user) return;
    const list = document.getElementById(user.role + "-course-list");
    const keyword = searchInput.value.trim().toLowerCase();
    list.replaceChildren();
    listStatus.textContent = "";
    document.getElementById("course-count").textContent = listError.textContent ? "—" : myCourses.length;
    document.getElementById("course-empty-state").hidden = !!listError.textContent || myCourses.length > 0;
    for (const course of myCourses) {
        const text = [course.name, course.number, course.teacherName].join(" ");
        if (text.toLowerCase().includes(keyword)) list.append(makeCourseCard(course, user));
    }
    if (keyword && myCourses.length > 0) {
        listStatus.textContent = list.childElementCount
            ? "找到 " + list.childElementCount + " 門課程"
            : "找不到符合的課程，請試試其他關鍵字。";
    }
}

const createButton = document.getElementById("create-course-btn");
const confirmCreate = document.getElementById("confirm-create-course-btn");
const confirmJoin = document.getElementById("confirm-join-course-btn");
const catalogSearch = document.getElementById("catalog-search");
const catalogList = document.getElementById("catalog-list");
const selectionMessage = document.getElementById("selection-message");
const joinError = document.getElementById("join-course-error");
const formatTime = new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
});
let catalog = [];
let periods;
let saving = false;
let lastSnapshot = "";

function showPeriod(kind, label) {
    const period = periods[kind];
    const info = document.getElementById(kind + "-period");
    const state = period.open ? "開放中" : period.startAt ? "尚未開始" : "已關閉";
    let range = "";
    if (period.endAt) {
        range = " · " + formatTime.format(new Date(period.startAt)) + " 至 " +
            formatTime.format(new Date(period.endAt)) + "（GMT+8）";
        if (period.repeatDays) range += " · 每 " + period.repeatDays + " 天重複";
    } else if (period.open) {
        range = " · 由管理員手動截止";
    }
    info.textContent = label + state + range;
    info.dataset.open = String(period.open);
}

function selectionRow(container, course, detail) {
    const row = document.createElement("article");
    row.className = "selection-row";
    const content = document.createElement("div");
    const title = document.createElement("h4");
    title.textContent = course.number + " · " + course.name;
    const note = document.createElement("p");
    note.textContent = detail;
    content.append(title, note);
    row.append(content);
    container.append(row);
    return row;
}

function renderResults(results) {
    const container = document.getElementById("selection-results");
    container.replaceChildren();
    const pending = catalog.filter(course => course.pending);
    for (const item of [...pending, ...results]) {
        const detail = item.pending ? "截止後公布結果" :
            formatTime.format(new Date(item.closedAt)) + "（GMT+8） · " + (item.lottery ? "超額抽籤" : "全員錄取");
        const row = selectionRow(container, item, detail);
        const status = document.createElement("span");
        status.className = "result-label";
        status.dataset.result = item.pending ? "pending" : item.won ? "won" : "lost";
        status.textContent = item.pending ? "待分發" : item.won ? "已中選" : "未中選";
        row.append(status);
    }
    if (!container.childElementCount) container.textContent = "尚無登記紀錄。";
}

function renderCatalog() {
    const keyword = catalogSearch.value.trim().toLowerCase();
    catalogList.replaceChildren();
    for (const course of catalog) {
        if (![course.name, course.number].some(value => value.toLowerCase().includes(keyword))) continue;
        const remaining = course.capacity - course.memberCount;
        const row = selectionRow(catalogList, course, course.teacherName + " · 剩餘 " + remaining +
            " / " + course.capacity + " 名 · 已登記 " + course.pendingCount + " 人");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-primary";
        button.disabled = saving || course.pending || !remaining || !periods?.select.open;
        button.textContent = course.pending ? "已登記" : !remaining ? "已額滿" :
            !periods?.select.open ? "未開放" : "登記選課";
        button.setAttribute("aria-label", button.textContent + " " + course.name);
        button.addEventListener("click", () => submitRegistration({ courseId: course.id }));
        row.append(button);
    }
    if (!catalogList.childElementCount) catalogList.textContent = keyword ? "找不到符合的課程。" : "暫無其他課程。";
}

function updateControls() {
    createButton.disabled = confirmCreate.disabled = saving || !periods?.create.open;
    confirmJoin.disabled = saving || !periods?.select.open;
}

async function refreshCourseList(force = false) {
    const version = ++listVersion;
    const teacher = getCurrentUser()?.role === "teacher";
    try {
        const data = await getDashboard();
        if (version !== listVersion) return;
        const snapshot = JSON.stringify(data);
        if (!force && lastSnapshot === snapshot) return;
        lastSnapshot = snapshot;
        if (periods?.select.roundId !== data.periods.select.roundId) {
            selectionMessage.textContent = joinError.textContent = "";
        }
        periods = data.periods;
        myCourses = data.courses;
        listError.textContent = "";
        if (teacher) {
            showPeriod("create", "教師開課");
        } else {
            catalog = data.catalog;
            showPeriod("select", "學生選課");
            renderResults(data.results);
            renderCatalog();
        }
    } catch (error) {
        if (version !== listVersion) return;
        lastSnapshot = "";
        periods = null;
        myCourses = [];
        catalog = [];
        listError.textContent = error.message;
        document.getElementById(teacher ? "create-period" : "select-period").textContent = "無法讀取時段，請稍後重試。";
        if (!teacher) {
            catalogList.replaceChildren();
            document.getElementById("selection-results").textContent = "無法讀取選課結果。";
        }
    }
    updateControls();
    renderCourseList();
}

function showCreateForm(open) {
    createForm.hidden = !open;
    createButton.setAttribute("aria-expanded", String(open));
    createForm.querySelector(".form-error").textContent = "";
    createForm.reset();
    if (open) createForm.elements.name.focus();
}

createButton.addEventListener("click", () => showCreateForm(createForm.hidden));
createForm.querySelector("[data-action]").addEventListener("click", () => {
    if (!saving) showCreateForm(false);
});
createForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (saving || !periods?.create.open) return;
    saving = true;
    updateControls();
    const fields = createForm.elements;
    try {
        const course = await createCourse(fields.name.value, fields.description.value, fields.capacity.valueAsNumber);
        showCreateForm(false);
        searchInput.value = "";
        await refreshCourseList(true);
        listStatus.textContent = "已建立「" + course.name + "」，登記代碼為 " + course.code + "。";
        document.getElementById("course-list").scrollIntoView({ block: "start" });
    } catch (error) {
        createForm.querySelector(".form-error").textContent = error.message;
        await refreshCourseList();
    } finally {
        saving = false;
        updateControls();
    }
});

async function submitRegistration(fields) {
    if (saving || !periods?.select.open) return;
    saving = true;
    updateControls();
    renderCatalog();
    joinError.textContent = selectionMessage.textContent = "";
    try {
        const result = await registerCourse(fields, periods.select.roundId);
        joinForm.reset();
        selectionMessage.textContent = "已登記「" + result.name + "」，請於截止後查看結果。";
    } catch (error) {
        joinError.textContent = error.message;
    } finally {
        await refreshCourseList(true);
        saving = false;
        updateControls();
        if (periods) renderCatalog();
    }
}

joinForm.addEventListener("submit", event => {
    event.preventDefault();
    return submitRegistration({ code: joinForm.elements.code.value });
});
catalogSearch.addEventListener("input", renderCatalog);
document.getElementById("refresh-selection").addEventListener("click", () => refreshCourseList(true));

async function initializeDashboard() {
    const user = await loadProtectedUser();
    if (!user) return;
    displayCurrentUser(user);
    applyRoleVisibility(user.role);
    document.getElementById("welcome-message").textContent = user.role === "teacher"
        ? "教師您好，歡迎管理您的課程。" : "同學您好，歡迎查看您的課程。";
    document.getElementById("logout-btn").disabled = false;
    showCreateForm(false);
    await refreshCourseList(true);
    document.body.hidden = false;
    if (window.location.hash === "#selection" && user.role === "student") {
        document.getElementById("selection").scrollIntoView();
    }
}

function refreshVisiblePage() {
    if (!saving && !document.hidden && !document.body.hidden && getCurrentUser()) return refreshCourseList();
}

searchInput.addEventListener("input", renderCourseList);
document.getElementById("course-search-btn").addEventListener("click", renderCourseList);
document.getElementById("logout-btn").addEventListener("click", logout);
document.addEventListener("visibilitychange", refreshVisiblePage);
window.setInterval(refreshVisiblePage, 15000);
window.addEventListener("pageshow", initializeDashboard);
window.addEventListener("pagehide", hideProtectedPage);
