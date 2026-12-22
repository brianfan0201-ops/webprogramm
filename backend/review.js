"use strict";

const REVIEW_MS = 7 * 86400000;

// 優先採用既有審核期限，舊申請未設定時從送件日往後推七天。
function reviewDeadline(user) {
    return user.reviewExpiresAt ?? new Date(user.createdAt.getTime() + REVIEW_MS);
}

module.exports = { REVIEW_MS, reviewDeadline };
