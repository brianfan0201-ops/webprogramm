"use strict";

// 僅在此頁記住伺服器回傳的使用者，重新進入頁面時由 /me 驗證。
let currentUser = null;
let sessionDeadline = 0;
let sessionFinal = false;
let sessionWarning;
let nextWarning = 0;
let checkingSession = false;
let leaving = false;
let authChanges = null;
if (typeof BroadcastChannel === "function") {
    authChanges = new BroadcastChannel("miniclass-auth");
    // 接收其他分頁的帳號通知，依事件重查期限、更新姓名或重載頁面。
    authChanges.onmessage = async event => {
        if (event.data === "renewed") {
            if (currentUser) await checkSession();
            return;
        }
        if (event.data !== "profile") return window.location.reload();
        // 其他分頁改名時只更新姓名，保留本頁尚未送出的課程表單。
        if (!currentUser) return;
        const result = await authRequest("me");
        if (!result.success || !currentUser) return;
        if (!result.user || result.user.id !== currentUser.id) return window.location.reload();
        updateProfile(result.user);
    };
}

// 沒有支援跨分頁通知的瀏覽器仍可正常登入。
function notifyAuthChange(eventName) {
    if (authChanges) authChanges.postMessage(eventName);
}

// 將表單欄位整理成 API 接收的物件，停用的欄位不會送出。
function readFormFields(form) {
    const data = new FormData(form);
    const fields = {};
    for (const [name, value] of data) {
        fields[name] = value;
    }
    return fields;
}

// 依有無資料選擇 GET 或 POST，解析帳號回應並更新登入期限。
async function authRequest(action, data) {
    const options = { cache: "no-store", signal: AbortSignal.timeout(15000) };
    if (data) {
        options.method = "POST";
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    try {
        // 以操作名稱組成驗證 API 路徑，送出不使用快取的請求。
        const response = await fetch("/api/auth/" + action, options);
        const contentType = response.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) {
            throw new Error();
        }
        const result = await response.json();
        if (response.status === 429) {
            return { success: false, message: result.message + "請於 " + result.retryAfter + " 秒後再試。" };
        }
        if (response.status === 401 && action !== "login") {
            if (currentUser || action !== "me") return endSession(result.reason);
            return { success: true, user: null, reason: result.reason };
        }
        if (result.mustChangePassword && !document.getElementById("login-form")) {
            return endSession("reset_required");
        }
        if (response.ok && !result.mustChangePassword && response.headers.has("X-Session-Remaining")) {
            sessionFinal = response.headers.get("X-Session-Final") === "true";
            sessionDeadline = Date.now() + Number(response.headers.get("X-Session-Remaining"));
            if (sessionDeadline - Date.now() > 5 * 60000) {
                if (sessionWarning) sessionWarning.close();
                nextWarning = 0;
            }
            if (action === "renew" || action === "password") notifyAuthChange("renewed");
        }
        if (response.ok && result.success) return result;
        return { success: false, message: result.message || "帳號服務暫時無法使用。" };
    } catch {
        return { success: false, message: "無法連線到帳號服務，請確認 MiniClass 伺服器已啟動，並開啟終端機顯示的網址。" };
    }
}

// 將註冊表單送往帳號服務，回傳申請結果。
function register(data) {
    return authRequest("register", data);
}

// 以信箱與密碼登入，成功後通知其他分頁同步狀態。
async function login(email, password) {
    const result = await authRequest("login", { email, password });
    if (result.success) notifyAuthChange("login");
    return result;
}

// 回傳本頁暫存的登入者資料，供各介面共用。
function getCurrentUser() {
    return currentUser;
}

// 檢查本頁是否有登入者，缺少時結束登入並返回登入頁。
function requireLogin() {
    if (!currentUser) endSession();
    return currentUser;
}

// 清除使用者並隱藏受保護內容，附上失效原因且只導向登入頁一次。
function endSession(reason) {
    if (!leaving) {
        leaving = true;
        currentUser = null;
        hideProtectedPage();
        let url = "login.html";
        if (reason) url += "?reason=" + encodeURIComponent(reason);
        window.location.replace(url);
    }
    return { success: false, message: "請重新登入。" };
}

// 呼叫個人資料 API 驗證登入，暫存成功結果或導回登入頁。
async function loadProtectedUser() {
    const result = await authRequest("me");
    currentUser = null;
    if (result.success) currentUser = result.user;
    if (!currentUser) endSession(result.reason);
    return requireLogin();
}

// 頁面可見時查詢登入狀態，帳號改變就重載，背景檢查不會續期。
async function checkSession() {
    if (!currentUser || checkingSession || document.hidden || document.body.hidden) return;
    checkingSession = true;
    try {
        const result = await authRequest("me");
        if (result.success && result.user?.id !== currentUser?.id) window.location.reload();
        if (!result.success && Date.now() >= sessionDeadline) endSession("expired");
    } finally {
        checkingSession = false;
    }
}

// 建立到期警告視窗，綁定續期和稍後提醒按鈕。
function createSessionWarning() {
    const dialog = document.createElement("dialog");
    dialog.id = "session-warning";
    dialog.setAttribute("aria-labelledby", "session-title");
    dialog.innerHTML = `
        <h2 id="session-title">登入即將到期</h2>
        <p>剩餘時間 <strong id="session-clock"></strong>。<span id="renew-note"></span></p>
        <p class="form-error" role="alert"></p>
        <div class="account-actions">
            <button class="btn btn-primary" id="renew-session" type="button">繼續登入</button>
            <button class="btn btn-secondary" id="remind-later" type="button">稍後提醒</button>
        </div>`;
    document.body.append(dialog);
    const renew = dialog.querySelector("#renew-session");
    const later = dialog.querySelector("#remind-later");
    // 暫停按鈕操作並要求續期，失敗時在視窗內顯示原因。
    renew.addEventListener("click", async () => {
        renew.disabled = later.disabled = true;
        const result = await authRequest("renew", {});
        renew.disabled = later.disabled = false;
        if (!result.success) dialog.querySelector(".form-error").textContent = result.message;
    });
    // 點選稍後提醒時關閉視窗，交由關閉事件安排下次提醒。
    later.addEventListener("click", () => dialog.close());
    // 清除錯誤訊息，依剩餘時間與續期限制安排下次提醒。
    dialog.addEventListener("close", () => {
        dialog.querySelector(".form-error").textContent = "";
        nextWarning = sessionFinal && sessionDeadline - Date.now() <= 30000
            ? sessionDeadline : Math.min(Date.now() + 60000, sessionDeadline - 30000);
    });
    return dialog;
}

// 到期前五分鐘顯示倒數，依剩餘時間和續期資格調整按鈕。
function updateSessionWarning() {
    if (!currentUser || document.hidden || document.body.hidden || !sessionDeadline) return;
    const remaining = sessionDeadline - Date.now();
    if (remaining <= 0) return checkSession();
    if (remaining > 5 * 60000 || Date.now() < nextWarning) return;
    if (!sessionWarning) sessionWarning = createSessionWarning();
    const seconds = Math.ceil(remaining / 1000);
    sessionWarning.querySelector("#session-clock").textContent =
        Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    sessionWarning.querySelector("#renew-note").textContent = sessionFinal
        ? "這次登入已無法續期，請先儲存資料，到期後重新登入。"
        : "繼續登入最多可延長一小時，同一次登入最長 8 小時。";
    sessionWarning.querySelector("#renew-session").hidden = sessionFinal;
    const later = sessionWarning.querySelector("#remind-later");
    later.hidden = !sessionFinal && remaining <= 30000;
    later.textContent = sessionFinal ? "我知道了" : "稍後提醒";
    if (!sessionWarning.open) sessionWarning.showModal();
}

// 請求登出，成功後清除本頁資料、通知其他分頁並返回登入頁。
async function logout() {
    const result = await authRequest("logout", {});
    if (!result.success) {
        const error = document.getElementById("course-list-error") || document.getElementById("course-error");
        error.textContent = "登出失敗。" + result.message;
        return;
    }
    currentUser = null;
    notifyAuthChange("logout");
    requireLogin();
}

// 比對區塊指定的角色，隱藏與登入者身分不符的內容。
function applyRoleVisibility(role) {
    const sections = document.querySelectorAll("[data-role]");
    for (const section of sections) {
        section.hidden = section.dataset.role !== role;
    }
}

// 將姓名與角色填入頁面，並啟用個人帳號按鈕。
function displayCurrentUser(user) {
    const names = document.querySelectorAll('#user-name, [data-field="user-name"]');
    const roles = document.querySelectorAll('#user-role, [data-field="user-role"]');
    for (const name of names) {
        name.textContent = user.name;
    }
    for (const role of roles) {
        if (user.role === "teacher") {
            role.textContent = "教師";
        } else {
            role.textContent = "學生";
        }
    }
    if (accountButton) {
        accountButton.textContent = "個人帳號";
        accountButton.disabled = false;
    }
}

// 個人首頁和課程詳細頁共用帳號視窗，登入頁不載入。
const accountButton = document.getElementById("account-btn");
if (accountButton) {
    window.setInterval(updateSessionWarning, 1000);
    window.setInterval(checkSession, 30000);
    document.addEventListener("visibilitychange", checkSession);
    // 頁面重新顯示時重設離開標記，讓失效處理可再次導頁。
    window.addEventListener("pageshow", () => { leaving = false; });
    accountButton.setAttribute("aria-haspopup", "dialog");
    // 點擊時載入帳號模組，重新核對登入者後開啟資料視窗。
    accountButton.addEventListener("click", async () => {
        if (!requireLogin()) return;
        accountButton.disabled = true;
        try {
            const account = await import("./account.js");
            const result = await authRequest("me");
            if (!result.success) return window.alert(result.message);
            if (!result.user || result.user.id !== currentUser?.id) return window.location.reload();
            updateProfile(result.user);
            account.openAccount(currentUser);
        } catch {
            window.alert("無法開啟個人帳號，請重新整理後再試。");
        } finally {
            accountButton.disabled = false;
        }
    });
}

// 更新本頁使用者資料與畫面，姓名改變時通知其他元件。
function updateProfile(user) {
    const changed = currentUser?.name !== user.name;
    currentUser = user;
    displayCurrentUser(user);
    if (changed) window.dispatchEvent(new Event("profilechange"));
}

// 離頁前關閉到期提醒並隱藏受保護內容，返回後等待重新驗證。
function hideProtectedPage() {
    if (sessionWarning) sessionWarning.close();
    document.body.hidden = true;
}
