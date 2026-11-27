/**
 * Phase 0: Dirty Dozen Security Test Specification Runner
 * Verifies the 12 adversarial attack payloads defined in security_spec.md
 * against the Firestore security rules contract.
 */

export interface AdversarialCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  actor: {
    uid: string | null;
    email?: string;
    emailVerified?: boolean;
    role?: 'admin' | 'secretary' | 'viewer' | 'anonymous';
  };
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  mitigatingGate: string;
}

export const DIRTY_DOZEN_CASES: AdversarialCase[] = [
  {
    id: 1,
    name: 'Shadow Field Injection on Expense Create',
    operation: 'create',
    path: '/expenses/exp_shadow_1',
    actor: { uid: 'uid_secretary_1', email: 'sec@example.com', emailVerified: true, role: 'secretary' },
    payload: {
      id: 'exp_shadow_1',
      date: '2026-11-22',
      amount: 250,
      category: 'Food',
      note: 'Tea',
      programId: 'prog_open_1',
      addedBy: 'uid_secretary_1',
      isPublic: true,
      timestamp: 1795364324497,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
      isVerified: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: 'isValidEntry() enforces data.keys().hasOnly(...) blocking ghost field isVerified',
  },
  {
    id: 2,
    name: 'Self-Assigned Admin Privilege Escalation',
    operation: 'create',
    path: '/members/uid_attacker',
    actor: { uid: 'uid_attacker', email: 'attacker@example.com', emailVerified: true, role: 'viewer' },
    payload: {
      uid: 'uid_attacker',
      inviteId: 'fake_invite',
      name: 'Attacker',
      role: 'admin',
      createdAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: "isValidMember() restricts role to 'secretary'|'viewer' and verifies matching /invites/{inviteId}",
  },
  {
    id: 3,
    name: 'Unverified Email Admin Spoofing',
    operation: 'update',
    path: '/meta/org',
    actor: { uid: 'uid_spoof', email: 'muhammedjaisal23@gmail.com', emailVerified: false },
    payload: {
      orgName: 'Hacked Org',
      openingBalance: 999999,
      publicViewEnabled: true,
      revision: 2,
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: 'isAdmin() requires isVerified() (request.auth.token.email_verified == true)',
  },
  {
    id: 4,
    name: 'Identity Spoofing on Expense Create',
    operation: 'create',
    path: '/expenses/exp_spoof_1',
    actor: { uid: 'uid_secretary_1', email: 'sec@example.com', emailVerified: true, role: 'secretary' },
    payload: {
      id: 'exp_spoof_1',
      date: '2026-11-22',
      amount: 100,
      category: 'Travel',
      note: 'Bus',
      programId: 'prog_open_1',
      addedBy: 'uid_admin',
      isPublic: true,
      timestamp: 1795364324497,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: 'allow create enforces incoming().addedBy == request.auth.uid',
  },
  {
    id: 5,
    name: 'Orphaned Expense Against Non-Existent Programme',
    operation: 'create',
    path: '/expenses/exp_orphan_1',
    actor: { uid: 'uid_secretary_1', email: 'sec@example.com', emailVerified: true, role: 'secretary' },
    payload: {
      id: 'exp_orphan_1',
      date: '2026-11-22',
      amount: 120,
      category: 'Food',
      note: 'Snacks',
      programId: 'prog_does_not_exist',
      addedBy: 'uid_secretary_1',
      isPublic: true,
      timestamp: 1795364324497,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: 'Global Consistency Invariant requires exists(/programs/$(incoming().programId))',
  },
  {
    id: 6,
    name: 'Closed Programme Submission Bypass',
    operation: 'create',
    path: '/expenses/exp_closed_1',
    actor: { uid: 'uid_secretary_1', email: 'sec@example.com', emailVerified: true, role: 'secretary' },
    payload: {
      id: 'exp_closed_1',
      date: '2026-11-22',
      amount: 500,
      category: 'Food',
      note: 'Late entry',
      programId: 'prog_closed_1',
      addedBy: 'uid_secretary_1',
      isPublic: true,
      timestamp: 1795364324497,
      createdAt: 'SERVER_TIMESTAMP',
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: "Secretary expense create requires parent program status == 'open'",
  },
  {
    id: 7,
    name: 'PII Cross-User Read on Invites',
    operation: 'get',
    path: '/invites/inv_other',
    actor: { uid: 'uid_secretary_1', email: 'sec@example.com', emailVerified: true, role: 'secretary' },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: 'PII Isolation restricts /invites get to isAdmin() or matching verified email',
  },
  {
    id: 8,
    name: 'Secretary Reading Admin-Only Loans',
    operation: 'list',
    path: '/loans',
    actor: { uid: 'uid_secretary_1', email: 'sec@example.com', emailVerified: true, role: 'secretary' },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: '/loans allow list is strictly restricted to isAdmin()',
  },
  {
    id: 9,
    name: 'Secretary Mutating Income Categories',
    operation: 'update',
    path: '/meta/categories',
    actor: { uid: 'uid_secretary_1', email: 'sec@example.com', emailVerified: true, role: 'secretary' },
    payload: {
      expense: ['Stage'],
      income: ['Hacked Income'],
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: "Tier 2 secretary update enforces affectedKeys().hasOnly(['expense', 'updatedAt']) and immutable income",
  },
  {
    id: 10,
    name: 'Path Variable ID Poisoning',
    operation: 'create',
    path: '/expenses/invalid!@#id_poisoned',
    actor: { uid: 'uid_admin', email: 'muhammedjaisal23@gmail.com', emailVerified: true, role: 'admin' },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: "isValidId(expenseId) enforces ^[a-zA-Z0-9_\\-]+$ and size <= 128",
  },
  {
    id: 11,
    name: 'Backdated Timestamp on Create',
    operation: 'create',
    path: '/programs/prog_time_1',
    actor: { uid: 'uid_admin', email: 'muhammedjaisal23@gmail.com', emailVerified: true, role: 'admin' },
    payload: {
      id: 'prog_time_1',
      name: 'Fake Date Prog',
      date: '2026-11-22',
      status: 'open',
      isPublic: true,
      createdAt: '2020-01-01T00:00:00Z',
      closedAt: null,
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: 'Temporal Integrity requires incoming().createdAt == request.time and updatedAt == request.time',
  },
  {
    id: 12,
    name: 'Value Poisoning on Update (Negative Amount / Oversized Note)',
    operation: 'update',
    path: '/expenses/exp_1',
    actor: { uid: 'uid_admin', email: 'muhammedjaisal23@gmail.com', emailVerified: true, role: 'admin' },
    payload: {
      amount: -500,
      note: 'A'.repeat(400),
      updatedAt: 'SERVER_TIMESTAMP',
    },
    expectedResult: 'PERMISSION_DENIED',
    mitigatingGate: 'isValidEntry(incoming()) wraps allow update and enforces amount > 0 and note.size() <= 300',
  },
];
