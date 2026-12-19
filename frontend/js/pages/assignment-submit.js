"use strict";

function makeAssignmentFileLink(file) {
    const link = document.createElement("a");
    link.href = assignmentFileUrl(file);
    link.textContent = file.filename;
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

function renderTeacherSubmissions(rows) {
    const body = document.getElementById("teacher-submission-list");
    body.replaceChildren();
    document.getElementById("teacher-submissions-empty").hidden = rows.length > 0;
    document.querySelector(".table-wrap").hidden = rows.length === 0;
    for (const submission of rows) {
        const row = document.createElement("tr");
        const number = document.createElement("td");
        number.textContent = submission.studentNumber || "—";
        const name = document.createElement("td");
        name.textContent = submission.studentName;
        const time = document.createElement("td");
        time.textContent = new Date(submission.submittedAt).toLocaleString("zh-TW", {
            timeZone: "Asia/Taipei"
        });
        const files = document.createElement("td");
        const list = document.createElement("ul");
        list.className = "attachment-list";
        for (const file of submission.files || []) {
            const item = document.createElement("li");
            item.append(makeAssignmentFileLink(file));
            const uploaded = document.createElement("small");
            uploaded.textContent = " " + (file.uploadedAt
                ? "上傳：" + new Date(file.uploadedAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
                : "已繳交");
            item.append(uploaded);
            list.append(item);
        }
        files.append(list);
        if (submission.text) {
            const text = document.createElement("details");
            const summary = document.createElement("summary");
            summary.textContent = "查看文字內容";
            const content = document.createElement("p");
            content.textContent = submission.text;
            text.append(summary, content);
            files.append(text);
        }
        row.append(number, name, time, files);
        body.append(row);
    }
}

async function initializeAssignmentSubmitPage() {
    const user = await loadProtectedUser();
    if (!user) return;
    displayCurrentUser(user);
    const logoutButton = document.getElementById("logout-btn");
    logoutButton.disabled = false;
    logoutButton.onclick = logout;

    const assignmentId = new URLSearchParams(window.location.search).get("id");
    const error = document.getElementById("submission-error");
    if (!assignmentId) {
        error.textContent = "缺少作業 ID。";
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
            document.getElementById("teacher-submissions").hidden = false;
            renderTeacherSubmissions(await getAssignmentSubmissions(assignmentId));
        } else {
            const form = document.getElementById("submission-form");
            const submissionStatus = document.getElementById("submission-status");
            const previous = document.getElementById("previous-submission");
            const draftSection = document.getElementById("draft-submission");
            const textInput = form.elements.submissionText;
            const fileInput = form.elements.submissionFile;
            const saveDraftButton = document.getElementById("save-draft-btn");
            const submitButton = document.getElementById("submit-assignment-btn");

            async function refreshOwnSubmission() {
                const [submission] = await getAssignmentSubmissions(assignmentId);
                const submittedFiles = (submission?.files || []).filter(file =>
                    file.status !== "draft");
                const draftFiles = (submission?.files || []).filter(file =>
                    file.status === "draft");
                const deleteSubmissionButton = document.getElementById("delete-own-submission-btn");

                textInput.value = submission?.draftText || "";
                draftSection.hidden = !draftFiles.length && !submission?.draftText;
                document.getElementById("draft-submission-text").textContent =
                    submission?.draftText || "未附草稿文字內容。";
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

                previous.hidden = !submittedFiles.length && !submission?.text;
                document.getElementById("previous-submission-text").textContent =
                    submission?.text || "未附文字內容。";
                const submittedList = document.getElementById("submission-files");
                submittedList.replaceChildren();
                for (const file of submittedFiles) {
                    const item = document.createElement("li");
                    item.className = "attachment-item";
                    item.append(makeAssignmentFileLink(file));
                    const meta = document.createElement("span");
                    meta.textContent = "已繳交；" + (file.submittedAt
                        ? new Date(file.submittedAt).toLocaleString("zh-TW", { timeZone: "Asia/Taipei" })
                        : "已繳交");
                    item.append(meta);
                    submittedList.append(item);
                }
                deleteSubmissionButton.hidden = !submission?.submittedAt || dueAt <= new Date();
                submissionStatus.textContent = submission?.submittedAt
                    ? "最近正式繳交：" + new Date(submission.submittedAt).toLocaleString("zh-TW", {
                        timeZone: "Asia/Taipei"
                    })
                    : draftFiles.length || submission?.draftText ? "草稿已儲存。" : "";
            }

            await refreshOwnSubmission();
            if (dueAt <= new Date()) {
                textInput.disabled = fileInput.disabled = submitButton.disabled = true;
                saveDraftButton.disabled = true;
                document.querySelectorAll("#draft-submission-files button").forEach(button => {
                    button.disabled = true;
                });
                submissionStatus.textContent += submissionStatus.textContent ? "；" : "";
                submissionStatus.textContent += "已截止，無法再繳交。";
            }

            document.getElementById("delete-own-submission-btn").onclick = async () => {
                if (!window.confirm("確定要刪除自己的繳交紀錄與其中的檔案嗎？刪除後可在期限內重新繳交。")) return;
                const deleteSubmissionButton = document.getElementById("delete-own-submission-btn");
                deleteSubmissionButton.disabled = true;
                error.textContent = "";
                try {
                    await deleteOwnSubmission(assignmentId);
                    await refreshOwnSubmission();
                    previous.hidden = true;
                    submissionStatus.textContent = "繳交紀錄已刪除，可以重新繳交。";
                } catch (deleteError) {
                    error.textContent = deleteError.message;
                } finally {
                    deleteSubmissionButton.disabled = false;
                }
            };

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
                if (!window.confirm("確定要正式繳交目前的草稿與文字內容嗎？正式繳交後仍可新增下一次繳交。")) return;
                submitButton.disabled = true;
                saveDraftButton.disabled = true;
                error.textContent = "";
                try {
                    await saveSubmissionDraft(assignmentId, textInput.value);
                    for (const file of [...fileInput.files]) await uploadSubmissionFile(assignmentId, file);
                    fileInput.value = "";
                    const submission = await submitAssignmentDrafts(assignmentId);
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
        error.textContent = loadError.message;
    }
    document.body.hidden = false;
}

window.addEventListener("pageshow", initializeAssignmentSubmitPage);
