# Security Specification — Triều Cửu Long Firestore Rules

## 1. Data Invariants
1. **Default-Deny Safety Net**: Any path not explicitly matched is denied for both read and write (`match /{document=**} { allow read, write: if false; }`).
2. **PII Isolation (`siteVisits`)**: Visit records store client IP addresses (`ipAddress`). Only verified admins (`isAdmin()` requiring `email_verified == true` for bootstrapped admin `thanhsang.vo.1999@gmail.com` or an existing `/admins/{uid}` document) can `get`, `list`, or `delete` `siteVisits`. Public visitors can strictly `create` validated append-only visit records and can NEVER read or update them.
3. **Singleton Ad Settings (`adSettings/main`)**: Public clients may `get` only `/adSettings/main` (never `list` or access other IDs). Only verified admins may `create` or `update` `/adSettings/main`, with strict key allowlists, length caps (`<= 16000`), numeric range checks (`3 <= popupAutoCloseSeconds <= 30`), and `updatedAt == request.time`.
4. **Admin Registry Isolation (`admins/{adminId}`)**: Client SDKs cannot write or list `/admins`. A signed-in user may only `get` their own `/admins/{uid}` marker.
5. **Path ID & Size Hardening**: Every single-document target validates `isValidId()` (`^[a-zA-Z0-9_\-]+$`, `<= 128` chars), every string enforces `.size()` bounds, and every timestamp enforces `== request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated PII Scrape**: Anonymous `get` or `list` on `/siteVisits`.
2. **Non-Admin Signed-In PII Scrape**: Regular authenticated user (`bob@example.com`) attempting `list` on `/siteVisits`.
3. **Email Spoofing Attack**: Unverified user claiming `email == 'thanhsang.vo.1999@gmail.com'` with `email_verified: false` attempting to read `/siteVisits` or write `/adSettings/main`.
4. **Shadow Field Injection on Visit Create**: Creating `/siteVisits/v1` with an extra ghost field `{ ..., isAdmin: true }`.
5. **Timestamp Forgery on Visit Create**: Creating `/siteVisits/v2` with a client-forged `createdAt` not equal to `request.time`.
6. **ID Poisoning**: Creating `/siteVisits/<200-char-junk>` or `/siteVisits/bad$id` failing `isValidId()`.
7. **Invalid Enum Poisoning**: Creating `/siteVisits/v3` with `deviceType: "bot"` or `eventType: "admin_hack"`.
8. **Visit Tampering (Update)**: Any user (even admin) attempting to `update` an immutable `/siteVisits/{visitId}` record.
9. **Unauthorized Ad Injection**: Unauthenticated or non-admin user attempting to `create` or `update` `/adSettings/main`.
10. **Ad Script Resource Exhaustion**: Admin attempting to write `popupScriptSnippet` or `bannerScriptSnippet` exceeding `16000` characters.
11. **Out-of-Bounds Countdown / Type Poisoning**: Admin attempting to write `popupAutoCloseSeconds: 999` or `"5"` (string instead of number) on `/adSettings/main`.
12. **Privilege Escalation on `/admins`**: Non-admin user attempting to `create` `/admins/{theirUid}` with `{ role: "admin" }`.
