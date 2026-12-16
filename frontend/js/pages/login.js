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

document.getElementById("preview-note").textContent = "學生填寫學號後由管理員審核。教師請先向管理員索取邀請碼。";
const studentGroup = document.createElement("div");
studentGroup.className = "form-group";
studentGroup.hidden = true;
studentGroup.innerHTML = `
    <label for="student-number" class="form-label">學號（必填）</label>
    <input id="student-number" class="form-control" name="studentNumber" type="text"
        autocomplete="off" spellcheck="false" maxlength="32" aria-describedby="student-help" disabled>
    <p id="student-help">請填寫本人學號，保留開頭的 0。管理員核准後才能登入。</p>`;
document.getElementById("teacher-invite-group").before(studentGroup);
const studentNumber = studentGroup.querySelector("input");

const reasonMessages = {
    expired: "登入時間已到，請重新登入。",
    disabled: "帳號已停用，請聯絡管理員。",
    admin_logout: "管理員已將此帳號登出，請重新登入。",
    password_changed: "密碼已變更，請使用新密碼登入。",
    password_reset: "管理員已重設密碼，請使用新核發的臨時密碼登入。",
    reset_required: "請先完成密碼重設。"
};

const help = document.createElement("details");
help.id = "forgot-password";
help.innerHTML = `
    <summary>忘記密碼？</summary>
    <p>請聯絡課程平台管理員，提供註冊 Email 或使用者 ID 供核對身分。取得臨時密碼後，請在核發後 30 分鐘內由此登入並設定新密碼。臨時密碼只能登入一次。</p>`;
loginForm.after(help);

const resetSection = document.createElement("section");
resetSection.id = "reset-section";
resetSection.hidden = true;
resetSection.innerHTML = `
    <h2>設定新密碼</h2>
    <p>已驗證臨時密碼。請在核發後 30 分鐘內完成設定，才能進入 MiniClass。</p>
    <form id="reset-form" method="dialog">
        <div class="form-group">
            <label class="form-label" for="reset-password">新密碼（8 至 128 個字元）</label>
            <input id="reset-password" class="form-control" name="newPassword" type="password"
                autocomplete="new-password" minlength="8" maxlength="128" required>
        </div>
        <div class="form-group">
            <label class="form-label" for="reset-confirm">確認新密碼</label>
            <input id="reset-confirm" class="form-control" name="confirmPassword" type="password"
                autocomplete="new-password" minlength="8" maxlength="128" required>
        </div>
        <p id="reset-error" class="form-error" role="alert"></p>
        <div class="account-actions">
            <button type="submit" class="btn btn-primary">設定新密碼</button>
            <button type="button" class="btn btn-secondary" id="reset-exit">登出</button>
        </div>
    </form>`;
document.getElementById("main-content").append(resetSection);
const resetForm = document.getElementById("reset-form");
const resetError = document.getElementById("reset-error");

function showPasswordReset() {
    loginForm.reset();
    registerForm.reset();
    document.getElementById("login-section").hidden = true;
    document.getElementById("register-section").hidden = true;
    document.getElementById("preview-note").hidden = true;
    resetSection.hidden = false;
    resetForm.elements.newPassword.focus();
}

resetForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (loginPending) return;
    resetError.textContent = "";
    const fields = Object.fromEntries(new FormData(resetForm));
    if (!fields.newPassword.trim() || fields.newPassword !== fields.confirmPassword) {
        resetError.textContent = "請確認新密碼並輸入兩次相同的內容，不可全為空白。";
        return;
    }
    if (!window.confirm("確定使用這組新密碼登入 MiniClass 嗎？")) return;
    loginPending = true;
    const submit = resetForm.querySelector('button[type="submit"]');
    submit.disabled = true;
    const result = await authRequest("password", fields);
    loginPending = submit.disabled = false;
    if (!result.success) {
        resetError.textContent = result.message;
        return;
    }
    resetForm.reset();
    authChanges?.postMessage("login");
    window.location.replace("index.html");
});

document.getElementById("reset-exit").addEventListener("click", async () => {
    if (loginPending || !window.confirm("登出後臨時密碼無法再次使用，需請管理員重新核發。確定登出嗎？")) return;
    loginPending = true;
    const result = await authRequest("logout", {});
    loginPending = false;
    if (!result.success) return resetError.textContent = result.message;
    resetForm.reset();
    authChanges?.postMessage("logout");
    window.location.replace("login.html");
});

async function redirectLoggedInUser() {
    const result = await authRequest("me");
    if (loginPending || registerButton.disabled) return;
    if (result.mustChangePassword) {
        showPasswordReset();
    } else if (result.success && result.user) {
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
        if (result.mustChangePassword) {
            showPasswordReset();
        } else if (result.success) {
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
    updateRegistrationFields();
    showAuthSection(false);
    loginEmail.focus();
});

function updateRegistrationFields() {
    const student = registerRole.value === "student";
    studentGroup.hidden = !student;
    studentNumber.disabled = !student;
    studentNumber.required = student;
    if (!student) studentNumber.value = "";
    registerButton.textContent = student ? "送出註冊申請" : "註冊";
    const teacher = registerRole.value === "teacher";
    document.getElementById("teacher-invite-group").hidden = !teacher;
    inviteCode.disabled = !teacher;
    inviteCode.required = teacher;
    if (!teacher) inviteCode.value = "";
}

registerRole.addEventListener("change", updateRegistrationFields);
window.addEventListener("pageshow", updateRegistrationFields);

registerForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (registerButton.disabled) return;
    registerError.textContent = "";
    const fields = registerForm.elements;
    fields.name.value = fields.name.value.trim();
    fields.email.value = fields.email.value.trim();
    studentNumber.value = studentNumber.value.trim();
    if (!registerForm.reportValidity()) return;
    if (fields.password.value !== fields.confirmPassword.value) {
        registerError.textContent = "兩次輸入的密碼不一致。";
        fields.confirmPassword.focus();
        return;
    }

    if (registerRole.value === "student") {
        if (!/^[a-z0-9][a-z0-9-]{0,31}$/i.test(studentNumber.value)) {
            registerError.textContent = "學號限英數字，可含連字號，並以英數字開頭。";
            studentNumber.focus();
            return;
        }
        studentNumber.value = studentNumber.value.toUpperCase();
        if (!window.confirm("確認送出學生註冊申請？\n姓名　" + fields.name.value +
            "\n學號　" + studentNumber.value + "\nEmail　" + fields.email.value +
            "\n核准後才能登入，請確認資料正確。")) return;
    }
    registerButton.disabled = true;
    registerButton.textContent = "送出中…";
    try {
        const result = await register(Object.fromEntries(new FormData(registerForm)));
        if (!result.success) {
            registerError.textContent = result.message;
            return;
        }
        registerForm.reset();
        showAuthSection(false);
        loginEmail.value = result.user.email;
        if (result.reviewStatus === "pending") {
            loginStatus.textContent = "申請已送出，請向管理員確認審核進度。核准後即可使用剛設定的密碼登入。";
        } else {
            loginStatus.textContent = "註冊成功！請輸入密碼登入。";
            loginPassword.focus();
        }
    } finally {
        registerButton.disabled = false;
        updateRegistrationFields();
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
const reason = new URLSearchParams(window.location.search).get("reason");
if (Object.hasOwn(reasonMessages, reason)) {
    loginError.textContent = reasonMessages[reason];
    history.replaceState(null, "", "login.html");
}
window.addEventListener("pagehide", () => resetForm.reset());
window.addEventListener("pageshow", redirectLoggedInUser);
