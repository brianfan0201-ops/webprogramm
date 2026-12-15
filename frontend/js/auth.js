"use strict";

// 僅供前端展示：JSON、sessionStorage 與 hidden 都不是正式的權限驗證。
const CURRENT_USER_KEY = "currentUser";

function hasValidUserFields(user) {
    if (user === null || typeof user !== "object" || Array.isArray(user)) {
        return false;
    }

    const fields = ["id", "name", "email"];
    for (const field of fields) {
        if (typeof user[field] !== "string" || user[field].trim() === "") {
            return false;
        }
    }

    return user.role === "teacher" || user.role === "student";
}

// 未來改接 POST /api/auth/login 時，保留 { success, user, message } 的回傳介面。
async function login(email, password) {
    let users;
    try {
        const response = await fetch("data/users.json", { cache: "no-store" });
        if (!response.ok) {
            throw new Error("無法讀取測試帳號");
        }

        users = await response.json();
        if (!Array.isArray(users)) {
            throw new Error("帳號資料必須是陣列");
        }
        for (const user of users) {
            if (!hasValidUserFields(user) || typeof user.password !== "string") {
                throw new Error("帳號資料格式錯誤");
            }
        }
    } catch (error) {
        return { success: false, message: "無法讀取測試帳號，請確認本機 HTTP Server 與帳號資料檔案後再試。" };
    }

    const normalizedEmail = email.trim().toLowerCase();
    for (const user of users) {
        if (user.email.toLowerCase() === normalizedEmail && user.password === password) {
            // 明確挑選四個欄位，絕不將密碼複製到登入狀態。
            const currentUser = {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            };

            try {
                sessionStorage.setItem(CURRENT_USER_KEY, JSON.stringify(currentUser));
            } catch (error) {
                return { success: false, message: "無法儲存登入狀態，請確認瀏覽器允許此網站使用工作階段儲存空間。" };
            }
            return { success: true, user: currentUser };
        }
    }

    return { success: false, message: "Email 或密碼錯誤，請重新輸入。" };
}

function getCurrentUser() {
    try {
        const storedUser = sessionStorage.getItem(CURRENT_USER_KEY);
        if (storedUser === null) {
            return null;
        }

        const user = JSON.parse(storedUser);
        // 拒絕缺漏、無效身分或多餘欄位（例如密碼）的登入資料。
        if (hasValidUserFields(user) && Object.keys(user).length === 4) {
            return user;
        }
    } catch (error) {
        // JSON 損壞或儲存空間不可用時，視為未登入。
    }

    try {
        sessionStorage.removeItem(CURRENT_USER_KEY);
    } catch (error) {
        // 儲存空間遭封鎖時仍回傳 null，讓頁面停止初始化。
    }
    return null;
}

function isLoggedIn() {
    return getCurrentUser() !== null;
}

function requireLogin() {
    const user = getCurrentUser();
    if (user === null) {
        document.body.hidden = true;
        window.location.replace("login.html");
        return null;
    }
    return user;
}

function logout() {
    // 只移除此專案的登入資料，保留其他 Session 資料。
    sessionStorage.removeItem(CURRENT_USER_KEY);
    document.body.hidden = true;
    window.location.replace("login.html");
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
