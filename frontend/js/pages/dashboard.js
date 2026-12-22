"use strict";

const searchInput = document.getElementById("course-search");
const listError = document.getElementById("course-list-error");
const listStatus = document.getElementById("course-list-status");
const createForm = document.getElementById("create-course-form");
const joinForm = document.getElementById("join-course-form");
const main = document.getElementById("main-content");
const courseList = document.getElementById("course-list");
const selection = document.getElementById("selection");
const creation = createForm.closest("section");
const banner = main.querySelector(".page-header");
const overview = document.createElement("section");
const schedule = document.createElement("section");
const homeError = document.createElement("p");
const today = new Intl.DateTimeFormat("zh-TW", { timeZone: "Asia/Taipei", dateStyle: "full" });

// 依網址片段和角色切換首頁、課程或選課區，保留搜尋與未送出的表單。
function showView() {
    const user = getCurrentUser();
    if (!user) return;
    const teacher = user.role === "teacher";
    const hash = window.location.hash;
    const courses = hash === "#course-list";
    const selecting = hash === "#selection" && !teacher;
    const home = !courses && !selecting;
    let view = "home";
    let pageTitle = "個人首頁";
    if (courses) {
        view = "course-list";
        pageTitle = "我的課程";
    } else if (selecting) {
        view = "selection";
        pageTitle = "選課與結果";
    }
    main.dataset.view = view;
    banner.hidden = overview.hidden = schedule.hidden = !home;
    homeError.hidden = !home || !homeError.textContent;
    courseList.hidden = !courses;
    creation.hidden = !courses || !teacher;
    selection.hidden = !selecting;
    for (const link of document.querySelectorAll(".nav-link")) {
        if (link.hash === "#" + view) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    }
    document.title = pageTitle + " | MiniClass";
}

// 將焦點移到主要內容並捲回頁首，方便從新區塊開始瀏覽。
function focusView() {
    main.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
}

// 建立首頁統計、課程與時段區塊，設定導覽連結和切換事件。
function setupOverview() {
    main.tabIndex = -1;
    document.querySelector('.nav-link[href="index.html"]').href = "#home";
    document.querySelector('.nav-link[href*="#course-list"]').href = "#course-list";
    // 攔截跳至內容連結的預設行為，直接將焦點移到主區塊。
    document.querySelector(".skip-link").addEventListener("click", event => {
        event.preventDefault();
        main.focus();
    });
    // 網址片段改變時切換顯示區塊，再重設焦點與捲動位置。
    window.addEventListener("hashchange", () => {
        showView();
        focusView();
    });
    createForm.setAttribute("aria-describedby", "create-course-error");
    banner.innerHTML = `
        <p id="welcome-message"></p>
        <h1>歡迎回來，<span data-field="user-name"></span></h1>
        <dl class="overview-stats">
            <div><dt id="course-label"></dt><dd id="course-count" data-field="course-count"></dd></div>
            <div><dt id="total-label"></dt><dd id="total-count"></dd></div>
            <div><dt id="pending-label"></dt><dd id="pending-count"></dd></div>
        </dl>`;
    overview.id = "overview";
    overview.className = schedule.className = "section";
    overview.setAttribute("aria-labelledby", "overview-title");
    overview.innerHTML = `
        <div class="overview-heading">
            <h2 id="overview-title"></h2>
            <a href="#course-list">全部課程</a>
        </div>
        <div id="overview-courses"></div>
        <div id="overview-activity">
            <h2>最新選課紀錄</h2>
            <div id="overview-results"></div>
        </div>`;
    schedule.id = "overview-schedule";
    schedule.setAttribute("aria-labelledby", "schedule-title");
    schedule.innerHTML = `
        <div class="overview-heading"><h2 id="schedule-title">重要時段</h2><small>GMT+8</small></div>
        <div id="overview-periods"></div>
        <a class="btn btn-primary" id="overview-action"></a>`;
    homeError.className = "form-error";
    homeError.setAttribute("role", "alert");
    banner.after(homeError, overview, schedule);
}

setupOverview();

// 複製課程卡片範本，依角色填入教師、修課人數與課程連結。
function makeCourseCard(course, user) {
    const template = document.getElementById("course-card-template");
    const card = template.content.firstElementChild.cloneNode(true);
    card.dataset.courseId = course.id;
    card.querySelector("h4").textContent = course.number + " · " + course.name;
    card.querySelector('[data-field="description"]').textContent = course.description;
    const teacherName = user.role === "teacher" ? user.name : course.teacherName;
    card.querySelector('[data-field="teacher"]').textContent = "授課教師：" + teacherName;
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

// 以課名、課號或教師姓名比對關鍵字，重建課程清單並顯示搜尋結果。
function renderCourseList() {
    const user = getCurrentUser();
    if (!user) return;
    const list = document.getElementById(user.role + "-course-list");
    const keyword = searchInput.value.trim().toLowerCase();
    list.replaceChildren();
    listStatus.textContent = "";
    document.getElementById("course-empty-state").hidden = Boolean(listError.textContent) || myCourses.length > 0;
    for (const course of myCourses) {
        const teacherName = user.role === "teacher" ? user.name : course.teacherName;
        const text = [course.name, course.number, teacherName].join(" ");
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

// 依開放標記與開始時間判斷時段為開放中、尚未開始或已關閉。
function periodState(period) {
    if (period.open) return "開放中";
    if (period.startAt) return "尚未開始";
    return "已關閉";
}

// 將時段狀態、起訖時間和重複週期整理成頁面提示。
function showPeriod(kind, label) {
    const period = periods[kind];
    const info = document.getElementById(kind + "-period");
    const state = periodState(period);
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

// 依角色統計課程與選課狀態，顯示最多三門課的捷徑和重要時段。
function renderOverview(teacher) {
    let pending = 0;
    let total = 0;
    if (teacher) {
        for (const course of myCourses) {
            pending += course.pendingCount;
            total += course.memberCount;
        }
        document.getElementById("course-label").textContent = "開設課程";
        document.getElementById("total-label").textContent = "修課人次";
        document.getElementById("pending-label").textContent = "待分發人次";
    } else {
        for (const course of catalog) {
            if (course.pending) {
                pending++;
            } else if (periods && periods.select.open && course.memberCount < course.capacity) {
                total++;
            }
        }
        document.getElementById("course-label").textContent = "修讀課程";
        document.getElementById("total-label").textContent = "可登記課程";
        document.getElementById("pending-label").textContent = "待分發";
    }
    document.getElementById("course-count").textContent = periods ? myCourses.length : "—";
    document.getElementById("total-count").textContent = periods ? total : "—";
    document.getElementById("pending-count").textContent = periods ? pending : "—";
    homeError.textContent = listError.textContent;
    homeError.hidden = banner.hidden || !homeError.textContent;
    document.getElementById("overview-title").textContent = teacher ? "授課概況" : "修課捷徑";
    const list = document.getElementById("overview-courses");
    const windows = document.getElementById("overview-periods");
    const action = document.getElementById("overview-action");
    action.href = teacher ? "#course-list" : "#selection";
    action.textContent = teacher ? "管理課程" : "前往選課與結果";
    list.replaceChildren();
    windows.replaceChildren();
    document.getElementById("overview-activity").hidden = teacher || !periods;
    if (!periods) {
        list.textContent = "暫時無法讀取課程。";
        windows.textContent = "暫時無法讀取時段。";
        return;
    }
    const courses = myCourses.slice();
    // 教師首頁依待分發人數由多到少排列課程。
    if (teacher) courses.sort((a, b) => b.pendingCount - a.pendingCount);
    for (const course of courses.slice(0, 3)) {
        const link = document.createElement("a");
        link.className = "overview-course";
        link.href = "course.html?id=" + encodeURIComponent(course.id);
        link.innerHTML = "<span></span><div><strong></strong><p></p></div>";
        link.querySelector("span").textContent = course.number;
        link.querySelector("strong").textContent = course.name;
        link.querySelector("p").textContent = teacher
            ? "修課 " + course.memberCount + " / " + course.capacity + " 人 · 待分發 " + course.pendingCount + " 人"
            : "授課教師 " + course.teacherName;
        list.append(link);
    }
    if (!courses.length) list.textContent = teacher
        ? "尚未開設課程。開課時段內可到「我的課程」建立第一門課。"
        : "尚未加入課程。選課中選後，這裡會顯示課程捷徑。";

    const periodKinds = teacher ? ["create", "select"] : ["select"];
    for (const kind of periodKinds) {
        const period = periods[kind];
        const row = document.createElement("div");
        row.className = "overview-window";
        row.innerHTML = "<h3></h3><span></span><p></p>";
        row.querySelector("h3").textContent = kind === "create" ? "教師開課" : "學生選課";
        row.querySelector("span").textContent = periodState(period);
        row.dataset.open = String(period.open);
        let note = period.open ? "由管理員手動截止" : "尚未安排下一次開放時間";
        if (period.endAt) {
            const end = formatTime.format(new Date(period.endAt));
            if (period.open) {
                note = "截止 " + end;
            } else {
                note = "開放 " + formatTime.format(new Date(period.startAt)) + " 至 " + end;
            }
            if (period.repeatDays) note += " · 每 " + period.repeatDays + " 天重複";
        }
        row.querySelector("p").textContent = note;
        windows.append(row);
    }
}

// 將課號、課名與說明組成一列，加入指定容器並回傳該列。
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

// 彙整待分發登記、分發結果與名單異動，另取前三筆作為首頁摘要。
function renderResults(results, changes = []) {
    const container = document.getElementById("selection-results");
    const latest = document.getElementById("overview-results");
    latest.replaceChildren();
    container.replaceChildren();
    // 從選課目錄篩出本人已登記且仍待分發的課程。
    const pending = catalog.filter(course => course.pending);
    // 合併名單異動與分發紀錄，依異動或截止時間由新到舊排序。
    const history = changes.concat(results);
    history.sort((a, b) => {
        const firstTime = a.changedAt || a.closedAt;
        const secondTime = b.changedAt || b.closedAt;
        return secondTime.localeCompare(firstTime);
    });
    const labels = {
        pending: "待分發", won: "已中選", lost: "未中選", withdraw: "已退選", remove: "已移除"
    };
    const ended = new Set();
    for (const item of pending.concat(history)) {
        let detail = "截止前可取消登記，截止後公布結果";
        if (!item.pending) {
            const time = formatTime.format(new Date(item.changedAt || item.closedAt));
            let source = "全員錄取";
            if (item.changedAt) source = "管理員辦理";
            else if (item.lottery) source = "超額抽籤";
            detail = time + "（GMT+8） · " + source;
        }
        const row = selectionRow(container, item, detail);
        const status = document.createElement("span");
        status.className = "result-label";
        let state = item.action;
        if (!state) {
            if (item.pending) state = "pending";
            else if (item.won) state = "won";
            else state = "lost";
        }
        status.dataset.result = state;
        // 由新到舊瀏覽，已結束的舊梯次仍保留當時的分發結果。
        if (item.changedAt) ended.add(item.courseId);
        status.textContent = item.won && ended.has(item.courseId) ? "曾中選" : labels[state];
        row.append(status);
        // 首頁只顯示摘要，取消登記仍由選課中心操作。
        if (latest.childElementCount < 3) latest.append(row.cloneNode(true));
        if (item.pending && periods.select.open) {
            const cancel = document.createElement("button");
            cancel.type = "button";
            cancel.className = "btn btn-danger";
            cancel.textContent = "取消登記";
            cancel.setAttribute("aria-label", "取消登記 " + item.number + " " + item.name);
            // 確認取消意願後，帶入課程識別碼撤回本輪登記。
            cancel.addEventListener("click", () => {
                if (window.confirm("取消「" + item.number + " · " + item.name + "」的登記？取消後不參與本次分發。")) {
                    return submitRegistration({ courseId: item.id }, true);
                }
            });
            row.append(cancel);
        }
    }
    if (!container.childElementCount) container.textContent = "尚無登記紀錄。";
    if (!latest.childElementCount) latest.textContent = "尚無登記或分發紀錄。";
}

// 依關鍵字列出課程，根據時段、剩餘名額與登記狀態調整按鈕。
function renderCatalog() {
    const keyword = catalogSearch.value.trim().toLowerCase();
    catalogList.replaceChildren();
    for (const course of catalog) {
        // 將課名和課號轉成小寫，任一欄包含關鍵字就保留該課程。
        const nameMatches = course.name.toLowerCase().includes(keyword);
        const numberMatches = course.number.toLowerCase().includes(keyword);
        if (!nameMatches && !numberMatches) continue;
        const remaining = course.capacity - course.memberCount;
        const row = selectionRow(catalogList, course, course.teacherName + " · 剩餘 " + remaining +
            " / " + course.capacity + " 名 · 已登記 " + course.pendingCount + " 人");
        const button = document.createElement("button");
        button.type = "button";
        button.className = "btn btn-primary";
        button.disabled = saving || course.pending || !remaining || !periods || !periods.select.open;
        if (course.pending) button.textContent = "已登記";
        else if (!remaining) button.textContent = "已額滿";
        else if (!periods || !periods.select.open) button.textContent = "未開放";
        else button.textContent = "登記選課";
        button.setAttribute("aria-label", button.textContent + " " + course.name);
        // 點擊登記按鈕時，將該列的課程識別碼交給選課流程。
        button.addEventListener("click", () => submitRegistration({ courseId: course.id }));
        row.append(button);
    }
    if (!catalogList.childElementCount) catalogList.textContent = keyword ? "找不到符合的課程。" : "暫無其他課程。";
}

// 依儲存進度與開放時段啟停開課、登記和取消按鈕。
function updateControls() {
    createButton.disabled = confirmCreate.disabled = saving || !periods || !periods.create.open;
    confirmJoin.disabled = saving || !periods || !periods.select.open;
    for (const button of document.getElementById("selection-results").querySelectorAll("button")) {
        button.disabled = saving || !periods || !periods.select.open;
    }
}

// 取得首頁資料，比對請求版本與上次內容，略過過時或未變動的結果。
async function refreshCourseList(force = false) {
    document.getElementById("welcome-message").textContent = today.format(new Date());
    const version = ++listVersion;
    const user = getCurrentUser();
    const teacher = user && user.role === "teacher";
    try {
        const data = await getDashboard();
        if (version !== listVersion) return;
        const snapshot = JSON.stringify(data);
        if (!force && lastSnapshot === snapshot) return;
        lastSnapshot = snapshot;
        const previousRound = periods ? periods.select.roundId : undefined;
        if (previousRound !== data.periods.select.roundId) {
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
            document.getElementById("select-period").textContent += " · 正式修課後如需退選，請聯絡管理員。";
            renderResults(data.results, data.changes);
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
    renderOverview(teacher);
}

// 切換開課表單並清除舊輸入與錯誤，展開時聚焦課名欄位。
function showCreateForm(open) {
    createForm.hidden = !open;
    createButton.setAttribute("aria-expanded", String(open));
    createForm.querySelector(".form-error").textContent = "";
    createForm.reset();
    if (open) createForm.elements.name.focus();
}

// 依表單目前是否隱藏，切換開課表單的顯示狀態。
createButton.addEventListener("click", () => showCreateForm(createForm.hidden));
// 取消開課時若沒有進行中的儲存請求，就收起表單。
createForm.querySelector("[data-action]").addEventListener("click", () => {
    if (!saving) showCreateForm(false);
});
// 在開放時段送出開課資料，成功後刷新清單並顯示加入代碼。
createForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (saving || !periods || !periods.create.open) return;
    saving = true;
    updateControls();
    const fields = createForm.elements;
    try {
        const course = await createCourse(fields.name.value, fields.description.value, fields.capacity.valueAsNumber);
        showCreateForm(false);
        searchInput.value = "";
        await refreshCourseList(true);
        listStatus.textContent = "已建立「" + course.name + "」，登記代碼為 " + course.code + "。";
        if (!courseList.hidden) courseList.scrollIntoView({ block: "start" });
    } catch (error) {
        createForm.querySelector(".form-error").textContent = error.message;
        await refreshCourseList();
    } finally {
        saving = false;
        updateControls();
    }
});

// 帶入當前梯次登記或取消選課，完成後重新整理課程與結果。
async function submitRegistration(fields, cancel = false) {
    if (saving || !periods || !periods.select.open) return;
    saving = true;
    updateControls();
    renderCatalog();
    joinError.textContent = selectionMessage.textContent = "";
    try {
        if (cancel) {
            const result = await cancelRegistration(fields.courseId, periods.select.roundId);
            selectionMessage.textContent = "已取消「" + result.name + "」的登記。";
        } else {
            const result = await registerCourse(fields, periods.select.roundId);
            joinForm.reset();
            selectionMessage.textContent = "已登記「" + result.name + "」，請於截止後查看結果。";
        }
    } catch (error) {
        joinError.textContent = error.message;
    } finally {
        await refreshCourseList(true);
        saving = false;
        updateControls();
        if (periods) renderCatalog();
    }
}

// 攔截表單送出事件，使用輸入的課程代碼登記選課。
joinForm.addEventListener("submit", event => {
    event.preventDefault();
    return submitRegistration({ code: joinForm.elements.code.value });
});
catalogSearch.addEventListener("input", renderCatalog);
// 點擊重新整理時略過內容比對，強制更新選課畫面。
document.getElementById("refresh-selection").addEventListener("click", () => refreshCourseList(true));

// 驗證登入並套用角色權限，切換指定區塊並載入首頁資料。
async function initializeDashboard() {
    const user = await loadProtectedUser();
    if (!user) return;
    displayCurrentUser(user);
    applyRoleVisibility(user.role);
    showView();
    document.getElementById("logout-btn").disabled = false;
    showCreateForm(false);
    await refreshCourseList(true);
    document.body.hidden = false;
    if (window.location.hash) window.scrollTo({ top: 0, behavior: "instant" });
}

// 僅在已登入、頁面可見且未儲存時重新查詢課程清單。
function refreshVisiblePage() {
    if (!saving && !document.hidden && !document.body.hidden && getCurrentUser()) return refreshCourseList();
}

searchInput.addEventListener("input", renderCourseList);
document.getElementById("course-search-btn").addEventListener("click", renderCourseList);
document.getElementById("logout-btn").addEventListener("click", logout);
document.addEventListener("visibilitychange", refreshVisiblePage);
window.setInterval(refreshVisiblePage, 15000);
window.addEventListener("profilechange", renderCourseList);
window.addEventListener("pageshow", initializeDashboard);
window.addEventListener("pagehide", hideProtectedPage);
