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
            const textInput = form.elements.submissionText;
            const fileInput = form.elements.submissionFile;
            const submitButton = form.querySelector('[type="submit"]');

            async function refreshOwnSubmission() {
                const [submission] = await getAssignmentSubmissions(assignmentId);
                previous.hidden = !submission;
                if (!submission) return;
                textInput.value = submission.text || "";
                document.getElementById("previous-submission-text").textContent = submission.text || "未附文字內容。";
                renderFileLinks(document.getElementById("submission-files"), submission.files);
                submissionStatus.textContent = "已繳交：" + new Date(submission.submittedAt).toLocaleString("zh-TW", {
                    timeZone: "Asia/Taipei"
                });
            }

            await refreshOwnSubmission();
            if (dueAt <= new Date()) {
                textInput.disabled = fileInput.disabled = submitButton.disabled = true;
                submissionStatus.textContent += submissionStatus.textContent ? "；" : "";
                submissionStatus.textContent += "已截止，無法再繳交。";
            }
            form.onsubmit = async event => {
                event.preventDefault();
                const files = [...fileInput.files];
                const text = textInput.value.trim();
                if (!text && !files.length) {
                    error.textContent = "請輸入文字內容或選擇繳交檔案。";
                    return;
                }
                submitButton.disabled = true;
                error.textContent = "";
                try {
                    for (const file of files) await uploadSubmissionFile(assignmentId, file);
                    if (text) await submitAssignment(assignmentId, { text });
                    fileInput.value = "";
                    await refreshOwnSubmission();
                    error.textContent = "";
                } catch (submitError) {
                    error.textContent = submitError.message;
                } finally {
                    submitButton.disabled = dueAt <= new Date();
                }
            };
        }
    } catch (loadError) {
        error.textContent = loadError.message;
    }
    document.body.hidden = false;
}

window.addEventListener("pageshow", initializeAssignmentSubmitPage);
