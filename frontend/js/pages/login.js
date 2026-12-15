"use strict";

const loginForm = document.getElementById("login-form");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginButton = document.getElementById("login-btn");
const loginError = document.getElementById("login-error");
const loginStatus = document.getElementById("login-status");
const registerForm = document.getElementById("register-form");
const registerRole = document.getElementById("register-role");
const registerButton = document.getElementById("register-btn");
const registerError = document.getElementById("register-error");
const inviteCode = document.getElementById("teacher-invite-code");
const togglePasswordButton = document.getElementById("toggle-password-btn");
let loginPending = false;

async function redirectLoggedInUser() {
    const result = await authRequest("me");
    if (loginPending || registerButton.disabled) return;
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
    loginStatus.textContent = "";
    registerError.textContent = "";
    // 切換介面時恢復密碼遮蔽。
    loginPassword.type = "password";
    loginPassword.value = "";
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
    loginStatus.textContent = "";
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
    if (loginPending) return;
    showAuthSection(true);
    document.getElementById("register-name").focus();
});

document.getElementById("show-login-link").addEventListener("click", function (event) {
    event.preventDefault();
    if (registerButton.disabled) return;
    registerForm.reset();
    updateInviteField();
    showAuthSection(false);
    loginEmail.focus();
});

function updateInviteField() {
    const teacher = registerRole.value === "teacher";
    document.getElementById("teacher-invite-group").hidden = !teacher;
    inviteCode.disabled = !teacher;
    inviteCode.required = teacher;
    if (!teacher) inviteCode.value = "";
}

registerRole.addEventListener("change", updateInviteField);
window.addEventListener("pageshow", updateInviteField);

registerForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (registerButton.disabled) return;
    registerError.textContent = "";
    const fields = registerForm.elements;
    fields.name.value = fields.name.value.trim();
    fields.email.value = fields.email.value.trim();
    if (!registerForm.reportValidity()) return;
    if (fields.password.value !== fields.confirmPassword.value) {
        registerError.textContent = "兩次輸入的密碼不一致。";
        fields.confirmPassword.focus();
        return;
    }

    registerButton.disabled = true;
    registerButton.textContent = "註冊中…";
    try {
        const result = await register(Object.fromEntries(new FormData(registerForm)));
        if (!result.success) {
            registerError.textContent = result.message;
            return;
        }
        registerForm.reset();
        updateInviteField();
        showAuthSection(false);
        loginEmail.value = result.user.email;
        loginStatus.textContent = "註冊成功！請輸入密碼登入。";
        loginPassword.focus();
    } finally {
        registerButton.disabled = false;
        registerButton.textContent = "註冊";
    }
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
