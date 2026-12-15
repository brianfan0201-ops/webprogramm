"use strict";

// 僅在此頁記住伺服器回傳的使用者，重新進入頁面時由 /me 驗證。
let currentUser = null;
const authChanges = typeof BroadcastChannel === "function" ? new BroadcastChannel("miniclass-auth") : null;
if (authChanges) {
    authChanges.onmessage = () => window.location.reload();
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
        if (response.status === 401 && action === "me") return { success: true, user: null };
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
    if (!currentUser) {
        document.body.hidden = true;
        window.location.replace("login.html");
    }
    return currentUser;
}

async function loadProtectedUser() {
    const result = await authRequest("me");
    currentUser = result.success ? result.user : null;
    return requireLogin();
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
}

// 離開受保護頁面前隱藏內容，返回快取頁面後再由 pageshow 驗證並顯示。
function hideProtectedPage() {
    document.body.hidden = true;
}
