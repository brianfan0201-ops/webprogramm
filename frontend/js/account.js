// 只載入固定的介面結構。帳號資料一律用 textContent 或 value 顯示。
const dialog = document.createElement("dialog");
dialog.id = "account-dialog";
dialog.setAttribute("aria-labelledby", "account-title");
dialog.innerHTML = `
    <header class="account-heading">
        <h2 id="account-title">個人帳號</h2>
        <button class="btn btn-secondary" type="button" id="account-close">關閉</button>
    </header>
    <section id="account-summary">
        <dl>
            <dt>姓名</dt><dd id="profile-name" data-field="user-name"></dd>
            <dt>身分</dt><dd id="profile-role"></dd>
            <dt id="profile-number-label" hidden>學號</dt><dd id="profile-number" hidden></dd>
            <dt>Email</dt><dd id="profile-email"></dd>
            <dt>使用者 ID</dt><dd id="profile-id"></dd>
            <dt>建立日期</dt><dd id="profile-date"></dd>
        </dl>
        <div class="account-actions">
            <button type="button" class="btn btn-primary" id="edit-name">修改姓名</button>
            <button type="button" class="btn btn-secondary" id="edit-password">修改密碼</button>
        </div>
    </section>
    <form id="account-name-form" method="dialog" hidden>
        <div class="form-group">
            <label class="form-label" for="account-name">新姓名</label>
            <input class="form-control" id="account-name" name="name" autocomplete="name" maxlength="50" required>
            <p>姓名會同步顯示在課程和班級名單中。</p>
        </div>
        <div class="account-actions">
            <button class="btn btn-primary" type="submit">儲存姓名</button>
            <button class="btn btn-secondary" type="button">取消</button>
        </div>
    </form>
    <form id="account-password-form" method="dialog" hidden>
        <input type="text" autocomplete="username" id="account-username" hidden readonly>
        <div class="form-group">
            <label class="form-label" for="current-password">目前密碼</label>
            <input class="form-control" type="password" id="current-password" name="currentPassword"
                autocomplete="current-password" maxlength="128" required>
        </div>
        <div class="form-group">
            <label class="form-label" for="new-password">新密碼</label>
            <input class="form-control" type="password" id="new-password" name="newPassword"
                autocomplete="new-password" minlength="8" maxlength="128" required>
            <p>請輸入 8 至 128 個字元，並使用與目前不同的密碼。</p>
        </div>
        <div class="form-group">
            <label class="form-label" for="confirm-new-password">確認新密碼</label>
            <input class="form-control" type="password" id="confirm-new-password" name="confirmPassword"
                autocomplete="new-password" minlength="8" maxlength="128" required>
            <p>修改後此瀏覽器會保持登入，其他裝置需要重新登入。</p>
        </div>
        <div class="account-actions">
            <button class="btn btn-primary" type="submit">儲存密碼</button>
            <button class="btn btn-secondary" type="button">取消</button>
        </div>
    </form>
    <p id="account-error" class="form-error" role="alert"></p>
    <p id="account-status" role="status"></p>
`;
document.body.append(dialog);

const title = dialog.querySelector("#account-title");
const summary = dialog.querySelector("#account-summary");
const nameForm = dialog.querySelector("#account-name-form");
const passwordForm = dialog.querySelector("#account-password-form");
const editName = dialog.querySelector("#edit-name");
const editPassword = dialog.querySelector("#edit-password");
const closeButton = dialog.querySelector("#account-close");
const error = dialog.querySelector("#account-error");
const status = dialog.querySelector("#account-status");
let saving = false;

// 重設表單與提示，依指定表單切換帳號摘要、改名或改密碼畫面。
function showPanel(form) {
    nameForm.reset();
    passwordForm.reset();
    error.textContent = status.textContent = "";
    summary.hidden = Boolean(form);
    nameForm.hidden = form !== nameForm;
    passwordForm.hidden = form !== passwordForm;
    if (form === nameForm) title.textContent = "修改姓名";
    else if (form === passwordForm) title.textContent = "修改密碼";
    else title.textContent = "個人帳號";
    dialog.scrollTop = 0;
}

// 將帳號資料填入摘要，依角色顯示對應編號並開啟視窗。
export function openAccount(user) {
    showPanel();
    dialog.querySelector("#profile-name").textContent = user.name;
    dialog.querySelector("#profile-email").textContent = user.email;
    dialog.querySelector("#profile-id").textContent = user.id;
    dialog.querySelector("#profile-role").textContent = user.role === "teacher" ? "教師" : "學生";
    const number = dialog.querySelector("#profile-number");
    const label = dialog.querySelector("#profile-number-label");
    number.textContent = user.staffNumber || user.studentNumber || "";
    label.textContent = user.role === "teacher" ? "教職員編號" : "學號";
    label.hidden = number.hidden = !number.textContent;
    let date = "無紀錄";
    if (user.createdAt) {
        date = new Date(user.createdAt).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" });
    }
    if (user.createdAtEstimated) date += "（推估）";
    dialog.querySelector("#profile-date").textContent = date;
    if (!dialog.open) dialog.showModal();
}

// 切到改名表單，填入並選取目前姓名以便修改。
editName.addEventListener("click", () => {
    showPanel(nameForm);
    nameForm.elements.name.value = getCurrentUser().name;
    nameForm.elements.name.select();
});
// 切到改密碼表單，填入帳號信箱並聚焦目前密碼欄位。
editPassword.addEventListener("click", () => {
    showPanel(passwordForm);
    dialog.querySelector("#account-username").value = getCurrentUser().email;
    passwordForm.elements.currentPassword.focus();
});

for (const form of [nameForm, passwordForm]) {
    // 取消編輯時回到帳號摘要，將焦點移回對應的編輯按鈕。
    form.querySelector('button[type="button"]').addEventListener("click", () => {
        showPanel();
        if (form === nameForm) editName.focus();
        else editPassword.focus();
    });
}
// 點擊關閉按鈕時呼叫對話框的關閉方法。
closeButton.addEventListener("click", () => dialog.close());
// 若資料仍在儲存就阻止取消事件關閉視窗。
dialog.addEventListener("cancel", event => {
    if (saving) event.preventDefault();
});
// 視窗關閉後重設表單，讓下次開啟時顯示帳號摘要。
dialog.addEventListener("close", () => showPanel());
// 離開頁面時清空密碼表單並關閉帳號視窗。
window.addEventListener("pagehide", () => {
    passwordForm.reset();
    dialog.close();
});

// 暫停表單操作並送出帳號修改，依回應更新資料或顯示錯誤。
async function save(action, data) {
    saving = true;
    for (const control of dialog.querySelectorAll("input, button")) control.disabled = true;
    status.textContent = "儲存中…";
    try {
        const result = await authRequest(action, data);
        status.textContent = "";
        if (!result.success) {
            error.textContent = result.message;
            return;
        }
        if (result.user) {
            updateProfile(result.user);
            notifyAuthChange("profile");
        }
        openAccount(getCurrentUser());
        status.textContent = action === "name" ? "姓名已更新。" : "密碼已更新，其他裝置已登出。";
    } finally {
        saving = false;
        for (const control of dialog.querySelectorAll("input, button")) control.disabled = false;
        if (!summary.hidden) closeButton.focus();
    }
}

// 排除空白或未變更的姓名，確認新舊姓名後送出修改。
nameForm.addEventListener("submit", event => {
    event.preventDefault();
    if (saving) return;
    error.textContent = "";
    const name = nameForm.elements.name.value.trim();
    const previous = getCurrentUser().name;
    if (!name || name === previous) {
        error.textContent = name ? "姓名尚未變更。" : "姓名不能全為空白。";
        return;
    }
    if (window.confirm("確定要將姓名從「" + previous + "」改為「" + name + "」嗎？")) {
        return save("name", { name });
    }
});

// 檢查新密碼非空白、兩次相同且不同於舊密碼，確認後送出。
passwordForm.addEventListener("submit", event => {
    event.preventDefault();
    if (saving) return;
    error.textContent = "";
    const fields = readFormFields(passwordForm);
    if (!fields.newPassword.trim()) {
        error.textContent = "新密碼不能全為空白。";
    } else if (fields.newPassword !== fields.confirmPassword) {
        error.textContent = "兩次輸入的新密碼不一致。";
        passwordForm.elements.confirmPassword.focus();
    } else if (fields.currentPassword === fields.newPassword) {
        error.textContent = "新密碼不能與目前密碼相同。";
    } else if (window.confirm("確定要修改密碼嗎？此瀏覽器會保持登入，其他裝置將登出。")) {
        return save("password", fields);
    }
});
