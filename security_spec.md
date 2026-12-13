# Antigravity Leaderboard & Pilot Achievements Firestore Security Specification

## 1. Data Invariants

### Collection 1: `/leaderboard/{entryId}`
1. **Identity Integrity**: Every document MUST have `userId == request.auth.uid`.
2. **Verified Authentication**: Only authenticated users with verified emails (`request.auth.token.email_verified == true`) can create, update, or delete records.
3. **Strict Schema & No Shadow Fields**: Exact keys `['userId', 'pilotName', 'score', 'distance', 'nearMisses', 'difficultyTier', 'isPublic', 'createdAt', 'updatedAt']`.
4. **Numeric & String Bounds**: `pilotName` (1–40 chars), `score` (`[0, 1000000]`), `distance` (`[0, 1000000]`), `nearMisses` (`[0, 100000]`), `difficultyTier` (`[1, 1000]`).
5. **PII Isolation**: No email, phone, or sensitive PII.
6. **Temporal Integrity**: `createdAt` and `updatedAt` MUST equal `request.time`.
7. **Immutable Metrics**: Only `pilotName` and `updatedAt` may change on update.
8. **Query Enforcement**: `list` requires `resource.data.score >= 0 || isOwner(resource.data.userId)` and `request.query.limit <= 50`.

### Collection 2: `/pilot_achievements/{userId}`
1. **Strict Ownership**: Document ID `{userId}` MUST equal `incoming().userId` and `request.auth.uid`. Pilots can ONLY read and write their own achievement profile. No public `list` scraping (`allow list: if false`).
2. **Verified Authentication**: Writes (`create`, `update`, `delete`) require `isEmailVerified()`.
3. **Strict Schema & No Shadow Fields**: Exact required/allowed keys:
   `['userId', 'totalScore', 'bestRunScore', 'totalNearMisses', 'bestRunNearMisses', 'totalCoresDestroyed', 'bestRunCoresDestroyed', 'totalDistance', 'totalShieldRepels', 'highestDifficultyTier', 'totalFlights', 'unlockedIds', 'createdAt', 'updatedAt']`.
4. **Array & Numeric Bounds**:
   - `unlockedIds` is a `list` with `.size() <= 24`, and when non-empty `unlockedIds[0] is string && unlockedIds[0].size() <= 64`.
   - Cumulative counters bounded (`totalScore` `[0, 100000000]`, `bestRunScore` `[0, 1000000]`, `totalNearMisses` `[0, 1000000]`, `bestRunNearMisses` `[0, 100000]`, `totalCoresDestroyed` `[0, 1000000]`, `bestRunCoresDestroyed` `[0, 100000]`, `totalDistance` `[0, 10000000]`, `totalShieldRepels` `[0, 1000000]`, `highestDifficultyTier` `[1, 1000]`, `totalFlights` `[0, 1000000]`).
5. **PII Isolation**: Zero PII stored in achievement profiles.
6. **Temporal & Immutable Field Integrity**: `createdAt == request.time` on create; `userId` and `createdAt` immutable on update; `updatedAt == request.time`.

### Collection 3: `/pilot_entitlements/{userId}`
1. **Strict Ownership & No List Scraping**: Document ID `{userId}` MUST equal `incoming().userId` and `request.auth.uid`. `allow list: if false`.
2. **Verified Authentication**: Writes require `isEmailVerified()`.
3. **Strict Schema & Exact Price/Pack Lock**: Exact required/allowed keys `['userId', 'packId', 'priceCents', 'billingMode', 'receiptId', 'extraLevelsUnlocked', 'heatSeekingMissilesUnlocked', 'createdAt', 'updatedAt']` with `packId == 'vanguard_expansion_v1'`, `priceCents == 199`, `billingMode in ['stripe', 'sandbox_preview']`, `receiptId` 4–128 chars matching `^[a-zA-Z0-9_\-]+$`.
4. **Immutable Entitlement Records**: `allow update: if false;` prevents tampering once recorded.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: `create` to `/leaderboard/run_1` or `/pilot_achievements/u1` when `request.auth == null`.
2. **Unverified Email Write**: `create` when `request.auth.token.email_verified == false`.
3. **Identity Spoofing**: `create` at `/pilot_achievements/userB` while signed in as `userA`, or `userId: "userB"`.
4. **Shadow / Ghost Field Injection**: `create` or `update` containing extra field `isAdmin: true` or `grantAllMedals: true`.
5. **ID Poisoning**: `create` with invalid chars (`$`, `*`, `/`) or >128 chars failing `isValidId()`.
6. **Resource Exhaustion**: `pilotName` > 40 chars or `unlockedIds` array > 24 items.
7. **Negative / Overflow Metric Forgery**: `totalCoresDestroyed: -5` or `score: 999999999`.
8. **Invalid Field Type**: `unlockedIds: [12345]` or `distance: "100AU"`.
9. **Client-Forged Timestamp**: `create` with `createdAt` or `updatedAt` != `request.time`.
10. **Immutable Field Tampering (Update)**: Attempt `update` modifying `userId` or `createdAt` on `/pilot_achievements/{userId}` or `score` on `/leaderboard/{entryId}`.
11. **Cross-User Achievement Read/Delete**: User A attempts `get` or `delete` on `/pilot_achievements/userB`.
12. **Unbounded Query Scraping**: `list` on `/pilot_achievements` (denied outright) or `list` on `/leaderboard` with `.limit(500)`.
