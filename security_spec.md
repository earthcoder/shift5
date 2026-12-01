# SHIFT // 5 Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: All paths outside `/users/{userId}`, `/users/{userId}/dailyAttempts/{dateKey}`, and `/dailyScores/{scoreId}` deny reads and writes.
2. **No PII Storage**: User emails, phone numbers, and addresses are never stored in Firestore documents; only public `displayName` and `uid` are stored.
3. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
4. **Master Gate**: `/users/{userId}/dailyAttempts/{dateKey}` verifies that parent `/users/{userId}` exists and belongs to `request.auth.uid`.
5. **Attempt Integrity**: `maxBaseShifts` is locked to `3`, `usedShifts` can only increment by `+1` up to `maxBaseShifts + bonusShifts`, and `bonusShifts` can only increment by `+1` up to `10` per day. Decrementing `usedShifts` or resetting counters is forbidden.
6. **Leaderboard Integrity**: Document ID for `/dailyScores/{scoreId}` must match `{seed}_{uid}` where `uid == request.auth.uid`, `isPublic == true`, `quotaTicks` is within `1..3000` or `9999`, `replayActions` is bounded to `<= 400` maps, and updates are only permitted when improving a player's own score.
7. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`; `createdAt`, `uid`, `seed`, `dateKey`, and `maxBaseShifts` are immutable after creation.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating `/dailyScores/2026-12-01_attacker` without auth.
2. **Unverified Email Spoof**: Writing with `email_verified: false`.
3. **Identity Spoofing**: Creating `/users/victimUid` or `/dailyScores/2026-12-01_victimUid` while authenticated as `attackerUid`.
4. **Shadow Field Injection**: Creating `/users/{uid}` with an extra ghost field `{ isAdmin: true }`.
5. **Attempt Counter Reset**: Updating `/users/{uid}/dailyAttempts/2026-12-01` to set `usedShifts: 0` from `usedShifts: 3`.
6. **Attempt Allowance Escalation**: Updating `maxBaseShifts: 999` or incrementing `bonusShifts` by `+5` in one write.
7. **Quota Overflow**: Submitting `/dailyScores/{seed}_{uid}` with `quotaTicks: -10` or `totalDelivered: 999999`.
8. **Denial-of-Wallet Array Flood**: Submitting `replayActions` with 500 elements or non-map items.
9. **ID Poisoning**: Attempting to create `/users/` with a 200-char or special-character document ID.
10. **Cross-User Attempt Snooping**: Reading another user's `/users/{otherUid}/dailyAttempts/{dateKey}`.
11. **Client Timestamp Forgery**: Creating a score with a backdated client timestamp instead of `request.time`.
12. **Orphaned Attempt Record**: Creating `/users/{uid}/dailyAttempts/2026-12-01` before parent `/users/{uid}` exists.
