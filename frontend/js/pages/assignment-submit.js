"use strict";

// 以檔名建立附件連結，可預覽的檔案另開分頁顯示。
function makeAssignmentFileLink(file) {
    const link = document.createElement("a");
    link.href = assignmentFilePreviewUrl(file);
    link.textContent = file.filename;
    if (link.href.includes("preview=1")) {
        link.target = "_blank";
        link.rel = "noopener";
        link.title = "在新分頁預覽";
    }
    return link;
}

// 清空清單再逐一加入附件連結，依檔案數量切換提示。
function renderFileLinks(list, files, emptyMessage) {
    list.replaceChildren();
    if (!files) files = [];
    for (const file of files) {
        const item = document.createElement("li");
        item.className = "attachment-item";
        item.append(makeAssignmentFileLink(file));
        list.append(item);
    }
    if (emptyMessage) emptyMessage.hidden = files.length > 0;
}

// 將作業與學生識別碼編入查詢參數，產生教師查看個人紀錄的網址。
function teacherStudentDetailUrl(assignmentId, studentId) {
    return "submit.html?id=" + encodeURIComponent(assignmentId) +
        "&studentId=" + encodeURIComponent(studentId);
}

// 逐列呈現學生的繳交狀態、時間與次數，附上個人紀錄連結。
function renderTeacherSubmissions(students, assignmentId) {
    if (!students) students = [];
    const body = document.getElementById("teacher-submission-list");
    body.replaceChildren();
    document.getElementById("teacher-submissions-empty").hidden = students.length > 0;
    document.querySelector("#teacher-submissions .table-wrap").hidden = students.length === 0;
    for (const student of students) {
        const row = document.createElement("tr");
        const number = document.createElement("td");
        number.textContent = student.studentNumber || "—";
        const name = document.createElement("td");
        const detailUrl = teacherStudentDetailUrl(assignmentId, student.id);
        const nameLink = document.createElement("a");
        nameLink.href = detailUrl;
        nameLink.textContent = student.name;
        name.append(nameLink);
        const status = document.createElement("td");
        status.textContent = student.submitted ? "已繳交" : "未繳交";
        const time = document.createElement("td");
        time.textContent = student.submittedAt
            ? new Date(student.submittedAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
            : "尚無正式繳交紀錄";
        const attempts = document.createElement("td");
        attempts.textContent = String(student.submissionCount || 0);
        const action = document.createElement("td");
        const detailLink = document.createElement("a");
        detailLink.href = detailUrl;
        detailLink.textContent = "查看作業";
        action.append(detailLink);
        row.append(number, name, status, time, attempts, action);
        body.append(row);
    }
}

// 逐次列出學生的正式繳交內容，並附上各次關聯的草稿快照。
function renderTeacherStudentHistory(result) {
    const heading = document.getElementById("teacher-student-detail-title");
    const empty = document.getElementById("teacher-student-detail-empty");
    const history = document.getElementById("teacher-student-history");
    const student = result.student;
    const studentLabel = student.studentNumber
        ? student.name + "（" + student.studentNumber + "）"
        : student.name;
    heading.textContent = studentLabel + "－" + result.assignment.title + "（" +
        result.submissionCount + " 次正式繳交）";
    empty.hidden = result.submissions.length > 0;
    empty.textContent = "尚無正式繳交紀錄；已儲存草稿不列入正式提交。";
    history.replaceChildren();
    for (const submission of result.submissions) {
        const record = document.createElement("article");
        record.className = "submission-history-record";
        const title = document.createElement("h3");
        title.textContent = "第 " + submission.attemptNumber + " 次正式繳交";
        const time = document.createElement("p");
        time.textContent = "正式繳交時間：" + new Date(submission.submittedAt).toLocaleString(
            "zh-TW", { timeZone: "Asia/Taipei" }
        );
        record.append(title, time);
        appendSubmissionContent(record, "正式繳交內容", submission.text, submission.files);
        if (submission.draftSnapshot) {
            appendSubmissionContent(
                record,
                "關聯草稿（非正式提交）",
                submission.draftSnapshot.text,
                submission.draftSnapshot.files
            );
        }
        history.append(record);
    }
}

// 統計未繳交人數並列出學號和姓名，無人缺交時顯示提示。
function renderTeacherPendingStudents(students) {
    if (!students) students = [];
    const section = document.getElementById("teacher-pending-students");
    const heading = document.getElementById("teacher-pending-students-title");
    const empty = document.getElementById("teacher-pending-students-empty");
    const list = document.getElementById("teacher-pending-students-list");
    section.hidden = false;
    heading.textContent = "未繳交學生（" + students.length + "）";
    empty.hidden = students.length > 0;
    list.hidden = students.length === 0;
    list.replaceChildren();
    for (const student of students) {
        const item = document.createElement("li");
        item.className = "attachment-item";
        item.textContent = student.studentNumber
            ? student.studentNumber + " · " + student.name
            : student.name;
        list.append(item);
    }
}

// 將說明、附件連結與上傳時間組成內容區塊，加入指定容器。
function appendSubmissionContent(container, title, text, files) {
    if (!files) files = [];
    const section = document.createElement("section");
    const heading = document.createElement("h4");
    heading.textContent = title;
    const description = document.createElement("p");
    description.textContent = text || "未附說明。";
    const list = document.createElement("ul");
    list.className = "attachment-list";
    for (const file of files) {
        const item = document.createElement("li");
        item.className = "attachment-item";
        item.append(makeAssignmentFileLink(file));
        if (file.uploadedAt) {
            const uploaded = document.createElement("small");
            uploaded.textContent = " 上傳：" + new Date(file.uploadedAt).toLocaleString("zh-TW", {
                timeZone: "Asia/Taipei"
            });
            item.append(uploaded);
        }
        list.append(item);
    }
    section.append(heading, description, list);
    container.append(section);
}

// 載入作業與附件，依角色和網址顯示教師查詢畫面或學生繳交表單。
async function initializeAssignmentSubmitPage() {
    const user = await loadProtectedUser();
    if (!user) return;
    displayCurrentUser(user);
    const logoutButton = document.getElementById("logout-btn");
    logoutButton.disabled = false;
    logoutButton.onclick = logout;

    const assignmentId = new URLSearchParams(window.location.search).get("id");
    const studentId = new URLSearchParams(window.location.search).get("studentId");
    const error = document.getElementById("submission-error");
    const teacherError = document.getElementById("teacher-view-error");
    if (!assignmentId) {
        if (user.role === "teacher") {
            teacherError.textContent = "缺少作業 ID。";
            teacherError.hidden = false;
        } else {
            error.textContent = "缺少作業 ID。";
        }
        document.body.hidden = false;
        return;
    }

    try {
        const assignment = await getAssignment(assignmentId);
        const dueAt = new Date(assignment.dueAt);
        const courseUrl = "course.html?id=" + encodeURIComponent(assignment.courseId);
        document.querySelector(".page-header h1").textContent = assignment.title;
        document.getElementById("assignment-description").textContent = assignment.description;
        document.getElementById("assignment-deadline").textContent =
            "繳交截止：" + dueAt.toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
        document.getElementById("assignment-back-link").href =
            "assignment.html?courseId=" + encodeURIComponent(assignment.courseId);
        document.getElementById("assignment-nav-link").href = courseUrl;
        renderFileLinks(
            document.getElementById("assignment-attachments"),
            assignment.attachments,
            document.getElementById("assignment-attachments-empty")
        );

        if (user.role === "teacher") {
            document.getElementById("student-submission-panel").hidden = true;
            if (studentId) {
                document.getElementById("teacher-submissions").hidden = true;
                document.getElementById("teacher-student-detail").hidden = false;
                document.getElementById("teacher-student-back-link").href =
                    "submit.html?id=" + encodeURIComponent(assignmentId);
                const result = await getTeacherStudentSubmissions(assignmentId, studentId);
                renderTeacherStudentHistory(result);
            } else {
                document.getElementById("teacher-submissions").hidden = false;
                const result = await getAssignmentSubmissions(assignmentId);
                renderTeacherSubmissions(result.students, assignmentId);
                renderTeacherPendingStudents(result.notSubmitted);
            }
        } else {
            const form = document.getElementById("submission-form");
            const submissionStatus = document.getElementById("submission-status");
            const previous = document.getElementById("previous-submission");
            const draftSection = document.getElementById("draft-submission");
            const textInput = form.elements.draftText;
            const fileInput = form.elements.submissionFile;
            const formalTextInput = form.elements.formalSubmissionText;
            const formalFileInput = form.elements.formalSubmissionFile;
            const saveDraftButton = document.getElementById("save-draft-btn");
            const submitButton = document.getElementById("submit-assignment-btn");
            let stagedFormalFiles = new Map();
            let pendingFormalFileIds = [];
            let requestId = null;
            let loadedFormalDraft = false;

            // 更換正式附件時清除已上傳檔案對照表，重設本次請求識別碼。
            formalFileInput.addEventListener("change", () => {
                stagedFormalFiles = new Map();
                requestId = null;
            });
            // 修改正式說明時重設請求識別碼，讓新內容可另行提交。
            formalTextInput.addEventListener("input", () => {
                requestId = null;
            });

            // 重讀草稿、待提交附件和繳交歷程，僅首次載入時回填正式說明。
            async function refreshOwnSubmission() {
                const result = await getAssignmentSubmissions(assignmentId);
                let submissions = result.submissions;
                if (!submissions) submissions = [];

                const draft = result.draft;
                let draftFiles = [];
                let draftText = "";
                if (draft && draft.files) draftFiles = draft.files;
                if (draft && draft.text) draftText = draft.text;

                let pendingFormalFiles = result.pendingFiles;
                if (!pendingFormalFiles) pendingFormalFiles = [];
                pendingFormalFileIds = [];
                for (const file of pendingFormalFiles) pendingFormalFileIds.push(file.id);

                if (!loadedFormalDraft) {
                    let formalText = "";
                    if (result.formalDraft && result.formalDraft.text) formalText = result.formalDraft.text;
                    formalTextInput.value = formalText;
                    loadedFormalDraft = true;
                }

                textInput.value = draftText;
                draftSection.hidden = draftFiles.length === 0 && !draftText;
                document.getElementById("draft-submission-text").textContent = draftText || "未附草稿文字內容。";
                const draftList = document.getElementById("draft-submission-files");
                draftList.replaceChildren();
                for (const file of draftFiles) {
                    const item = document.createElement("li");
                    item.className = "attachment-item";
                    item.append(makeAssignmentFileLink(file));
                    const meta = document.createElement("span");
                    meta.textContent = "草稿；上傳：" + (file.uploadedAt
                        ? new Date(file.uploadedAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
                        : "時間不明");
                    item.append(meta);
                    const remove = document.createElement("button");
                    remove.type = "button";
                    remove.className = "btn btn-danger";
                    remove.textContent = "刪除草稿";
                    // 停用按鈕後刪除指定草稿附件，成功再刷新個人繳交資料。
                    remove.onclick = async () => {
                        remove.disabled = true;
                        try {
                            await deleteSubmissionDraftFile(assignmentId, file.id);
                            await refreshOwnSubmission();
                        } catch (deleteError) {
                            error.textContent = deleteError.message;
                            remove.disabled = false;
                        }
                    };
                    item.append(remove);
                    draftList.append(item);
                }

                const pendingFileSection = document.getElementById("pending-formal-files");
                const pendingFileList = document.getElementById("pending-formal-file-list");
                pendingFileSection.hidden = pendingFormalFiles.length === 0;
                pendingFileList.replaceChildren();
                for (const file of pendingFormalFiles) {
                    const item = document.createElement("li");
                    item.className = "attachment-item";
                    item.append(makeAssignmentFileLink(file));
                    const remove = document.createElement("button");
                    remove.type = "button";
                    remove.className = "btn btn-danger";
                    remove.textContent = "移除正式附件";
                    remove.disabled = dueAt <= new Date();
                    // 依檔案識別碼移除待提交附件，完成後重新載入檔案清單。
                    remove.onclick = async () => {
                        remove.disabled = true;
                        error.textContent = "";
                        try {
                            await deletePendingSubmissionFile(assignmentId, file.id);
                            await refreshOwnSubmission();
                        } catch (deleteError) {
                            error.textContent = deleteError.message;
                            remove.disabled = false;
                        }
                    };
                    item.append(remove);
                    pendingFileList.append(item);
                }

                const submissionsList = document.getElementById("previous-submissions-list");
                submissionsList.replaceChildren();
                for (const submission of submissions) {
                    const record = document.createElement("article");
                    const submittedAt = document.createElement("p");
                    submittedAt.textContent = "正式繳交時間：" + new Date(submission.submittedAt).toLocaleString(
                        "zh-TW", { timeZone: "Asia/Taipei" }
                    );
                    record.append(submittedAt);
                    appendSubmissionContent(record, "正式繳交", submission.text, submission.files);
                    if (submission.draftSnapshot) {
                        appendSubmissionContent(
                            record,
                            "該次提交關聯的草稿",
                            submission.draftSnapshot.text,
                            submission.draftSnapshot.files
                        );
                    }
                    const deleteButton = document.createElement("button");
                    deleteButton.type = "button";
                    deleteButton.className = "btn btn-danger";
                    deleteButton.textContent = "刪除此筆繳交紀錄";
                    deleteButton.hidden = dueAt <= new Date();
                    // 確認後刪除指定的正式繳交紀錄，再刷新歷程與草稿。
                    deleteButton.onclick = async () => {
                        if (!window.confirm("確定要刪除此筆正式繳交紀錄嗎？")) return;
                        deleteButton.disabled = true;
                        error.textContent = "";
                        try {
                            await deleteOwnSubmission(assignmentId, submission.submissionId);
                            await refreshOwnSubmission();
                        } catch (deleteError) {
                            error.textContent = deleteError.message;
                            deleteButton.disabled = false;
                        }
                    };
                    record.append(deleteButton);
                    submissionsList.append(record);
                }
                previous.hidden = submissions.length === 0;
                const latest = submissions[0];
                if (latest && latest.submittedAt) {
                    const time = new Date(latest.submittedAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" });
                    submissionStatus.textContent = "最近正式繳交：" + time;
                } else if (draftFiles.length > 0 || draftText) {
                    submissionStatus.textContent = "草稿已儲存。";
                } else {
                    submissionStatus.textContent = "";
                }
            }

            await refreshOwnSubmission();
            if (dueAt <= new Date()) {
                textInput.disabled = fileInput.disabled = formalTextInput.disabled =
                    formalFileInput.disabled = submitButton.disabled = true;
                saveDraftButton.disabled = true;
                // 作業截止後逐一停用草稿附件的刪除按鈕。
                document.querySelectorAll("#draft-submission-files button").forEach(button => {
                    button.disabled = true;
                });
                if (submissionStatus.textContent) submissionStatus.textContent += "；";
                submissionStatus.textContent += "已截止，無法再繳交。";
            }

            // 先儲存草稿文字，再逐一上傳附件並重新載入草稿。
            saveDraftButton.onclick = async () => {
                saveDraftButton.disabled = true;
                const files = Array.from(fileInput.files);
                error.textContent = "";
                try {
                    await saveSubmissionDraft(assignmentId, textInput.value);
                    for (const file of files) await uploadSubmissionFile(assignmentId, file);
                    fileInput.value = "";
                    await refreshOwnSubmission();
                    submissionStatus.textContent = "草稿已儲存。";
                } catch (submitError) {
                    error.textContent = submitError.message;
                } finally {
                    saveDraftButton.disabled = dueAt <= new Date();
                }
            };

            // 暫存正式說明並上傳附件，合併檔案後以同一請求識別碼避免重複繳交。
            submitButton.onclick = async () => {
                if (!window.confirm("確定要正式繳交目前的正式內容，並關聯目前已儲存的草稿嗎？")) return;
                submitButton.disabled = true;
                saveDraftButton.disabled = true;
                error.textContent = "";
                try {
                    if (!requestId) requestId = crypto.randomUUID();
                    await saveFormalSubmissionDraft(assignmentId, formalTextInput.value);
                    for (const file of Array.from(formalFileInput.files)) {
                        if (!stagedFormalFiles.has(file)) {
                            const uploaded = await uploadFormalSubmissionFile(assignmentId, file);
                            stagedFormalFiles.set(file, uploaded.id);
                        }
                    }
                    // 合併暫存與新上傳的附件，同一個識別碼只送一次。
                    const fileIds = new Set(pendingFormalFileIds);
                    for (const id of stagedFormalFiles.values()) fileIds.add(id);
                    const submission = await submitAssignmentDrafts(assignmentId, {
                        text: formalTextInput.value,
                        fileIds: Array.from(fileIds),
                        requestId
                    });
                    formalTextInput.value = "";
                    formalFileInput.value = "";
                    stagedFormalFiles = new Map();
                    pendingFormalFileIds = [];
                    requestId = null;
                    await refreshOwnSubmission();
                    submissionStatus.textContent = "正式繳交成功：" + new Date(submission.submittedAt).toLocaleString("zh-TW", {
                        timeZone: "Asia/Taipei"
                    });
                } catch (submitError) {
                    error.textContent = submitError.message;
                } finally {
                    submitButton.disabled = dueAt <= new Date();
                    saveDraftButton.disabled = dueAt <= new Date();
                }
            };
        }
    } catch (loadError) {
        if (user.role === "teacher") {
            teacherError.textContent = loadError.message;
            teacherError.hidden = false;
        } else {
            error.textContent = loadError.message;
        }
    }
    document.body.hidden = false;
}

window.addEventListener("pageshow", initializeAssignmentSubmitPage);
