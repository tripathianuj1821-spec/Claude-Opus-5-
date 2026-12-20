# Security Specification (`security_spec.md`)

## 1. Data Invariants
1. Every document under `/users/{userId}` and `/users/{userId}/private/*` belongs strictly to the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. PII (`email`) is isolated in `/users/{userId}/private/info` using the split-collection pattern and is never readable or listable by any other user.
3. No client may list `/users` or `/users/{userId}/private` collections (`allow list: if false`).
4. Every document enforces strict `hasAll` + `hasOnly` key allowlists on `create`, strict `affectedKeys().hasOnly(...)` on `update`, immutable `uid` and `createdAt`, and server timestamp `request.time` validation on `createdAt`/`updatedAt`.
5. No API keys or secrets are ever stored in Firestore.

## 2. Dirty Dozen Attack Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated `get` on `/users/alice`.
2. Authenticated `bob` reading `/users/alice`.
3. Authenticated `bob` reading `/users/alice/private/info` (PII theft).
4. Authenticated `bob` reading `/users/alice/private/subscription`.
5. Authenticated `alice` creating `/users/alice` with `uid: "bob"` (identity spoofing).
6. Authenticated `alice` creating `/users/alice` with extra shadow field `isAdmin: true`.
7. Authenticated `alice` updating `/users/alice` with `email_verified: false`.
8. Authenticated `alice` updating `/users/alice` changing immutable `createdAt`.
9. Authenticated `alice` writing a 2,000-character string to `displayName` or `photoURL`.
10. Authenticated `alice` writing invalid `planId: "enterprise_free"` or negative `tokensUsed: -500` in `/users/alice/private/subscription`.
11. Authenticated `alice` writing client-forged `updatedAt` instead of `request.time`.
12. Authenticated `alice` running a `list` query on `/users`.
