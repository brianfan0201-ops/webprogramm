"use strict";

const REVIEW_MS = 7 * 86400000;

// 舊版學生申請沒有 reviewExpiresAt，沿用原送件日計算審核期限。
function reviewDeadline(user) {
    return user.reviewExpiresAt ?? new Date(user.createdAt.getTime() + REVIEW_MS);
}

module.exports = { REVIEW_MS, reviewDeadline };
