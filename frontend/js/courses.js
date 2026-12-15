"use strict";

const COURSE_STORAGE_KEY = "miniClass.courses.v1";

// JSON 只提供初始資料。空陣列表示課程都已刪除，不可再載入範例。
async function initializeCourses() {
    if (localStorage.getItem(COURSE_STORAGE_KEY) !== null) {
        return;
    }

    let courses;
    try {
        const response = await fetch("data/courses.json");
        if (!response.ok) {
            throw new Error();
        }
        courses = await response.json();
        validateCourses(courses);
    } catch {
        throw new Error("無法載入課程，請確認本機伺服器與 courses.json 後重新整理。");
    }

    // 等待請求期間，其他分頁可能已建立資料。
    if (localStorage.getItem(COURSE_STORAGE_KEY) === null) {
        saveCourses(courses);
    }
}

function validateCourses(courses) {
    if (!Array.isArray(courses)) {
        throw new Error("課程資料格式錯誤。");
    }
    const ids = new Set();
    const codes = new Set();
    const numbers = new Set();
    for (const course of courses) {
        for (const key of ["id", "number", "code", "name", "description", "teacherId", "teacherName"]) {
            if (typeof course[key] !== "string" || !course[key].trim()) {
                throw new Error("課程資料缺少必要欄位。");
            }
        }
        if (ids.has(course.id) || codes.has(course.code) || numbers.has(course.number)) {
            throw new Error("課程識別碼、加入代碼或課號重複。");
        }
        ids.add(course.id);
        codes.add(course.code);
        numbers.add(course.number);

        if (!Array.isArray(course.students)) {
            throw new Error("課程成員格式錯誤。");
        }
        const studentIds = new Set();
        for (const student of course.students) {
            if (!student.id || !student.name || !student.email || studentIds.has(student.id)) {
                throw new Error("課程成員資料缺漏或重複。");
            }
            studentIds.add(student.id);
        }
    }
}

// 每次操作都讀取最新資料，避免切換帳號後用舊名單覆蓋新成員。
function readCourses() {
    try {
        const courses = JSON.parse(localStorage.getItem(COURSE_STORAGE_KEY));
        validateCourses(courses);
        return courses;
    } catch {
        throw new Error("無法讀取本機課程資料，請檢查瀏覽器儲存空間後重新整理。");
    }
}

function saveCourses(courses) {
    validateCourses(courses);
    try {
        localStorage.setItem(COURSE_STORAGE_KEY, JSON.stringify(courses));
    } catch {
        throw new Error("無法儲存課程，請確認瀏覽器允許使用本機儲存空間。");
    }
}

// 身分與課程歸屬分開檢查。正式版本需由後端驗證。
function canViewCourse(course, user) {
    if (user.role === "teacher") {
        return course.teacherId === user.id;
    }
    return user.role === "student" && course.students.some(student => student.id === user.id);
}

function findMyCourse(courses, id, user) {
    const course = courses.find(item => item.id === id);
    if (!course || !canViewCourse(course, user)) {
        throw new Error("找不到這門課程，或你沒有查看權限。");
    }
    return course;
}

function requireCourseRole(role) {
    const user = requireLogin();
    if (!user || user.role !== role) {
        throw new Error("目前的帳號無法執行此操作。");
    }
    return user;
}

function validateCourseText(name, description) {
    if (!name.trim() || !description.trim()) {
        throw new Error("請輸入課程名稱與描述，不能只填空白。");
    }
    if (name.length > 100 || description.length > 1000) {
        throw new Error("課程名稱最多 100 字，描述最多 1000 字。");
    }
}

function createCourse(name, description) {
    const teacher = requireCourseRole("teacher");
    validateCourseText(name, description);
    const courses = readCourses();

    // 課號可公開搜尋，加入代碼只在教師端提供，網址使用獨立的 ID。
    let number = 401;
    while (courses.some(course => course.number === "CS" + number)) {
        number++;
    }
    let code;
    do {
        code = Math.random().toString(36).slice(2, 8).toUpperCase();
    } while (code.length !== 6 || courses.some(course => course.code === code));

    const course = {
        id: "course-" + crypto.randomUUID(),
        number: "CS" + number,
        name: name.trim(),
        description: description.trim(),
        code: code,
        teacherId: teacher.id,
        teacherName: teacher.name,
        students: []
    };
    courses.unshift(course);
    saveCourses(courses);
    return course;
}

function joinCourse(input) {
    const student = requireCourseRole("student");
    const courses = readCourses();
    const code = input.trim().toUpperCase();
    const course = courses.find(item => item.code === code);
    if (!course) {
        throw new Error("找不到這個課程代碼，請向授課教師確認。");
    }
    if (canViewCourse(course, student)) {
        throw new Error("你已加入「" + course.name + "」，不需要重複加入。");
    }
    course.students.push({ id: student.id, name: student.name, email: student.email });
    saveCourses(courses);
    return course;
}

function updateCourse(id, name, description) {
    const teacher = requireCourseRole("teacher");
    const courses = readCourses();
    const course = findMyCourse(courses, id, teacher);
    validateCourseText(name, description);
    course.name = name.trim();
    course.description = description.trim();
    saveCourses(courses);
    return course;
}

function deleteCourse(id) {
    const teacher = requireCourseRole("teacher");
    const courses = readCourses();
    findMyCourse(courses, id, teacher);
    saveCourses(courses.filter(course => course.id !== id));
}
