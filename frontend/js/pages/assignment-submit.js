"use strict";

function formatAssignmentDateTimeInput(value) {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Taipei",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(new Date(value));
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + "-" + values.month + "-" + values.day +
        "T" + values.hour + ":" + values.minute;
}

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

function renderFileLinks(list, files, emptyMessage) {
    list.replaceChildren();
    for (const file of files || []) {
        const item = document.createElement("li");
        item.className = "attachment-item";
        item.append(makeAssignmentFileLink(file));
        list.append(item);
    }
    if (emptyMessage) emptyMessage.hidden = !!files?.length;
}

function teacherStudentDetailUrl(assignmentId, studentId) {
    return "submit.html?id=" + encodeURIComponent(assignmentId) +
        "&studentId=" + encodeURIComponent(studentId);
}

function teacherGradeUrl(courseId, assignmentId, studentId) {
    return "grading.html?courseId=" + encodeURIComponent(courseId) +
        "&assignmentId=" + encodeURIComponent(assignmentId) +
        "&studentId=" + encodeURIComponent(studentId);
}

function renderTeacherSubmissions(students, assignmentId, courseId) {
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
        const actions = document.createElement("div");
        actions.className = "submission-row-actions";
        const detailLink = document.createElement("a");
        detailLink.href = detailUrl;
        detailLink.className = "btn btn-secondary";
        detailLink.textContent = "查看作業";
        actions.append(detailLink);
        if (student.submitted) {
            const gradeLink = document.createElement("a");
            gradeLink.href = teacherGradeUrl(courseId, assignmentId, student.id);
            gradeLink.className = "btn btn-primary";
            gradeLink.textContent = "批改成績";
            actions.append(gradeLink);
        } else {
            const gradeButton = document.createElement("button");
            gradeButton.type = "button";
            gradeButton.className = "btn btn-secondary";
            gradeButton.textContent = "批改成績";
            gradeButton.disabled = true;
            gradeButton.title = "學生尚未正式繳交，無法批改。";
            actions.append(gradeButton);
        }
        action.append(actions);
        row.append(number, name, status, time, attempts, action);
        body.append(row);
    }
}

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
        appendSubmissionContent(record, "正式繳交內容", submission.text, submission.files || []);
        if (submission.draftSnapshot) {
            appendSubmissionContent(
                record,
                "關聯草稿（非正式提交）",
                submission.draftSnapshot.text,
                submission.draftSnapshot.files || []
            );
        }
        history.append(record);
    }
}

function renderTeacherPendingStudents(students) {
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

function renderStudentGrade(result, assignmentId) {
    const row = result.grades.find(item => item.assignment.id === assignmentId);
    if (!row) throw new Error("找不到這份作業的成績資料。");
    const section = document.getElementById("student-grade-details");
    const status = document.getElementById("student-grade-status");
    const score = document.getElementById("student-grade-score");
    const feedbackSection = document.getElementById("student-grade-feedback-section");
    const feedback = document.getElementById("student-grade-feedback");
    section.hidden = false;
    feedbackSection.hidden = false;
    feedback.textContent = "尚無教師評語。";
    if (!row.submittedAt) {
        status.textContent = "繳交狀態：尚未繳交";
        score.textContent = "成績：尚未繳交";
        return;
    }
    if (!row.grade) {
        status.textContent = "繳交狀態：已繳交，尚未批改";
        score.textContent = "成績：尚未批改";
        return;
    }
    status.textContent = "繳交狀態：已批改";
    score.textContent = "成績：" + row.grade.score + " / " + row.assignment.maxScore + " 分";
    if (row.grade.feedback) feedback.textContent = row.grade.feedback;
}

function appendSubmissionContent(container, title, text, files) {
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

function initializeTeacherAssignmentEditor(assignment) {
    const section = document.getElementById("teacher-assignment-editor");
    const editButton = document.getElementById("edit-assignment-btn");
    const form = document.getElementById("edit-assignment-form");
    const cancelButton = document.getElementById("cancel-edit-assignment-btn");
    const saveButton = document.getElementById("save-assignment-edit-btn");
    const error = document.getElementById("edit-assignment-error");
    const status = document.getElementById("edit-assignment-status");
    const deadline = document.getElementById("assignment-deadline");
    section.hidden = false;

    editButton.addEventListener("click", () => {
        form.elements.title.value = assignment.title;
        form.elements.description.value = assignment.description;
        form.elements.dueAt.value = formatAssignmentDateTimeInput(assignment.dueAt);
        error.textContent = "";
        status.textContent = "";
        form.hidden = false;
        editButton.hidden = true;
        form.elements.title.focus();
    });

    cancelButton.addEventListener("click", () => {
        form.hidden = true;
        editButton.hidden = false;
        editButton.focus();
    });

    form.addEventListener("submit", async event => {
        event.preventDefault();
        saveButton.disabled = true;
        error.textContent = "";
        try {
            const dueAt = new Date(form.elements.dueAt.value + ":00+08:00");
            if (Number.isNaN(dueAt.getTime())) throw new Error("請輸入有效的繳交期限。");
            const updated = await updateAssignment(assignment.id, {
                title: form.elements.title.value,
                description: form.elements.description.value,
                dueAt: dueAt.toISOString()
            });
            assignment.title = updated.title;
            assignment.description = updated.description;
            assignment.dueAt = updated.dueAt;
            document.title = updated.title + " | 作業內容 | MiniClass";
            document.querySelector(".page-header h1").textContent = updated.title;
            document.getElementById("assignment-description").textContent = updated.description;
            deadline.textContent = "繳交截止：" + new Date(updated.dueAt).toLocaleString("zh-TW", {
                timeZone: "Asia/Taipei"
            });
            form.hidden = true;
            editButton.hidden = false;
            status.textContent = "作業內容與繳交期限已更新。";
        } catch (requestError) {
            error.textContent = requestError.message;
        } finally {
            saveButton.disabled = false;
        }
    });
}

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
            const infoColumns = document.getElementById("assignment-info-columns");
            infoColumns.classList.add("is-teacher-view");
            if (studentId) infoColumns.classList.add("is-teacher-student-detail");
            initializeTeacherAssignmentEditor(assignment);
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
                renderTeacherSubmissions(result.students || [], assignmentId, assignment.courseId);
                renderTeacherPendingStudents(result.notSubmitted || []);
            }
        } else {
            document.getElementById("assignment-info-columns").classList.add("is-student-view");
            const gradeSection = document.getElementById("student-grade-details");
            const gradeErrorMessage = document.getElementById("student-grade-error");
            document.getElementById("student-grade-status").textContent = "";
            document.getElementById("student-grade-score").textContent = "";
            gradeSection.hidden = false;
            const gradeFeedbackSection = document.getElementById("student-grade-feedback-section");
            gradeFeedbackSection.hidden = false;
            document.getElementById("student-grade-feedback").textContent = "尚無教師評語。";
            gradeErrorMessage.hidden = true;
            gradeErrorMessage.textContent = "";
            try {
                renderStudentGrade(await getStudentGrades(assignment.courseId), assignmentId);
            } catch (gradeError) {
                gradeErrorMessage.textContent = "無法載入個人成績：" + gradeError.message;
                gradeErrorMessage.hidden = false;
            }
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

            formalFileInput.addEventListener("change", () => {
                stagedFormalFiles = new Map();
                requestId = null;
            });
            formalTextInput.addEventListener("input", () => {
                requestId = null;
            });

            async function refreshOwnSubmission() {
                const result = await getAssignmentSubmissions(assignmentId);
                const submissions = result.submissions || [];
                const draft = result.draft;
                const draftFiles = draft?.files || [];
                const pendingFormalFiles = result.pendingFiles || [];
                pendingFormalFileIds = pendingFormalFiles.map(file => file.id);
                if (!loadedFormalDraft) {
                    formalTextInput.value = result.formalDraft?.text || "";
                    loadedFormalDraft = true;
                }

                textInput.value = draft?.text || "";
                draftSection.hidden = !draftFiles.length && !draft?.text;
                document.getElementById("draft-submission-text").textContent =
                    draft?.text || "未附草稿文字內容。";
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
                    appendSubmissionContent(record, "正式繳交", submission.text, submission.files || []);
                    if (submission.draftSnapshot) {
                        appendSubmissionContent(
                            record,
                            "該次提交關聯的草稿",
                            submission.draftSnapshot.text,
                            submission.draftSnapshot.files || []
                        );
                    }
                    const deleteButton = document.createElement("button");
                    deleteButton.type = "button";
                    deleteButton.className = "btn btn-danger";
                    deleteButton.textContent = "刪除此筆繳交紀錄";
                    deleteButton.hidden = dueAt <= new Date();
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
                submissionStatus.textContent = submissions[0]?.submittedAt
                    ? "最近正式繳交：" + new Date(submissions[0].submittedAt).toLocaleString("zh-TW", {
                        timeZone: "Asia/Taipei"
                    })
                    : draftFiles.length || draft?.text ? "草稿已儲存。" : "";
            }

            await refreshOwnSubmission();
            if (dueAt <= new Date()) {
                textInput.disabled = fileInput.disabled = formalTextInput.disabled =
                    formalFileInput.disabled = submitButton.disabled = true;
                saveDraftButton.disabled = true;
                document.querySelectorAll("#draft-submission-files button").forEach(button => {
                    button.disabled = true;
                });
                submissionStatus.textContent += submissionStatus.textContent ? "；" : "";
                submissionStatus.textContent += "已截止，無法再繳交。";
            }

            saveDraftButton.onclick = async () => {
                saveDraftButton.disabled = true;
                const files = [...fileInput.files];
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

            submitButton.onclick = async () => {
                if (!window.confirm("確定要正式繳交目前的正式內容，並關聯目前已儲存的草稿嗎？")) return;
                submitButton.disabled = true;
                saveDraftButton.disabled = true;
                error.textContent = "";
                try {
                    if (!requestId) requestId = crypto.randomUUID();
                    await saveFormalSubmissionDraft(assignmentId, formalTextInput.value);
                    for (const file of [...formalFileInput.files]) {
                        if (!stagedFormalFiles.has(file)) {
                            const uploaded = await uploadFormalSubmissionFile(assignmentId, file);
                            stagedFormalFiles.set(file, uploaded.id);
                        }
                    }
                    const submission = await submitAssignmentDrafts(assignmentId, {
                        text: formalTextInput.value,
                        fileIds: [...new Set([...pendingFormalFileIds, ...stagedFormalFiles.values()])],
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
