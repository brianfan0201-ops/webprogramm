"use strict";

// 驗證登入與教師身分，依網址中的課程設定返回連結及發布表單。
async function initializeAssignmentCreatePage() {
    const user = await loadProtectedUser();
    if (!user) return;
    displayCurrentUser(user);
    document.getElementById("logout-btn").disabled = false;
    document.getElementById("logout-btn").addEventListener("click", logout);

    if (user.role !== "teacher") {
        window.location.replace("index.html#course-list");
        return;
    }

    const courseId = new URLSearchParams(window.location.search).get("courseId");
    const form = document.querySelector(".assignment-form");
    const error = document.getElementById("create-assignment-error");
    const backLinks = [
        document.getElementById("assignment-back-link"),
        document.getElementById("assignment-cancel-link")
    ];
    if (courseId) {
        for (const link of backLinks) link.href = "assignment.html?courseId=" + encodeURIComponent(courseId);
    }
    let createdAssignment = null;
    const uploadedFiles = new Set();
    // 先建立作業再逐一上傳附件，重試時跳過已建立的作業與已上傳檔案。
    form.onsubmit = async event => {
        event.preventDefault();
        if (!courseId) {
            error.textContent = "缺少課程 ID，請從課程詳細頁重新進入。";
            return;
        }
        const title = form.elements.title.value.trim();
        const dueDate = form.elements.dueDate.value;
        const dueTime = form.elements.dueTime.value;
        const description = form.elements.description.value.trim();
        const submitButton = form.querySelector('[type="submit"]');
        submitButton.disabled = true;
        try {
            if (!createdAssignment) {
                createdAssignment = await createAssignment({
                    courseId,
                    title,
                    description,
                    maxScore: form.elements.maxScore.valueAsNumber,
                    dueAt: dueDate + "T" + dueTime + ":00+08:00"
                });
            }
            for (const file of form.elements.attachments.files) {
                if (uploadedFiles.has(file)) continue;
                await uploadAssignmentAttachment(createdAssignment.id, file);
                uploadedFiles.add(file);
            }
            window.location.href = "assignment.html?courseId=" + encodeURIComponent(courseId) +
                "#assignment-" + encodeURIComponent(createdAssignment.id);
        } catch (submitError) {
            if (createdAssignment) {
                error.textContent = "作業已建立，但附件上傳未完成：" + submitError.message + "。請重新送出以重試。";
            } else {
                error.textContent = submitError.message;
            }
            submitButton.disabled = false;
        }
    };
    document.body.hidden = false;
}

window.addEventListener("pageshow", initializeAssignmentCreatePage);
