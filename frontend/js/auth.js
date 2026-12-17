"use strict";

// 僅在此頁記住伺服器回傳的使用者，重新進入頁面時由 /me 驗證。
let currentUser = null;
let sessionDeadline = 0;
let sessionFinal = false;
let sessionWarning;
let nextWarning = 0;
let checkingSession = false;
let leaving = false;
const authChanges = typeof BroadcastChannel === "function" ? new BroadcastChannel("miniclass-auth") : null;
if (authChanges) {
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
        if (result.user?.id !== currentUser.id) return window.location.reload();
        updateProfile(result.user);
    };
}

async function authRequest(action, data) {
    const options = { cache: "no-store", signal: AbortSignal.timeout(15000) };
    if (data) {
        options.method = "POST";
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
    }
    try {
        const response = await fetch("/api/auth/" + action, options);
        if (!response.headers.get("content-type")?.includes("application/json")) {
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
                sessionWarning?.close();
                nextWarning = 0;
            }
            if (action === "renew" || action === "password") authChanges?.postMessage("renewed");
        }
        if (response.ok && result.success) return result;
        return { success: false, message: result.message || "帳號服務暫時無法使用。" };
    } catch {
        return { success: false, message: "無法連線到帳號服務，請確認 MiniClass 伺服器已啟動，並開啟終端機顯示的網址。" };
    }
}

function register(data) {
    return authRequest("register", data);
}

async function login(email, password) {
    const result = await authRequest("login", { email, password });
    if (result.success) authChanges?.postMessage("login");
    return result;
}

function getCurrentUser() {
    return currentUser;
}

function requireLogin() {
    if (!currentUser) endSession();
    return currentUser;
}

function endSession(reason) {
    if (!leaving) {
        leaving = true;
        currentUser = null;
        hideProtectedPage();
        window.location.replace("login.html" + (reason ? "?reason=" + encodeURIComponent(reason) : ""));
    }
    return { success: false, message: "請重新登入。" };
}

async function loadProtectedUser() {
    const result = await authRequest("me");
    currentUser = result.success ? result.user : null;
    if (!currentUser) endSession(result.reason);
    return requireLogin();
}

// 警告依伺服器回報的剩餘時間計算。查詢和背景輪詢都不會自行續期。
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
    renew.addEventListener("click", async () => {
        renew.disabled = later.disabled = true;
        const result = await authRequest("renew", {});
        renew.disabled = later.disabled = false;
        if (!result.success) dialog.querySelector(".form-error").textContent = result.message;
    });
    later.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", () => {
        dialog.querySelector(".form-error").textContent = "";
        nextWarning = sessionFinal && sessionDeadline - Date.now() <= 30000
            ? sessionDeadline : Math.min(Date.now() + 60000, sessionDeadline - 30000);
    });
    return dialog;
}

function updateSessionWarning() {
    if (!currentUser || document.hidden || document.body.hidden || !sessionDeadline) return;
    const remaining = sessionDeadline - Date.now();
    if (remaining <= 0) return checkSession();
    if (remaining > 5 * 60000 || Date.now() < nextWarning) return;
    sessionWarning ??= createSessionWarning();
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

async function logout() {
    const result = await authRequest("logout", {});
    if (!result.success) {
        const error = document.getElementById("course-list-error") || document.getElementById("course-error");
        error.textContent = "登出失敗。" + result.message;
        return;
    }
    currentUser = null;
    authChanges?.postMessage("logout");
    requireLogin();
}

function applyRoleVisibility(role) {
    const sections = document.querySelectorAll("[data-role]");
    for (const section of sections) {
        section.hidden = section.dataset.role !== role;
    }
}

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
    window.addEventListener("pageshow", () => { leaving = false; });
    accountButton.setAttribute("aria-haspopup", "dialog");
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

function updateProfile(user) {
    const changed = currentUser?.name !== user.name;
    currentUser = user;
    displayCurrentUser(user);
    if (changed) window.dispatchEvent(new Event("profilechange"));
}

// 離開受保護頁面前隱藏內容，返回快取頁面後再由 pageshow 驗證並顯示。
function hideProtectedPage() {
    sessionWarning?.close();
    document.body.hidden = true;
}
