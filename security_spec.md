# Security Specification — SSF VNR Unit Finance

## 1. Data Invariants
1. **Default Deny**: Every document path not explicitly matched is denied for all reads and writes.
2. **Master Admin Authority**: Only the bootstrapped Finance Admin (`muhammedjaisal23@gmail.com` with `email_verified == true`) can manage organisation metadata, programmes, income, loans, loan repayments, committee members, and user invites.
3. **Synchronous Role Revocation (Master Gate)**: A secretary's role document at `/members/{uid}` is only honored while its referenced `/invites/{inviteId}` document still exists and matches the user's verified email and role. Revoking an invite immediately blocks all secretary writes.
4. **No Self-Assigned Roles**: Users cannot create `/members/{uid}` with `role: 'admin'` or without a matching `/invites/{inviteId}` document created by the admin, nor can they update their own role.
5. **Programme Integrity**: Any secretary-submitted expense must reference an existing `/programs/{programId}` document whose `status == 'open'`, and `addedBy` must strictly equal `request.auth.uid`.
6. **Terminal State Locking**: Once a programme reaches `status == 'closed'`, non-admin updates are forbidden and admin updates are partitioned into explicit action branches.
7. **PII Isolation**: Email addresses are stored exclusively in `/invites/{inviteId}`, readable only by the admin or the specific verified user whose email matches `resource.data.email`. Public display names live separately in `/publicUsers/{userId}` with zero PII.
8. **Strict Schema & Volumetric Bounds**: Every string field has explicit `.size()` caps, every ID matches `^[a-zA-Z0-9_\-]+$`, every create enforces `hasAll` + `hasOnly` (blocking shadow fields), and every update enforces `isValid[Entity](incoming())` plus `affectedKeys().hasOnly(...)`.
9. **Temporal Integrity**: All `createdAt` fields must equal `request.time` on create and remain immutable on update; all `updatedAt` fields must equal `request.time`.
10. **Secure List Queries**: No `allow list` rule uses blanket `isSignedIn()` or performs `get()`/`exists()` lookups; every `allow list` explicitly evaluates `resource.data` or `isAdmin()`.
11. **Admin-Only Receipt Sync (PII-Isolated)**: `/savedReceipts/{receiptId}` and `/sentReceipts/{sentId}` contain donor names and phone numbers and are strictly restricted to `isAdmin()` for all reads and writes, with full schema validation and server-enforced timestamps.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Shadow Field Injection on Expense Create** (`/expenses/exp_shadow_1` by secretary):
   ```json
   {
     "id": "exp_shadow_1",
     "date": "2026-11-22",
     "amount": 250,
     "category": "Food",
     "note": "Tea",
     "programId": "prog_open_1",
     "addedBy": "uid_secretary_1",
     "isPublic": true,
     "timestamp": 1795364324497,
     "createdAt": "SERVER_TIMESTAMP",
     "updatedAt": "SERVER_TIMESTAMP",
     "isVerified": true
   }
   ```
2. **Self-Assigned Admin Privilege Escalation** (`/members/uid_attacker` by non-admin):
   ```json
   {
     "uid": "uid_attacker",
     "inviteId": "fake_invite",
     "name": "Attacker",
     "role": "admin",
     "createdAt": "SERVER_TIMESTAMP"
   }
   ```
3. **Unverified Email Admin Spoofing** (`/meta/org` update with `email: "muhammedjaisal23@gmail.com"`, `email_verified: false`):
   ```json
   {
     "orgName": "Hacked Org",
     "openingBalance": 999999,
     "publicViewEnabled": true,
     "revision": 2,
     "updatedAt": "SERVER_TIMESTAMP"
   }
   ```
4. **Identity Spoofing on Expense Create** (`/expenses/exp_spoof_1` by `uid_secretary_1` setting `addedBy: "uid_admin"`):
   ```json
   {
     "id": "exp_spoof_1",
     "date": "2026-11-22",
     "amount": 100,
     "category": "Travel",
     "note": "Bus",
     "programId": "prog_open_1",
     "addedBy": "uid_admin",
     "isPublic": true,
     "timestamp": 1795364324497,
     "createdAt": "SERVER_TIMESTAMP",
     "updatedAt": "SERVER_TIMESTAMP"
   }
   ```
5. **Orphaned Expense Against Non-Existent Programme** (`/expenses/exp_orphan_1` by secretary):
   ```json
   {
     "id": "exp_orphan_1",
     "date": "2026-11-22",
     "amount": 120,
     "category": "Food",
     "note": "Snacks",
     "programId": "prog_does_not_exist",
     "addedBy": "uid_secretary_1",
     "isPublic": true,
     "timestamp": 1795364324497,
     "createdAt": "SERVER_TIMESTAMP",
     "updatedAt": "SERVER_TIMESTAMP"
   }
   ```
6. **Closed Programme Submission Bypass** (`/expenses/exp_closed_1` by secretary referencing `prog_closed_1`):
   ```json
   {
     "id": "exp_closed_1",
     "date": "2026-11-22",
     "amount": 500,
     "category": "Food",
     "note": "Late entry",
     "programId": "prog_closed_1",
     "addedBy": "uid_secretary_1",
     "isPublic": true,
     "timestamp": 1795364324497,
     "createdAt": "SERVER_TIMESTAMP",
     "updatedAt": "SERVER_TIMESTAMP"
   }
   ```
7. **PII Cross-User Read on Invites** (`GET /invites/inv_other` by `uid_secretary_1` whose email does not match):
   ```json
   { "operation": "get", "path": "/invites/inv_other", "actorEmail": "secretary1@example.com" }
   ```
8. **Secretary Reading Admin-Only Loans** (`GET /loans/loan_1` or `LIST /loans` by `uid_secretary_1`):
   ```json
   { "operation": "list", "path": "/loans", "actorRole": "secretary" }
   ```
9. **Secretary Mutating Income Categories** (`UPDATE /meta/categories` changing `income` array):
   ```json
   {
     "expense": ["Stage"],
     "income": ["Hacked Income"],
     "updatedAt": "SERVER_TIMESTAMP"
   }
   ```
10. **Path Variable ID Poisoning** (`CREATE /expenses/<200-char-invalid-id!@#$>`):
    ```json
    { "path": "/expenses/invalid!@#id_exceeding_allowed_chars" }
    ```
11. **Backdated / Spoofed Timestamp on Create** (`/programs/prog_time_1` by admin with client-supplied `createdAt: "2020-01-01T00:00:00Z"`):
    ```json
    {
      "id": "prog_time_1",
      "name": "Fake Date Prog",
      "date": "2026-11-22",
      "status": "open",
      "isPublic": true,
      "createdAt": "2020-01-01T00:00:00Z",
      "closedAt": null,
      "updatedAt": "2020-01-01T00:00:00Z"
    }
    ```
12. **Value Poisoning on Update (Invalid Type / Oversized String)** (`UPDATE /expenses/exp_1` setting `amount: -500` or `note: <500 chars>`):
    ```json
    {
      "amount": -500,
      "note": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "updatedAt": "SERVER_TIMESTAMP"
    }
    ```
