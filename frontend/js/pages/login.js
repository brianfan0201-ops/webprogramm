"use strict";

const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginButton = document.getElementById("login-btn");
const loginError = document.getElementById("login-error");
const registerForm = document.getElementById("register-form");
const togglePasswordButton = document.getElementById("toggle-password-btn");
let loginPending = false;

async function redirectLoggedInUser() {
    const result = await authRequest("me");
    if (loginPending) return;
    if (result.success && result.user) {
        window.location.replace("index.html");
    } else if (!result.success) {
        loginError.textContent = result.message;
    }
}

function showAuthSection(showRegister) {
    document.getElementById("login-section").hidden = showRegister;
    document.getElementById("register-section").hidden = !showRegister;
    loginError.textContent = "";
    document.getElementById("register-error").textContent = "";
    // 切換介面時恢復密碼遮蔽。
    loginPassword.type = "password";
    togglePasswordButton.textContent = "顯示密碼";
    togglePasswordButton.setAttribute("aria-pressed", "false");
}

async function handleLoginSubmit(event) {
    event.preventDefault();
    if (loginPending) {
        return;
    }

    loginEmail.value = loginEmail.value.trim();
    if (!loginForm.reportValidity()) {
        return;
    }

    loginPending = true;
    loginButton.disabled = true;
    loginButton.textContent = "登入中…";
    loginError.textContent = "";
    try {
        const result = await login(loginEmail.value, loginPassword.value);
        if (result.success) {
            loginForm.reset();
            window.location.replace("index.html");
        } else {
            loginError.textContent = result.message;
        }
    } catch (error) {
        loginError.textContent = "登入時發生系統錯誤，請稍後再試。";
    } finally {
        loginPending = false;
        loginButton.disabled = false;
        loginButton.textContent = "登入";
    }
}

loginForm.addEventListener("submit", handleLoginSubmit);

document.getElementById("show-register-link").addEventListener("click", function (event) {
    event.preventDefault();
    showAuthSection(true);
    document.getElementById("register-name").focus();
});

document.getElementById("show-login-link").addEventListener("click", function (event) {
    event.preventDefault();
    showAuthSection(false);
    loginEmail.focus();
});

// 註冊未開放，不執行驗證、寫入 JSON 或建立登入狀態。
registerForm.addEventListener("submit", function (event) {
    event.preventDefault();
    document.getElementById("register-error").textContent = "註冊功能尚未開放";
});

togglePasswordButton.addEventListener("click", function () {
    const showPassword = loginPassword.type === "password";
    if (showPassword) {
        loginPassword.type = "text";
        togglePasswordButton.textContent = "隱藏密碼";
    } else {
        loginPassword.type = "password";
        togglePasswordButton.textContent = "顯示密碼";
    }
    togglePasswordButton.setAttribute("aria-pressed", String(showPassword));
});

togglePasswordButton.disabled = false;
showAuthSection(false);
window.addEventListener("pageshow", redirectLoggedInUser);
