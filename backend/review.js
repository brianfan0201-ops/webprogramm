"use strict";

const REVIEW_MS = 7 * 86400000;

// 優先採用既有審核期限，舊申請未設定時從送件日往後推七天。
function reviewDeadline(user) {
    if (user.reviewExpiresAt !== null && user.reviewExpiresAt !== undefined) return user.reviewExpiresAt;
    return new Date(user.createdAt.getTime() + REVIEW_MS);
}

module.exports = { REVIEW_MS, reviewDeadline };
