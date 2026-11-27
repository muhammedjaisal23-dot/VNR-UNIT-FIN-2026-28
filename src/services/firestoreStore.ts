import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  type AppStatePayload,
  type AuthUser,
  type CommitteeMember,
  type CustomCategories,
  type DatabaseSnapshot,
  type EntryRecord,
  type Loan,
  type LoanRepayment,
  type ManagedUser,
  type OrgMeta,
  type Program,
  type PublicStatePayload,
  type UserRole,
} from '../types';
import { getTodayISO } from '../utils/format';
import {
  RECEIPT_HISTORY_STORAGE_KEY,
  SAVED_RECEIPTS_STORAGE_KEY,
  loadSavedReceipts,
  loadSentReceiptHistory,
  type PaymentMode,
  type SavedReceiptRecord,
  type SentReceiptHistoryItem,
} from '../utils/receiptHelpers';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './firebase';

export const ADMIN_EMAIL = 'muhammedjaisal23@gmail.com';
const LEGACY_LOCAL_DB_KEY = 'ssf_vnr_finance_db_v1';

function randomAlnum(length = 6): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function makeDocId(prefix: string): string {
  return `${prefix}_${Date.now()}_${randomAlnum(6)}`;
}

function sanitizeId(raw: string | undefined | null, prefix: string): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length >= 1 ? cleaned : makeDocId(prefix);
}

function sanitizeDate(raw: string | undefined | null): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return getTodayISO();
}

function clampStr(raw: unknown, maxLen: number, fallback = ''): string {
  const s = typeof raw === 'string' ? raw.trim() : fallback;
  return s.slice(0, maxLen);
}

function sanitizeWhatsAppUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('https://wa.me/')) {
    return trimmed.slice(0, 4000);
  }
  return `https://wa.me/?text=${encodeURIComponent(trimmed)}`.slice(0, 4000);
}

function timestampToMillis(val: unknown, fallback = Date.now()): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return fallback;
}

async function commitBatchedOps(ops: Array<(batch: ReturnType<typeof writeBatch>) => void>) {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const op of chunk) {
      op(batch);
    }
    await batch.commit();
  }
}

// =============================================================================
// Auth Helpers
// =============================================================================

export async function signInWithGoogle(): Promise<FirebaseUser> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeToAuthChanges(callback: (user: FirebaseUser | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function resolveAuthenticatedUser(firebaseUser: FirebaseUser): Promise<AuthUser> {
  const email = (firebaseUser.email || '').trim().toLowerCase();
  const displayName = clampStr(firebaseUser.displayName || email.split('@')[0] || 'User', 80, 'User');

  if (!email || !firebaseUser.emailVerified) {
    throw new Error('Please sign in with a verified Google account.');
  }

  // 1. Bootstrapped Finance Admin
  if (email === ADMIN_EMAIL) {
    await ensureOrgAndCategoriesInitialized(firebaseUser.uid, displayName);
    return {
      id: firebaseUser.uid,
      email,
      name: displayName,
      role: 'admin',
    };
  }

  // 2. Check /invites for matching email
  const invitesRef = collection(db, 'invites');
  let matchingInvite: { id: string; name: string; role: 'secretary' | 'viewer' } | null = null;
  try {
    const snap = await getDocs(query(invitesRef, where('email', '==', email)));
    if (!snap.empty) {
      const d = snap.docs[0].data();
      const role = d.role === 'secretary' ? 'secretary' : 'viewer';
      matchingInvite = {
        id: snap.docs[0].id,
        name: clampStr(d.name, 80, displayName) || displayName,
        role,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'invites');
  }

  if (!matchingInvite) {
    return {
      id: firebaseUser.uid,
      email,
      name: displayName,
      role: 'viewer',
    };
  }

  // Claim or verify /members/{uid}
  const memberRef = doc(db, 'members', firebaseUser.uid);
  try {
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        uid: firebaseUser.uid,
        inviteId: matchingInvite.id,
        name: matchingInvite.name,
        role: matchingInvite.role,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `members/${firebaseUser.uid}`);
  }

  // Ensure /publicUsers/{uid}
  let publicViewEnabled = true;
  try {
    const orgSnap = await getDoc(doc(db, 'meta', 'org'));
    if (orgSnap.exists()) {
      publicViewEnabled = orgSnap.data().publicViewEnabled !== false;
    }
  } catch {
    publicViewEnabled = true;
  }

  const pubUserRef = doc(db, 'publicUsers', firebaseUser.uid);
  try {
    const pubSnap = await getDoc(pubUserRef);
    if (!pubSnap.exists()) {
      await setDoc(pubUserRef, {
        id: firebaseUser.uid,
        name: matchingInvite.name,
        isPublic: publicViewEnabled,
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if member record is still propagating
  }

  return {
    id: firebaseUser.uid,
    email,
    name: matchingInvite.name,
    role: matchingInvite.role,
  };
}

const REPORT_2026_11_26_SEED_KEY = 'ssf_vnr_report_seed_20261126_v1';
const REPORT_2026_11_26_OPENING_BALANCE = 1400;
const REPORT_2026_11_26_CUSTOM_EXPENSE_CATEGORY = 'Calendar';

interface ReportSeedEntry {
  id: string;
  type: 'income' | 'expense';
  date: string;
  amount: number;
  category: string;
  note: string;
  timestamp: number;
}

const REPORT_2026_11_26_ENTRIES: readonly ReportSeedEntry[] = [
  {
    id: 'exp_rpt_20261126_1400',
    type: 'expense',
    date: '2026-11-26',
    amount: 1400,
    category: 'Calendar',
    note: 'Funds handed over to Sector Committee',
    timestamp: Date.parse('2026-11-26T12:00:00Z'),
  },
  {
    id: 'inc_rpt_20261120_100',
    type: 'income',
    date: '2026-11-20',
    amount: 100,
    category: 'Other',
    note: 'SSF calendar income',
    timestamp: Date.parse('2026-11-20T12:00:00Z'),
  },
  {
    id: 'inc_rpt_20261117_100',
    type: 'income',
    date: '2026-11-17',
    amount: 100,
    category: 'Other',
    note: 'SSF calendar income',
    timestamp: Date.parse('2026-11-17T12:00:00Z'),
  },
  {
    id: 'exp_rpt_20261116_530',
    type: 'expense',
    date: '2026-11-16',
    amount: 530,
    category: 'Programme expense',
    note: 'Bayan trophy (paid from SSF money held by Umar)',
    timestamp: Date.parse('2026-11-16T12:00:00Z'),
  },
  {
    id: 'inc_rpt_20261113_700',
    type: 'income',
    date: '2026-11-13',
    amount: 700,
    category: 'Other',
    note: 'SSF calendar income',
    timestamp: Date.parse('2026-11-13T12:01:00Z'),
  },
  {
    id: 'inc_rpt_20261113_900',
    type: 'income',
    date: '2026-11-13',
    amount: 900,
    category: 'Other',
    note: 'SSF calendar income',
    timestamp: Date.parse('2026-11-13T12:00:00Z'),
  },
  {
    id: 'exp_rpt_20261107_160',
    type: 'expense',
    date: '2026-11-07',
    amount: 160,
    category: 'Printing / notices',
    note: 'Fill the life, Feel the life',
    timestamp: Date.parse('2026-11-07T12:00:00Z'),
  },
];

function entrySignature(date: string, amount: number, category: string, note: string): string {
  return `${date.trim()}|${Math.round(Number(amount) * 100)}|${category.trim().toLowerCase()}|${note.trim().toLowerCase()}`;
}

async function seedReport20261126IfNeeded(
  adminUid: string,
  publicViewEnabled: boolean,
  orgState: { orgName: string; openingBalance: number; revision: number },
  existingExpenseCategories: string[]
) {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(REPORT_2026_11_26_SEED_KEY) === 'done') {
      return;
    }
  } catch {
    // Continue and verify against Firestore directly
  }

  try {
    const [incSnap, expSnap] = await Promise.all([
      getDocs(collection(db, 'income')),
      getDocs(collection(db, 'expenses')),
    ]);

    const existingIncomeIds = new Set<string>();
    const existingIncomeSigs = new Set<string>();
    for (const d of incSnap.docs) {
      existingIncomeIds.add(d.id);
      const data = d.data();
      existingIncomeSigs.add(
        entrySignature(String(data.date || ''), Number(data.amount) || 0, String(data.category || ''), String(data.note || ''))
      );
    }

    const existingExpenseIds = new Set<string>();
    const existingExpenseSigs = new Set<string>();
    for (const d of expSnap.docs) {
      existingExpenseIds.add(d.id);
      const data = d.data();
      existingExpenseSigs.add(
        entrySignature(String(data.date || ''), Number(data.amount) || 0, String(data.category || ''), String(data.note || ''))
      );
    }

    const hasAnySeededId = REPORT_2026_11_26_ENTRIES.some((item) =>
      item.type === 'income' ? existingIncomeIds.has(item.id) : existingExpenseIds.has(item.id)
    );
    if (hasAnySeededId) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(REPORT_2026_11_26_SEED_KEY, 'done');
        }
      } catch {
        // ignore storage errors
      }
      return;
    }

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

    if (orgState.openingBalance === 0) {
      ops.push((b) =>
        b.update(doc(db, 'meta', 'org'), {
          orgName: clampStr(orgState.orgName, 100, 'SSF VNR Unit') || 'SSF VNR Unit',
          openingBalance: REPORT_2026_11_26_OPENING_BALANCE,
          revision: Math.max(1, orgState.revision + 1),
          updatedAt: serverTimestamp(),
        })
      );
    }

    const hasCalendarCat = existingExpenseCategories.some(
      (c) => c.trim().toLowerCase() === REPORT_2026_11_26_CUSTOM_EXPENSE_CATEGORY.toLowerCase()
    );
    if (!hasCalendarCat && existingExpenseCategories.length < 50) {
      ops.push((b) =>
        b.update(doc(db, 'meta', 'categories'), {
          expense: [...existingExpenseCategories, REPORT_2026_11_26_CUSTOM_EXPENSE_CATEGORY],
          updatedAt: serverTimestamp(),
        })
      );
    }

    for (const item of REPORT_2026_11_26_ENTRIES) {
      const sig = entrySignature(item.date, item.amount, item.category, item.note);
      if (item.type === 'income') {
        if (existingIncomeIds.has(item.id) || existingIncomeSigs.has(sig)) continue;
        ops.push((b) =>
          b.set(doc(db, 'income', item.id), {
            id: item.id,
            date: item.date,
            amount: item.amount,
            category: item.category,
            note: item.note,
            programId: null,
            addedBy: adminUid,
            isPublic: publicViewEnabled,
            timestamp: item.timestamp,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        if (existingExpenseIds.has(item.id) || existingExpenseSigs.has(sig)) continue;
        ops.push((b) =>
          b.set(doc(db, 'expenses', item.id), {
            id: item.id,
            date: item.date,
            amount: item.amount,
            category: item.category,
            note: item.note,
            programId: null,
            addedBy: adminUid,
            isPublic: publicViewEnabled,
            timestamp: item.timestamp,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
    }

    if (ops.length > 0) {
      await commitBatchedOps(ops);
    }

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(REPORT_2026_11_26_SEED_KEY, 'done');
      }
    } catch {
      // ignore storage errors
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seedReport20261126');
  }
}

async function ensureOrgAndCategoriesInitialized(adminUid: string, adminName: string) {
  let publicViewEnabled = true;
  let orgState = {
    orgName: 'SSF VNR Unit',
    openingBalance: REPORT_2026_11_26_OPENING_BALANCE,
    revision: 1,
  };
  let existingExpenseCategories: string[] = [REPORT_2026_11_26_CUSTOM_EXPENSE_CATEGORY];

  const orgRef = doc(db, 'meta', 'org');
  try {
    const orgSnap = await getDoc(orgRef);
    if (!orgSnap.exists()) {
      await setDoc(orgRef, {
        orgName: 'SSF VNR Unit',
        openingBalance: REPORT_2026_11_26_OPENING_BALANCE,
        publicViewEnabled: true,
        revision: 1,
        updatedAt: serverTimestamp(),
      });
    } else {
      const d = orgSnap.data();
      publicViewEnabled = d.publicViewEnabled !== false;
      orgState = {
        orgName: typeof d.orgName === 'string' && d.orgName ? d.orgName : 'SSF VNR Unit',
        openingBalance: typeof d.openingBalance === 'number' ? d.openingBalance : 0,
        revision: typeof d.revision === 'number' ? d.revision : 1,
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'meta/org');
  }

  const catRef = doc(db, 'meta', 'categories');
  try {
    const catSnap = await getDoc(catRef);
    if (!catSnap.exists()) {
      await setDoc(catRef, {
        expense: [REPORT_2026_11_26_CUSTOM_EXPENSE_CATEGORY],
        income: [],
        updatedAt: serverTimestamp(),
      });
      existingExpenseCategories = [REPORT_2026_11_26_CUSTOM_EXPENSE_CATEGORY];
    } else {
      const d = catSnap.data();
      existingExpenseCategories = Array.isArray(d.expense)
        ? d.expense.filter((x): x is string => typeof x === 'string')
        : [];
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'meta/categories');
  }

  const pubUserRef = doc(db, 'publicUsers', adminUid);
  try {
    const pubSnap = await getDoc(pubUserRef);
    if (!pubSnap.exists()) {
      await setDoc(pubUserRef, {
        id: adminUid,
        name: clampStr(adminName, 80, 'Finance Admin') || 'Finance Admin',
        isPublic: publicViewEnabled,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publicUsers/${adminUid}`);
  }

  await seedReport20261126IfNeeded(adminUid, publicViewEnabled, orgState, existingExpenseCategories);
}

// =============================================================================
// Real-Time Cloud Subscriptions
// =============================================================================

export interface CloudReceiptSyncData {
  savedReceipts: SavedReceiptRecord[];
  sentHistory: SentReceiptHistoryItem[];
}

export function subscribeToAdminState(
  currentUser: AuthUser,
  onState: (state: AppStatePayload, receipts: CloudReceiptSyncData) => void,
  onError: (error: Error) => void
): Unsubscribe {
  let org: OrgMeta = { orgName: 'SSF VNR Unit', openingBalance: 0, publicViewEnabled: true };
  let revision = 1;
  let customCategories: CustomCategories = { expense: [], income: [] };
  let programs: Program[] = [];
  let income: EntryRecord[] = [];
  let expenses: EntryRecord[] = [];
  let rawLoans: Array<Omit<Loan, 'repayments'>> = [];
  const repaymentsByLoan = new Map<string, LoanRepayment[]>();
  const repaymentUnsubs = new Map<string, Unsubscribe>();
  let committee: CommitteeMember[] = [];
  let invites: ManagedUser[] = [];
  let userNames: Record<string, string> = { [currentUser.id]: currentUser.name };
  let savedReceipts: SavedReceiptRecord[] = [];
  let sentHistory: SentReceiptHistoryItem[] = [];

  let readyOrg = false;

  const emit = () => {
    if (!readyOrg) return;

    const loans: Loan[] = rawLoans
      .map((l) => ({
        ...l,
        repayments: [...(repaymentsByLoan.get(l.id) || [])].sort((a, b) => {
          if (a.date !== b.date) return a.date.localeCompare(b.date);
          return a.ts - b.ts;
        }),
      }))
      .sort((a, b) => b.timestamp - a.timestamp);

    const adminManaged: ManagedUser = {
      id: currentUser.id,
      email: currentUser.email,
      name: currentUser.name,
      role: 'admin',
      createdAt: 0,
    };

    const payload: AppStatePayload = {
      revision,
      currentUser,
      org: { ...org },
      programs: [...programs].sort((a, b) => b.createdAt - a.createdAt),
      income: [...income].sort((a, b) => b.timestamp - a.timestamp),
      expenses: [...expenses].sort((a, b) => b.timestamp - a.timestamp),
      customCategories: {
        expense: [...customCategories.expense],
        income: [...customCategories.income],
      },
      userNames: { ...userNames, [currentUser.id]: currentUser.name },
      loans,
      committee: [...committee].sort((a, b) => a.name.localeCompare(b.name)),
      users: [adminManaged, ...invites.sort((a, b) => b.createdAt - a.createdAt)],
    };

    const sortedSaved = [...savedReceipts].sort((a, b) => b.savedAt - a.savedAt);
    const sortedSent = [...sentHistory].sort((a, b) => b.sentAt - a.sentAt);
    onState(payload, { savedReceipts: sortedSaved, sentHistory: sortedSent });
  };

  const wrapErr = (op: OperationType, path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'meta', 'org'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          org = {
            orgName: typeof d.orgName === 'string' && d.orgName ? d.orgName : 'SSF VNR Unit',
            openingBalance: typeof d.openingBalance === 'number' ? d.openingBalance : 0,
            publicViewEnabled: d.publicViewEnabled !== false,
          };
          revision = typeof d.revision === 'number' ? d.revision : 1;
        }
        readyOrg = true;
        emit();
      },
      wrapErr(OperationType.GET, 'meta/org')
    )
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'meta', 'categories'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          customCategories = {
            expense: Array.isArray(d.expense) ? d.expense.filter((x): x is string => typeof x === 'string') : [],
            income: Array.isArray(d.income) ? d.income.filter((x): x is string => typeof x === 'string') : [],
          };
        }
        emit();
      },
      wrapErr(OperationType.GET, 'meta/categories')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'programs'),
      (snap) => {
        programs = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || ''),
            date: String(d.date || ''),
            status: d.status === 'closed' ? 'closed' : 'open',
            createdAt: timestampToMillis(d.createdAt, 0),
            closedAt: typeof d.closedAt === 'number' ? d.closedAt : null,
          };
        });
        emit();
      },
      wrapErr(OperationType.LIST, 'programs')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'income'),
      (snap) => {
        income = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            date: String(d.date || ''),
            amount: Number(d.amount) || 0,
            category: String(d.category || 'Other'),
            note: String(d.note || ''),
            programId: typeof d.programId === 'string' ? d.programId : null,
            addedBy: String(d.addedBy || ''),
            timestamp: typeof d.timestamp === 'number' ? d.timestamp : timestampToMillis(d.createdAt, 0),
          };
        });
        emit();
      },
      wrapErr(OperationType.LIST, 'income')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'expenses'),
      (snap) => {
        expenses = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            date: String(d.date || ''),
            amount: Number(d.amount) || 0,
            category: String(d.category || 'Other'),
            note: String(d.note || ''),
            programId: typeof d.programId === 'string' ? d.programId : null,
            addedBy: String(d.addedBy || ''),
            timestamp: typeof d.timestamp === 'number' ? d.timestamp : timestampToMillis(d.createdAt, 0),
          };
        });
        emit();
      },
      wrapErr(OperationType.LIST, 'expenses')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'loans'),
      (snap) => {
        const activeIds = new Set<string>();
        rawLoans = snap.docs.map((docSnap) => {
          activeIds.add(docSnap.id);
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || ''),
            source: d.source === 'committee' ? 'committee' : 'outside',
            amount: Number(d.amount) || 0,
            date: String(d.date || ''),
            programId: typeof d.programId === 'string' ? d.programId : null,
            note: String(d.note || ''),
            addedBy: String(d.addedBy || ''),
            timestamp: typeof d.timestamp === 'number' ? d.timestamp : timestampToMillis(d.createdAt, 0),
          };
        });

        // Clean up repayment listeners for deleted loans
        for (const [loanId, unsub] of repaymentUnsubs.entries()) {
          if (!activeIds.has(loanId)) {
            unsub();
            repaymentUnsubs.delete(loanId);
            repaymentsByLoan.delete(loanId);
          }
        }

        // Attach repayment listeners for newly seen loans
        for (const loanId of activeIds) {
          if (!repaymentUnsubs.has(loanId)) {
            const repUnsub = onSnapshot(
              collection(db, 'loans', loanId, 'repayments'),
              (repSnap) => {
                repaymentsByLoan.set(
                  loanId,
                  repSnap.docs.map((rDoc) => {
                    const rd = rDoc.data();
                    return {
                      id: rDoc.id,
                      amount: Number(rd.amount) || 0,
                      date: String(rd.date || ''),
                      ts: typeof rd.ts === 'number' ? rd.ts : timestampToMillis(rd.createdAt, 0),
                    };
                  })
                );
                emit();
              },
              wrapErr(OperationType.LIST, `loans/${loanId}/repayments`)
            );
            repaymentUnsubs.set(loanId, repUnsub);
          }
        }

        emit();
      },
      wrapErr(OperationType.LIST, 'loans')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'committee'),
      (snap) => {
        committee = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || ''),
            ts: typeof d.ts === 'number' ? d.ts : timestampToMillis(d.createdAt, 0),
          };
        });
        emit();
      },
      wrapErr(OperationType.LIST, 'committee')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'invites'),
      (snap) => {
        invites = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            email: String(d.email || ''),
            name: String(d.name || ''),
            role: (d.role === 'secretary' ? 'secretary' : 'viewer') as UserRole,
            createdAt: timestampToMillis(d.createdAt, 0),
          };
        });
        emit();
      },
      wrapErr(OperationType.LIST, 'invites')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'publicUsers'),
      (snap) => {
        const nextMap: Record<string, string> = { [currentUser.id]: currentUser.name };
        for (const docSnap of snap.docs) {
          const d = docSnap.data();
          if (typeof d.name === 'string' && d.name.trim()) {
            nextMap[docSnap.id] = d.name.trim();
          }
        }
        userNames = nextMap;
        emit();
      },
      wrapErr(OperationType.LIST, 'publicUsers')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'savedReceipts'),
      (snap) => {
        savedReceipts = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            receiptNumber: String(d.receiptNumber || ''),
            amount: Number(d.amount) || 0,
            paymentMode: (d.paymentMode === 'UPI' ? 'UPI' : 'CASH') as PaymentMode,
            itemGiven: String(d.itemGiven || ''),
            programId: String(d.programId || ''),
            programName: String(d.programName || ''),
            donorName: String(d.donorName || ''),
            donorPhone: String(d.donorPhone || ''),
            donorArea: String(d.donorArea || ''),
            collectionDate: String(d.collectionDate || ''),
            collectionTime: String(d.collectionTime || ''),
            collectedBy: String(d.collectedBy || ''),
            recordedToLedger: Boolean(d.recordedToLedger),
            savedAt: typeof d.savedAt === 'number' ? d.savedAt : timestampToMillis(d.createdAt, 0),
          };
        });
        emit();
      },
      wrapErr(OperationType.LIST, 'savedReceipts')
    )
  );

  unsubs.push(
    onSnapshot(
      collection(db, 'sentReceipts'),
      (snap) => {
        sentHistory = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            receiptNumber: String(d.receiptNumber || ''),
            amount: Number(d.amount) || 0,
            paymentMode: (d.paymentMode === 'UPI' ? 'UPI' : 'CASH') as PaymentMode,
            itemGiven: String(d.itemGiven || ''),
            programName: String(d.programName || ''),
            donorName: String(d.donorName || ''),
            donorPhone: String(d.donorPhone || ''),
            donorArea: String(d.donorArea || ''),
            collectionDate: String(d.collectionDate || ''),
            collectionTime: String(d.collectionTime || ''),
            collectedBy: String(d.collectedBy || ''),
            originalWhatsAppUrl: String(d.originalWhatsAppUrl || ''),
            receiptText: String(d.receiptText || ''),
            sentTo: d.sentTo === 'finance_group' ? 'finance_group' : 'donor',
            sentAt: typeof d.sentAt === 'number' ? d.sentAt : timestampToMillis(d.createdAt, 0),
            resendCount: typeof d.resendCount === 'number' ? d.resendCount : 0,
            lastResentAt: typeof d.lastResentAt === 'number' ? d.lastResentAt : undefined,
          };
        });
        emit();
      },
      wrapErr(OperationType.LIST, 'sentReceipts')
    )
  );

  return () => {
    for (const u of unsubs) u();
    for (const u of repaymentUnsubs.values()) u();
    repaymentUnsubs.clear();
  };
}

export function subscribeToMemberState(
  currentUser: AuthUser,
  hashProgramId: string | null,
  onState: (state: AppStatePayload) => void,
  onError: (error: Error) => void
): Unsubscribe {
  let org: OrgMeta = { orgName: 'SSF VNR Unit', openingBalance: 0, publicViewEnabled: true };
  let revision = 1;
  let customCategories: CustomCategories = { expense: [], income: [] };
  let programs: Program[] = [];
  let expenses: EntryRecord[] = [];
  let readyOrg = false;

  const emit = () => {
    if (!readyOrg) return;
    onState({
      revision,
      currentUser,
      org: { ...org },
      programs: [...programs],
      income: [],
      expenses: [...expenses].sort((a, b) => b.timestamp - a.timestamp),
      customCategories: { ...customCategories },
      userNames: { [currentUser.id]: currentUser.name },
    });
  };

  const wrapErr = (op: OperationType, path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (wrapped) {
      onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
    }
  };

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'meta', 'org'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          org = {
            orgName: typeof d.orgName === 'string' && d.orgName ? d.orgName : 'SSF VNR Unit',
            openingBalance: typeof d.openingBalance === 'number' ? d.openingBalance : 0,
            publicViewEnabled: d.publicViewEnabled !== false,
          };
          revision = typeof d.revision === 'number' ? d.revision : 1;
        }
        readyOrg = true;
        emit();
      },
      wrapErr(OperationType.GET, 'meta/org')
    )
  );

  if (currentUser.role === 'secretary') {
    unsubs.push(
      onSnapshot(
        doc(db, 'meta', 'categories'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            customCategories = {
              expense: Array.isArray(d.expense) ? d.expense.filter((x): x is string => typeof x === 'string') : [],
              income: Array.isArray(d.income) ? d.income.filter((x): x is string => typeof x === 'string') : [],
            };
          }
          emit();
        },
        wrapErr(OperationType.GET, 'meta/categories')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'expenses'), where('addedBy', '==', currentUser.id)),
        (snap) => {
          expenses = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              date: String(d.date || ''),
              amount: Number(d.amount) || 0,
              category: String(d.category || 'Other'),
              note: String(d.note || ''),
              programId: typeof d.programId === 'string' ? d.programId : null,
              addedBy: String(d.addedBy || ''),
              timestamp: typeof d.timestamp === 'number' ? d.timestamp : timestampToMillis(d.createdAt, 0),
            };
          });
          emit();
        },
        wrapErr(OperationType.LIST, 'expenses')
      )
    );

    if (hashProgramId && /^[a-zA-Z0-9_-]{1,128}$/.test(hashProgramId)) {
      unsubs.push(
        onSnapshot(
          doc(db, 'programs', hashProgramId),
          (snap) => {
            if (snap.exists()) {
              const d = snap.data();
              programs = [
                {
                  id: snap.id,
                  name: String(d.name || ''),
                  date: String(d.date || ''),
                  status: d.status === 'closed' ? 'closed' : 'open',
                  createdAt: timestampToMillis(d.createdAt, 0),
                  closedAt: typeof d.closedAt === 'number' ? d.closedAt : null,
                },
              ];
            } else {
              programs = [];
            }
            emit();
          },
          wrapErr(OperationType.GET, `programs/${hashProgramId}`)
        )
      );
    }
  }

  return () => {
    for (const u of unsubs) u();
  };
}

export function subscribeToPublicState(
  onPublic: (payload: PublicStatePayload) => void
): Unsubscribe {
  let org: OrgMeta = { orgName: 'SSF VNR Unit', openingBalance: 0, publicViewEnabled: true };
  let revision = 1;
  let programs: Program[] = [];
  let income: EntryRecord[] = [];
  let expenses: EntryRecord[] = [];
  let userNames: Record<string, string> = {};

  let dataUnsubs: Unsubscribe[] = [];
  let subscribedToData = false;

  const emit = () => {
    if (org.publicViewEnabled === false) {
      onPublic({
        enabled: false,
        orgName: org.orgName,
      });
      return;
    }
    onPublic({
      enabled: true,
      orgName: org.orgName,
      revision,
      org: { ...org },
      programs: [...programs].sort((a, b) => b.createdAt - a.createdAt),
      income: [...income].sort((a, b) => b.timestamp - a.timestamp),
      expenses: [...expenses].sort((a, b) => b.timestamp - a.timestamp),
      userNames: { ...userNames },
    });
  };

  const stopDataListeners = () => {
    for (const u of dataUnsubs) u();
    dataUnsubs = [];
    subscribedToData = false;
  };

  const startDataListeners = () => {
    if (subscribedToData) return;
    subscribedToData = true;

    dataUnsubs.push(
      onSnapshot(
        query(collection(db, 'programs'), where('isPublic', '==', true)),
        (snap) => {
          programs = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              name: String(d.name || ''),
              date: String(d.date || ''),
              status: d.status === 'closed' ? 'closed' : 'open',
              createdAt: timestampToMillis(d.createdAt, 0),
              closedAt: typeof d.closedAt === 'number' ? d.closedAt : null,
            };
          });
          emit();
        },
        () => {
          // Ignore if public view was just disabled
        }
      )
    );

    dataUnsubs.push(
      onSnapshot(
        query(collection(db, 'income'), where('isPublic', '==', true)),
        (snap) => {
          income = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              date: String(d.date || ''),
              amount: Number(d.amount) || 0,
              category: String(d.category || 'Other'),
              note: String(d.note || ''),
              programId: typeof d.programId === 'string' ? d.programId : null,
              addedBy: String(d.addedBy || ''),
              timestamp: typeof d.timestamp === 'number' ? d.timestamp : timestampToMillis(d.createdAt, 0),
            };
          });
          emit();
        },
        () => {}
      )
    );

    dataUnsubs.push(
      onSnapshot(
        query(collection(db, 'expenses'), where('isPublic', '==', true)),
        (snap) => {
          expenses = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              date: String(d.date || ''),
              amount: Number(d.amount) || 0,
              category: String(d.category || 'Other'),
              note: String(d.note || ''),
              programId: typeof d.programId === 'string' ? d.programId : null,
              addedBy: String(d.addedBy || ''),
              timestamp: typeof d.timestamp === 'number' ? d.timestamp : timestampToMillis(d.createdAt, 0),
            };
          });
          emit();
        },
        () => {}
      )
    );

    dataUnsubs.push(
      onSnapshot(
        query(collection(db, 'publicUsers'), where('isPublic', '==', true)),
        (snap) => {
          const map: Record<string, string> = {};
          for (const docSnap of snap.docs) {
            const d = docSnap.data();
            if (typeof d.name === 'string' && d.name.trim()) {
              map[docSnap.id] = d.name.trim();
            }
          }
          userNames = map;
          emit();
        },
        () => {}
      )
    );
  };

  const orgUnsub = onSnapshot(
    doc(db, 'meta', 'org'),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        org = {
          orgName: typeof d.orgName === 'string' && d.orgName ? d.orgName : 'SSF VNR Unit',
          openingBalance: typeof d.openingBalance === 'number' ? d.openingBalance : 0,
          publicViewEnabled: d.publicViewEnabled !== false,
        };
        revision = typeof d.revision === 'number' ? d.revision : 1;
      }
      if (org.publicViewEnabled !== false) {
        startDataListeners();
      } else {
        stopDataListeners();
      }
      emit();
    },
    () => {
      emit();
    }
  );

  return () => {
    orgUnsub();
    stopDataListeners();
  };
}

// =============================================================================
// CRUD Operations (Strictly matching firestore.rules schemas & action allowlists)
// =============================================================================

export async function createEntry(
  type: 'income' | 'expense',
  payload: {
    date: string;
    amount: number;
    category: string;
    note: string;
    programId: string | null;
  },
  currentUser: AuthUser,
  isPublic: boolean
): Promise<void> {
  const colName = type === 'income' ? 'income' : 'expenses';
  const id = makeDocId(type === 'income' ? 'inc' : 'exp');
  const amount = Math.round(Number(payload.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    throw new Error('Amount must be greater than ₹0.');
  }

  try {
    await setDoc(doc(db, colName, id), {
      id,
      date: sanitizeDate(payload.date),
      amount,
      category: clampStr(payload.category, 60, 'Other') || 'Other',
      note: clampStr(payload.note, 300),
      programId: payload.programId ? sanitizeId(payload.programId, 'prog') : null,
      addedBy: currentUser.id,
      isPublic,
      timestamp: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `${colName}/${id}`);
  }
}

export async function updateEntry(
  type: 'income' | 'expense',
  id: string,
  payload: {
    date: string;
    amount: number;
    category: string;
    note: string;
    programId: string | null;
  }
): Promise<void> {
  const colName = type === 'income' ? 'income' : 'expenses';
  const amount = Math.round(Number(payload.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    throw new Error('Amount must be greater than ₹0.');
  }

  try {
    await updateDoc(doc(db, colName, id), {
      date: sanitizeDate(payload.date),
      amount,
      category: clampStr(payload.category, 60, 'Other') || 'Other',
      note: clampStr(payload.note, 300),
      programId: payload.programId ? sanitizeId(payload.programId, 'prog') : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${colName}/${id}`);
  }
}

export async function deleteEntry(type: 'income' | 'expense', id: string): Promise<void> {
  const colName = type === 'income' ? 'income' : 'expenses';
  try {
    await deleteDoc(doc(db, colName, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${colName}/${id}`);
  }
}

export async function createProgram(
  payload: { name: string; date: string },
  isPublic: boolean
): Promise<void> {
  const id = makeDocId('prog');
  const name = clampStr(payload.name, 120);
  if (!name) throw new Error('Programme name is required.');

  try {
    await setDoc(doc(db, 'programs', id), {
      id,
      name,
      date: sanitizeDate(payload.date),
      status: 'open',
      isPublic,
      createdAt: serverTimestamp(),
      closedAt: null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `programs/${id}`);
  }
}

export async function updateProgramStatus(id: string, status: 'open' | 'closed'): Promise<void> {
  try {
    await updateDoc(doc(db, 'programs', id), {
      status,
      closedAt: status === 'closed' ? Date.now() : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `programs/${id}`);
  }
}

export async function deleteProgram(id: string): Promise<void> {
  try {
    const [incSnap, expSnap, loanSnap] = await Promise.all([
      getDocs(query(collection(db, 'income'), where('programId', '==', id))),
      getDocs(query(collection(db, 'expenses'), where('programId', '==', id))),
      getDocs(query(collection(db, 'loans'), where('programId', '==', id))),
    ]);

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (const d of incSnap.docs) {
      ops.push((b) => b.update(d.ref, { programId: null, updatedAt: serverTimestamp() }));
    }
    for (const d of expSnap.docs) {
      ops.push((b) => b.update(d.ref, { programId: null, updatedAt: serverTimestamp() }));
    }
    for (const d of loanSnap.docs) {
      ops.push((b) => b.update(d.ref, { programId: null, updatedAt: serverTimestamp() }));
    }
    ops.push((b) => b.delete(doc(db, 'programs', id)));
    await commitBatchedOps(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `programs/${id}`);
  }
}

export async function createLoan(
  payload: {
    name: string;
    source: 'committee' | 'outside';
    amount: number;
    date: string;
    programId: string | null;
    note: string;
  },
  currentUser: AuthUser
): Promise<void> {
  const id = makeDocId('loan');
  const name = clampStr(payload.name, 120);
  const amount = Math.round(Number(payload.amount) * 100) / 100;
  if (!name) throw new Error('Lender name is required.');
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    throw new Error('Loan amount must be greater than ₹0.');
  }

  try {
    await setDoc(doc(db, 'loans', id), {
      id,
      name,
      source: payload.source === 'committee' ? 'committee' : 'outside',
      amount,
      date: sanitizeDate(payload.date),
      programId: payload.programId ? sanitizeId(payload.programId, 'prog') : null,
      note: clampStr(payload.note, 300),
      addedBy: currentUser.id,
      timestamp: Date.now(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `loans/${id}`);
  }
}

export async function addLoanRepayment(
  loanId: string,
  payload: { amount: number; date: string }
): Promise<void> {
  const id = makeDocId('rep');
  const amount = Math.round(Number(payload.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) {
    throw new Error('Repayment amount must be greater than ₹0.');
  }

  try {
    await setDoc(doc(db, 'loans', loanId, 'repayments', id), {
      id,
      loanId,
      amount,
      date: sanitizeDate(payload.date),
      ts: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `loans/${loanId}/repayments/${id}`);
  }
}

export async function deleteLoan(loanId: string): Promise<void> {
  try {
    const repsSnap = await getDocs(collection(db, 'loans', loanId, 'repayments'));
    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
    for (const r of repsSnap.docs) {
      ops.push((b) => b.delete(r.ref));
    }
    ops.push((b) => b.delete(doc(db, 'loans', loanId)));
    await commitBatchedOps(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `loans/${loanId}`);
  }
}

export async function addCommitteeMember(name: string): Promise<void> {
  const cleaned = clampStr(name.replace(/\s+/g, ' '), 100);
  if (!cleaned) throw new Error('Enter a committee member name.');
  const id = makeDocId('mem');

  try {
    await setDoc(doc(db, 'committee', id), {
      id,
      name: cleaned,
      ts: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `committee/${id}`);
  }
}

export async function deleteCommitteeMember(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'committee', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `committee/${id}`);
  }
}

export async function addCustomCategory(
  type: 'income' | 'expense',
  name: string,
  currentCategories: CustomCategories
): Promise<string> {
  const cleaned = clampStr(name.replace(/\s+/g, ' '), 60);
  if (!cleaned) throw new Error('Category name is required.');

  const builtIns = (type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES) as readonly string[];
  const existingBuiltIn = builtIns.find((c) => c.toLowerCase() === cleaned.toLowerCase());
  if (existingBuiltIn) return existingBuiltIn;

  const list = type === 'income' ? currentCategories.income : currentCategories.expense;
  const existingCustom = list.find((c) => c.toLowerCase() === cleaned.toLowerCase());
  if (existingCustom) return existingCustom;

  if (list.length >= 50) {
    throw new Error(`Maximum of 50 custom ${type} categories reached.`);
  }

  const nextList = [...list, cleaned];
  try {
    await updateDoc(doc(db, 'meta', 'categories'), {
      [type]: nextList,
      updatedAt: serverTimestamp(),
    });
    return cleaned;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'meta/categories');
  }
}

export async function deleteCustomCategory(
  type: 'income' | 'expense',
  name: string,
  currentCategories: CustomCategories
): Promise<void> {
  const list = type === 'income' ? currentCategories.income : currentCategories.expense;
  const nextList = list.filter((c) => c.toLowerCase() !== name.trim().toLowerCase());
  try {
    await updateDoc(doc(db, 'meta', 'categories'), {
      [type]: nextList,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'meta/categories');
  }
}

export async function updateOrg(
  payload: { orgName: string; openingBalance: number },
  currentRevision: number
): Promise<void> {
  const orgName = clampStr(payload.orgName, 100);
  if (!orgName) throw new Error('Organisation name cannot be empty.');
  const openingBalance = Number(payload.openingBalance);
  if (!Number.isFinite(openingBalance) || openingBalance < -1000000000 || openingBalance > 1000000000) {
    throw new Error('Opening balance must be a valid number.');
  }

  try {
    await updateDoc(doc(db, 'meta', 'org'), {
      orgName,
      openingBalance,
      revision: Math.max(1, currentRevision + 1),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'meta/org');
  }
}

export async function setPublicViewEnabled(
  enabled: boolean,
  currentRevision: number
): Promise<void> {
  try {
    const [progSnap, incSnap, expSnap, pubSnap] = await Promise.all([
      getDocs(collection(db, 'programs')),
      getDocs(collection(db, 'income')),
      getDocs(collection(db, 'expenses')),
      getDocs(collection(db, 'publicUsers')),
    ]);

    const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [
      (b) =>
        b.update(doc(db, 'meta', 'org'), {
          publicViewEnabled: enabled,
          revision: Math.max(1, currentRevision + 1),
          updatedAt: serverTimestamp(),
        }),
    ];

    for (const d of progSnap.docs) {
      ops.push((b) => b.update(d.ref, { isPublic: enabled, updatedAt: serverTimestamp() }));
    }
    for (const d of incSnap.docs) {
      ops.push((b) => b.update(d.ref, { isPublic: enabled, updatedAt: serverTimestamp() }));
    }
    for (const d of expSnap.docs) {
      ops.push((b) => b.update(d.ref, { isPublic: enabled, updatedAt: serverTimestamp() }));
    }
    for (const d of pubSnap.docs) {
      ops.push((b) => b.update(d.ref, { isPublic: enabled, updatedAt: serverTimestamp() }));
    }

    await commitBatchedOps(ops);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'meta/org');
  }
}

export async function inviteUser(
  payload: { email: string; name: string; role: 'secretary' | 'viewer' },
  currentUser: AuthUser
): Promise<void> {
  const email = payload.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) {
    throw new Error('Enter a valid email address.');
  }
  if (email === ADMIN_EMAIL) {
    throw new Error('This email is already the Finance Admin.');
  }

  const name = clampStr(payload.name || email.split('@')[0], 80, 'Member') || 'Member';
  const role: 'secretary' | 'viewer' = payload.role === 'secretary' ? 'secretary' : 'viewer';

  try {
    const existingSnap = await getDocs(query(collection(db, 'invites'), where('email', '==', email)));
    if (!existingSnap.empty) {
      const existingDoc = existingSnap.docs[0];
      await updateDoc(existingDoc.ref, {
        name,
        role,
        updatedAt: serverTimestamp(),
      });
      return;
    }

    const id = makeDocId('inv');
    await setDoc(doc(db, 'invites', id), {
      id,
      email,
      name,
      role,
      createdBy: currentUser.id,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'invites');
  }
}

export async function removeInvitedUser(inviteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'invites', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `invites/${inviteId}`);
  }
}

// =============================================================================
// Cloud Saved Receipts & Sent Receipt History
// =============================================================================

export async function upsertSavedReceipt(
  record: SavedReceiptRecord,
  isExisting: boolean
): Promise<void> {
  const id = sanitizeId(record.id, 'rcpt');
  const data = {
    receiptNumber: clampStr(record.receiptNumber, 40, 'ssfvnr0001') || 'ssfvnr0001',
    amount: Math.max(0, Math.min(100000000, Math.round(Number(record.amount || 0) * 100) / 100)),
    paymentMode: record.paymentMode === 'UPI' ? 'UPI' : 'CASH',
    itemGiven: clampStr(record.itemGiven, 100),
    programId: clampStr(record.programId, 128),
    programName: clampStr(record.programName, 120),
    donorName: clampStr(record.donorName, 120),
    donorPhone: clampStr(record.donorPhone, 30),
    donorArea: clampStr(record.donorArea, 120),
    collectionDate: sanitizeDate(record.collectionDate),
    collectionTime: clampStr(record.collectionTime, 10),
    collectedBy: clampStr(record.collectedBy, 100),
    recordedToLedger: Boolean(record.recordedToLedger),
    savedAt: typeof record.savedAt === 'number' && record.savedAt >= 0 ? record.savedAt : Date.now(),
  };

  try {
    if (isExisting) {
      await updateDoc(doc(db, 'savedReceipts', id), {
        ...data,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'savedReceipts', id), {
        id,
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isExisting ? OperationType.UPDATE : OperationType.CREATE, `savedReceipts/${id}`);
  }
}

export async function markSavedReceiptRecorded(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'savedReceipts', id), {
      recordedToLedger: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `savedReceipts/${id}`);
  }
}

export async function deleteSavedReceiptCloud(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'savedReceipts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `savedReceipts/${id}`);
  }
}

export async function upsertSentReceipt(
  item: SentReceiptHistoryItem,
  isExisting: boolean
): Promise<void> {
  const id = sanitizeId(item.id, 'sent');
  const common = {
    amount: Math.max(0, Math.min(100000000, Math.round(Number(item.amount || 0) * 100) / 100)),
    paymentMode: item.paymentMode === 'UPI' ? 'UPI' : 'CASH',
    itemGiven: clampStr(item.itemGiven, 100),
    programName: clampStr(item.programName, 120),
    donorName: clampStr(item.donorName, 120),
    donorPhone: clampStr(item.donorPhone, 30),
    donorArea: clampStr(item.donorArea, 120),
    collectionDate: sanitizeDate(item.collectionDate),
    collectionTime: clampStr(item.collectionTime, 10),
    collectedBy: clampStr(item.collectedBy, 100),
    originalWhatsAppUrl: sanitizeWhatsAppUrl(item.originalWhatsAppUrl),
    receiptText: clampStr(item.receiptText, 2500),
    resendCount: Math.max(0, Math.min(100000, Math.floor(Number(item.resendCount || 0)))),
    lastResentAt: typeof item.lastResentAt === 'number' && item.lastResentAt >= 0 ? item.lastResentAt : null,
  };

  try {
    if (isExisting) {
      await updateDoc(doc(db, 'sentReceipts', id), {
        ...common,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'sentReceipts', id), {
        id,
        receiptNumber: clampStr(item.receiptNumber, 40, 'ssfvnr0001') || 'ssfvnr0001',
        ...common,
        sentTo: item.sentTo === 'finance_group' ? 'finance_group' : 'donor',
        sentAt: typeof item.sentAt === 'number' && item.sentAt >= 0 ? item.sentAt : Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isExisting ? OperationType.UPDATE : OperationType.CREATE, `sentReceipts/${id}`);
  }
}

export async function incrementSentReceiptResendCloud(
  id: string,
  nextResendCount: number,
  resentAt: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'sentReceipts', id), {
      resendCount: Math.max(0, Math.min(100000, Math.floor(nextResendCount))),
      lastResentAt: resentAt,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sentReceipts/${id}`);
  }
}

export async function deleteSentReceiptCloud(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'sentReceipts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sentReceipts/${id}`);
  }
}

// =============================================================================
// Backup Restore & Legacy Browser Data Import
// =============================================================================

export async function restoreDatabaseSnapshot(
  snapshot: DatabaseSnapshot,
  currentUser: AuthUser,
  currentRevision: number
): Promise<void> {
  const isPublic = snapshot.org.publicViewEnabled !== false;

  try {
    // 1. Delete existing operational documents cleanly
    const [progSnap, incSnap, expSnap, loanSnap, commSnap] = await Promise.all([
      getDocs(collection(db, 'programs')),
      getDocs(collection(db, 'income')),
      getDocs(collection(db, 'expenses')),
      getDocs(collection(db, 'loans')),
      getDocs(collection(db, 'committee')),
    ]);

    const deleteOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];
    for (const d of incSnap.docs) deleteOps.push((b) => b.delete(d.ref));
    for (const d of expSnap.docs) deleteOps.push((b) => b.delete(d.ref));
    for (const loanDoc of loanSnap.docs) {
      const reps = await getDocs(collection(db, 'loans', loanDoc.id, 'repayments'));
      for (const r of reps.docs) deleteOps.push((b) => b.delete(r.ref));
      deleteOps.push((b) => b.delete(loanDoc.ref));
    }
    for (const d of commSnap.docs) deleteOps.push((b) => b.delete(d.ref));
    for (const d of progSnap.docs) deleteOps.push((b) => b.delete(d.ref));
    if (deleteOps.length > 0) {
      await commitBatchedOps(deleteOps);
    }

    // 2. Write meta/org, meta/categories, and programs FIRST (so programId refs exist)
    const programIdMap = new Map<string, string>();
    const phase1Ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [
      (b) =>
        b.update(doc(db, 'meta', 'org'), {
          orgName: clampStr(snapshot.org.orgName, 100, 'SSF VNR Unit') || 'SSF VNR Unit',
          openingBalance: Number.isFinite(snapshot.org.openingBalance) ? snapshot.org.openingBalance : 0,
          publicViewEnabled: isPublic,
          revision: Math.max(currentRevision + 1, (snapshot.revision || 1) + 1),
          updatedAt: serverTimestamp(),
        }),
      (b) =>
        b.update(doc(db, 'meta', 'categories'), {
          expense: (snapshot.customCategories?.expense || [])
            .map((c) => clampStr(c, 60))
            .filter(Boolean)
            .slice(0, 50),
          income: (snapshot.customCategories?.income || [])
            .map((c) => clampStr(c, 60))
            .filter(Boolean)
            .slice(0, 50),
          updatedAt: serverTimestamp(),
        }),
    ];

    for (const p of snapshot.programs || []) {
      const safeId = sanitizeId(p.id, 'prog');
      programIdMap.set(p.id, safeId);
      phase1Ops.push((b) =>
        b.set(doc(db, 'programs', safeId), {
          id: safeId,
          name: clampStr(p.name, 120, 'Programme') || 'Programme',
          date: sanitizeDate(p.date),
          status: p.status === 'closed' ? 'closed' : 'open',
          isPublic,
          createdAt: serverTimestamp(),
          closedAt: typeof p.closedAt === 'number' && p.closedAt >= 0 ? p.closedAt : null,
          updatedAt: serverTimestamp(),
        })
      );
    }
    await commitBatchedOps(phase1Ops);

    // 3. Write income, expenses, loans + repayments, and committee
    const phase2Ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

    for (const inc of snapshot.income || []) {
      const amount = Math.round(Number(inc.amount) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) continue;
      const safeId = sanitizeId(inc.id, 'inc');
      const linkedProg = inc.programId && programIdMap.has(inc.programId) ? programIdMap.get(inc.programId)! : null;
      phase2Ops.push((b) =>
        b.set(doc(db, 'income', safeId), {
          id: safeId,
          date: sanitizeDate(inc.date),
          amount,
          category: clampStr(inc.category, 60, 'Other') || 'Other',
          note: clampStr(inc.note, 300),
          programId: linkedProg,
          addedBy: currentUser.id,
          isPublic,
          timestamp: typeof inc.timestamp === 'number' && inc.timestamp >= 0 ? inc.timestamp : Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    for (const exp of snapshot.expenses || []) {
      const amount = Math.round(Number(exp.amount) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) continue;
      const safeId = sanitizeId(exp.id, 'exp');
      const linkedProg = exp.programId && programIdMap.has(exp.programId) ? programIdMap.get(exp.programId)! : null;
      phase2Ops.push((b) =>
        b.set(doc(db, 'expenses', safeId), {
          id: safeId,
          date: sanitizeDate(exp.date),
          amount,
          category: clampStr(exp.category, 60, 'Other') || 'Other',
          note: clampStr(exp.note, 300),
          programId: linkedProg,
          addedBy: currentUser.id,
          isPublic,
          timestamp: typeof exp.timestamp === 'number' && exp.timestamp >= 0 ? exp.timestamp : Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }

    for (const loan of snapshot.loans || []) {
      const amount = Math.round(Number(loan.amount) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) continue;
      const safeLoanId = sanitizeId(loan.id, 'loan');
      const linkedProg = loan.programId && programIdMap.has(loan.programId) ? programIdMap.get(loan.programId)! : null;
      phase2Ops.push((b) =>
        b.set(doc(db, 'loans', safeLoanId), {
          id: safeLoanId,
          name: clampStr(loan.name, 120, 'Lender') || 'Lender',
          source: loan.source === 'committee' ? 'committee' : 'outside',
          amount,
          date: sanitizeDate(loan.date),
          programId: linkedProg,
          note: clampStr(loan.note, 300),
          addedBy: currentUser.id,
          timestamp: typeof loan.timestamp === 'number' && loan.timestamp >= 0 ? loan.timestamp : Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      for (const rep of loan.repayments || []) {
        const repAmt = Math.round(Number(rep.amount) * 100) / 100;
        if (!Number.isFinite(repAmt) || repAmt <= 0 || repAmt > 100000000) continue;
        const safeRepId = sanitizeId(rep.id, 'rep');
        phase2Ops.push((b) =>
          b.set(doc(db, 'loans', safeLoanId, 'repayments', safeRepId), {
            id: safeRepId,
            loanId: safeLoanId,
            amount: repAmt,
            date: sanitizeDate(rep.date),
            ts: typeof rep.ts === 'number' && rep.ts >= 0 ? rep.ts : Date.now(),
            createdAt: serverTimestamp(),
          })
        );
      }
    }

    for (const member of snapshot.committee || []) {
      const name = clampStr(member.name, 100);
      if (!name) continue;
      const safeId = sanitizeId(member.id, 'mem');
      phase2Ops.push((b) =>
        b.set(doc(db, 'committee', safeId), {
          id: safeId,
          name,
          ts: typeof member.ts === 'number' && member.ts >= 0 ? member.ts : Date.now(),
          createdAt: serverTimestamp(),
        })
      );
    }

    if (phase2Ops.length > 0) {
      await commitBatchedOps(phase2Ops);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'restoreDatabaseSnapshot');
  }
}

export interface LegacyLocalSummary {
  entriesCount: number;
  programsCount: number;
  loansCount: number;
  savedReceiptsCount: number;
  sentReceiptsCount: number;
}

export function detectLegacyLocalBrowserData(): LegacyLocalSummary | null {
  try {
    const rawDb = localStorage.getItem(LEGACY_LOCAL_DB_KEY);
    let entriesCount = 0;
    let programsCount = 0;
    let loansCount = 0;

    if (rawDb) {
      const parsed = JSON.parse(rawDb);
      if (parsed && typeof parsed === 'object') {
        entriesCount =
          (Array.isArray(parsed.income) ? parsed.income.length : 0) +
          (Array.isArray(parsed.expenses) ? parsed.expenses.length : 0);
        programsCount = Array.isArray(parsed.programs) ? parsed.programs.length : 0;
        loansCount = Array.isArray(parsed.loans) ? parsed.loans.length : 0;
      }
    }

    const savedReceiptsCount = loadSavedReceipts().length;
    const sentReceiptsCount = loadSentReceiptHistory().length;

    if (
      entriesCount === 0 &&
      programsCount === 0 &&
      loansCount === 0 &&
      savedReceiptsCount === 0 &&
      sentReceiptsCount === 0
    ) {
      return null;
    }

    return {
      entriesCount,
      programsCount,
      loansCount,
      savedReceiptsCount,
      sentReceiptsCount,
    };
  } catch {
    return null;
  }
}

export async function importLegacyLocalBrowserData(
  currentUser: AuthUser,
  isPublic: boolean,
  existingSavedIds: Set<string>,
  existingSentIds: Set<string>
): Promise<{ importedCount: number }> {
  let importedCount = 0;

  try {
    const rawDb = localStorage.getItem(LEGACY_LOCAL_DB_KEY);
    if (rawDb) {
      const parsed = JSON.parse(rawDb);
      const programIdMap = new Map<string, string>();
      const progOps: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

      if (Array.isArray(parsed?.programs)) {
        for (const p of parsed.programs) {
          const safeId = sanitizeId(p.id, 'prog');
          programIdMap.set(String(p.id || ''), safeId);
          progOps.push((b) =>
            b.set(doc(db, 'programs', safeId), {
              id: safeId,
              name: clampStr(p.name, 120, 'Programme') || 'Programme',
              date: sanitizeDate(p.date),
              status: p.status === 'closed' ? 'closed' : 'open',
              isPublic,
              createdAt: serverTimestamp(),
              closedAt: typeof p.closedAt === 'number' && p.closedAt >= 0 ? p.closedAt : null,
              updatedAt: serverTimestamp(),
            })
          );
          importedCount += 1;
        }
      }
      if (progOps.length > 0) await commitBatchedOps(progOps);

      const ops: Array<(b: ReturnType<typeof writeBatch>) => void> = [];

      if (Array.isArray(parsed?.income)) {
        for (const inc of parsed.income) {
          const amount = Math.round(Number(inc.amount) * 100) / 100;
          if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) continue;
          const safeId = sanitizeId(inc.id, 'inc');
          const linkedProg = inc.programId && programIdMap.has(inc.programId) ? programIdMap.get(inc.programId)! : null;
          ops.push((b) =>
            b.set(doc(db, 'income', safeId), {
              id: safeId,
              date: sanitizeDate(inc.date),
              amount,
              category: clampStr(inc.category, 60, 'Other') || 'Other',
              note: clampStr(inc.note, 300),
              programId: linkedProg,
              addedBy: currentUser.id,
              isPublic,
              timestamp: typeof inc.timestamp === 'number' && inc.timestamp >= 0 ? inc.timestamp : Date.now(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
          importedCount += 1;
        }
      }

      if (Array.isArray(parsed?.expenses)) {
        for (const exp of parsed.expenses) {
          const amount = Math.round(Number(exp.amount) * 100) / 100;
          if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) continue;
          const safeId = sanitizeId(exp.id, 'exp');
          const linkedProg = exp.programId && programIdMap.has(exp.programId) ? programIdMap.get(exp.programId)! : null;
          ops.push((b) =>
            b.set(doc(db, 'expenses', safeId), {
              id: safeId,
              date: sanitizeDate(exp.date),
              amount,
              category: clampStr(exp.category, 60, 'Other') || 'Other',
              note: clampStr(exp.note, 300),
              programId: linkedProg,
              addedBy: currentUser.id,
              isPublic,
              timestamp: typeof exp.timestamp === 'number' && exp.timestamp >= 0 ? exp.timestamp : Date.now(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
          importedCount += 1;
        }
      }

      if (Array.isArray(parsed?.loans)) {
        for (const loan of parsed.loans) {
          const amount = Math.round(Number(loan.amount) * 100) / 100;
          if (!Number.isFinite(amount) || amount <= 0 || amount > 100000000) continue;
          const safeLoanId = sanitizeId(loan.id, 'loan');
          const linkedProg = loan.programId && programIdMap.has(loan.programId) ? programIdMap.get(loan.programId)! : null;
          ops.push((b) =>
            b.set(doc(db, 'loans', safeLoanId), {
              id: safeLoanId,
              name: clampStr(loan.name, 120, 'Lender') || 'Lender',
              source: loan.source === 'committee' ? 'committee' : 'outside',
              amount,
              date: sanitizeDate(loan.date),
              programId: linkedProg,
              note: clampStr(loan.note, 300),
              addedBy: currentUser.id,
              timestamp: typeof loan.timestamp === 'number' && loan.timestamp >= 0 ? loan.timestamp : Date.now(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
          importedCount += 1;

          if (Array.isArray(loan.repayments)) {
            for (const rep of loan.repayments) {
              const repAmt = Math.round(Number(rep.amount) * 100) / 100;
              if (!Number.isFinite(repAmt) || repAmt <= 0 || repAmt > 100000000) continue;
              const safeRepId = sanitizeId(rep.id, 'rep');
              ops.push((b) =>
                b.set(doc(db, 'loans', safeLoanId, 'repayments', safeRepId), {
                  id: safeRepId,
                  loanId: safeLoanId,
                  amount: repAmt,
                  date: sanitizeDate(rep.date),
                  ts: typeof rep.ts === 'number' && rep.ts >= 0 ? rep.ts : Date.now(),
                  createdAt: serverTimestamp(),
                })
              );
            }
          }
        }
      }

      if (Array.isArray(parsed?.committee)) {
        for (const member of parsed.committee) {
          const name = clampStr(member.name, 100);
          if (!name) continue;
          const safeId = sanitizeId(member.id, 'mem');
          ops.push((b) =>
            b.set(doc(db, 'committee', safeId), {
              id: safeId,
              name,
              ts: typeof member.ts === 'number' && member.ts >= 0 ? member.ts : Date.now(),
              createdAt: serverTimestamp(),
            })
          );
          importedCount += 1;
        }
      }

      if (ops.length > 0) await commitBatchedOps(ops);
    }

    // Import saved receipts & sent history from localStorage
    const localSaved = loadSavedReceipts();
    for (const r of localSaved) {
      const safeId = sanitizeId(r.id, 'rcpt');
      if (!existingSavedIds.has(safeId)) {
        await upsertSavedReceipt({ ...r, id: safeId }, false);
        importedCount += 1;
      }
    }

    const localSent = loadSentReceiptHistory();
    for (const s of localSent) {
      const safeId = sanitizeId(s.id, 'sent');
      if (!existingSentIds.has(safeId)) {
        await upsertSentReceipt({ ...s, id: safeId }, false);
        importedCount += 1;
      }
    }

    // Clear imported legacy keys so banner doesn't repeat
    try {
      localStorage.removeItem(LEGACY_LOCAL_DB_KEY);
      localStorage.removeItem(SAVED_RECEIPTS_STORAGE_KEY);
      localStorage.removeItem(RECEIPT_HISTORY_STORAGE_KEY);
    } catch {
      // ignore
    }

    return { importedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'importLegacyLocalBrowserData');
  }
}
