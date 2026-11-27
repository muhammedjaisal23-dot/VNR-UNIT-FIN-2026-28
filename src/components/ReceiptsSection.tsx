import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  BookmarkPlus,
  BookPlus,
  Check,
  Clock,
  Copy,
  MessageCircle,
  Plus,
  RefreshCw,
  Share2,
  Smartphone,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { Program } from '../types';
import { formatINR, getTodayISO } from '../utils/format';
import {
  buildDonorReceiptText,
  buildDonorWhatsAppHref,
  buildFinanceGroupText,
  buildFinanceGroupWhatsAppHref,
  copyTextSafe,
  formatTime12h,
  getHighestSavedReceiptSeq,
  loadSavedReceipts,
  loadSentReceiptHistory,
  saveSavedReceipts,
  saveSentReceiptHistory,
  type PaymentMode,
  type SavedReceiptRecord,
  type SentReceiptHistoryItem,
} from '../utils/receiptHelpers';
import { SavedReceiptsList } from './SavedReceiptsList';
import { ReceiptHistorySection } from './ReceiptHistorySection';

export type { PaymentMode };

interface ReceiptsSectionProps {
  orgName: string;
  collectorName: string;
  openPrograms: Program[];
  highestReceiptSeq?: number;
  cloudSavedReceipts?: SavedReceiptRecord[];
  cloudSentHistory?: SentReceiptHistoryItem[];
  onCloudUpsertSavedReceipt?: (record: SavedReceiptRecord, isExisting: boolean) => Promise<void>;
  onCloudMarkSavedReceiptRecorded?: (id: string) => Promise<void>;
  onCloudDeleteSavedReceipt?: (id: string) => Promise<void>;
  onCloudUpsertSentReceipt?: (item: SentReceiptHistoryItem, isExisting: boolean) => Promise<void>;
  onCloudIncrementSentResend?: (id: string, nextCount: number, resentAt: number) => Promise<void>;
  onCloudDeleteSentReceipt?: (id: string) => Promise<void>;
  onRecordToLedger?: (payload: {
    date: string;
    amount: number;
    category: string;
    note: string;
    programId: string | null;
  }) => Promise<void>;
}

const QUICK_ADD_AMOUNTS = [100, 250, 500, 1000, 2000, 5000] as const;
const CUSTOM_ITEMS_STORAGE_KEY = 'ssf-vnr-receipt-custom-items';
const DONOR_HISTORY_STORAGE_KEY = 'ssf-vnr-receipt-donor-history';
const RECEIPT_DRAFT_STORAGE_KEY = 'ssf-vnr-receipt-draft';
const RECEIPT_COUNTER_STORAGE_KEY = 'ssf-vnr-receipt-next-seq';
const RECEIPT_PREFIX = 'ssfvnr';
const MAX_DONOR_HISTORY = 50;
const DEFAULT_ITEMS = ['Donation'] as const;

interface DonorHistoryEntry {
  id: string;
  name: string;
  phone: string;
  area: string;
  lastUsedAt: number;
}

interface ReceiptDraftPayload {
  amountInput: string;
  paymentMode: PaymentMode;
  itemGivenEnabled: boolean;
  itemGiven: string;
  receiptNumber: string;
  donorName: string;
  donorPhone: string;
  donorArea: string;
  collectionDate: string;
  collectionTime: string;
  collectedBy: string;
  programId: string;
}

interface ReceiptDraft extends ReceiptDraftPayload {
  savedAt: number;
}

function hasMeaningfulDraftContent(draft: ReceiptDraftPayload): boolean {
  return Boolean(
    draft.amountInput.trim() ||
      draft.donorName.trim() ||
      draft.donorPhone.trim() ||
      draft.donorArea.trim() ||
      (draft.itemGivenEnabled && draft.itemGiven.trim()) ||
      draft.programId.trim() ||
      draft.paymentMode !== 'CASH'
  );
}

function isLegacyReceiptNumber(value: string): boolean {
  return /^SD-\d{4}-\d+$/i.test(value.trim());
}

function loadReceiptDraft(): ReceiptDraft | null {
  try {
    const raw = localStorage.getItem(RECEIPT_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;

    const rawReceiptNumber = typeof parsed.receiptNumber === 'string' ? parsed.receiptNumber.trim() : '';
    const migratedReceiptNumber = isLegacyReceiptNumber(rawReceiptNumber) ? '' : rawReceiptNumber;

    const draft: ReceiptDraft = {
      amountInput: typeof parsed.amountInput === 'string' ? parsed.amountInput : '',
      paymentMode: parsed.paymentMode === 'UPI' ? 'UPI' : 'CASH',
      itemGivenEnabled: Boolean(parsed.itemGivenEnabled),
      itemGiven: typeof parsed.itemGiven === 'string' ? parsed.itemGiven : '',
      receiptNumber: migratedReceiptNumber,
      donorName: typeof parsed.donorName === 'string' ? parsed.donorName : '',
      donorPhone: typeof parsed.donorPhone === 'string' ? parsed.donorPhone : '',
      donorArea: typeof parsed.donorArea === 'string' ? parsed.donorArea : '',
      collectionDate: typeof parsed.collectionDate === 'string' ? parsed.collectionDate : '',
      collectionTime: typeof parsed.collectionTime === 'string' ? parsed.collectionTime : '',
      collectedBy: typeof parsed.collectedBy === 'string' ? parsed.collectedBy : '',
      programId: typeof parsed.programId === 'string' ? parsed.programId : '',
      savedAt: typeof parsed.savedAt === 'number' && Number.isFinite(parsed.savedAt) ? parsed.savedAt : Date.now(),
    };

    if (!hasMeaningfulDraftContent(draft)) {
      localStorage.removeItem(RECEIPT_DRAFT_STORAGE_KEY);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

function saveReceiptDraft(draft: ReceiptDraft) {
  try {
    localStorage.setItem(RECEIPT_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
}

function clearReceiptDraft() {
  try {
    localStorage.removeItem(RECEIPT_DRAFT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function formatDraftTimestamp(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const timeStr = formatTime12h(`${hh}:${mm}`);
  const now = new Date();
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isSameDay) return timeStr;
  const dateStr = date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
  return `${dateStr}, ${timeStr}`;
}

function loadDonorHistory(): DonorHistoryEntry[] {
  try {
    const raw = localStorage.getItem(DONOR_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is DonorHistoryEntry =>
          item &&
          typeof item === 'object' &&
          typeof item.name === 'string' &&
          item.name.trim().length > 0
      )
      .map((item) => ({
        id:
          typeof item.id === 'string' && item.id
            ? item.id
            : `${item.name.toLowerCase()}-${item.phone || ''}`,
        name: item.name.trim(),
        phone: typeof item.phone === 'string' ? item.phone.trim() : '',
        area: typeof item.area === 'string' ? item.area.trim() : '',
        lastUsedAt: typeof item.lastUsedAt === 'number' ? item.lastUsedAt : 0,
      }))
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, MAX_DONOR_HISTORY);
  } catch {
    return [];
  }
}

function saveDonorHistory(entries: DonorHistoryEntry[]) {
  try {
    localStorage.setItem(DONOR_HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_DONOR_HISTORY)));
  } catch {
    // ignore storage errors
  }
}

function loadSavedItems(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_ITEMS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_ITEMS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_ITEMS];
    const cleaned = parsed
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());
    if (!cleaned.some((i) => i.toLowerCase() === 'donation')) {
      return ['Donation', ...cleaned];
    }
    return cleaned;
  } catch {
    return [...DEFAULT_ITEMS];
  }
}

function saveItemsList(items: string[]) {
  try {
    localStorage.setItem(CUSTOM_ITEMS_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

function getCurrentTimeHHMM(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatReceiptNumber(seq: number): string {
  const safeSeq = Number.isFinite(seq) && seq >= 1 ? Math.floor(seq) : 1;
  return `${RECEIPT_PREFIX}${String(safeSeq).padStart(4, '0')}`;
}

function parseReceiptSeq(value: string): number | null {
  const match = value.trim().match(/^ssfvnr(\d+)$/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 1 ? Math.floor(num) : null;
}

function loadNextReceiptSeq(): number {
  try {
    const raw = localStorage.getItem(RECEIPT_COUNTER_STORAGE_KEY);
    if (!raw) return 1;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : 1;
  } catch {
    return 1;
  }
}

function saveNextReceiptSeq(nextSeq: number) {
  try {
    const safeSeq = Number.isFinite(nextSeq) && nextSeq >= 1 ? Math.floor(nextSeq) : 1;
    localStorage.setItem(RECEIPT_COUNTER_STORAGE_KEY, String(safeSeq));
  } catch {
    // ignore storage errors
  }
}

function getNextReceiptNumber(highestLedgerSeq = 0): string {
  const nextSeq = Math.max(loadNextReceiptSeq(), Math.max(0, highestLedgerSeq) + 1);
  return formatReceiptNumber(nextSeq);
}

function markReceiptNumberUsed(currentReceiptNo: string, highestLedgerSeq = 0) {
  const currentSeq = parseReceiptSeq(currentReceiptNo);
  const storedNext = Math.max(loadNextReceiptSeq(), Math.max(0, highestLedgerSeq) + 1);
  if (currentSeq !== null && currentSeq >= storedNext) {
    saveNextReceiptSeq(currentSeq + 1);
  } else if (storedNext > loadNextReceiptSeq()) {
    saveNextReceiptSeq(storedNext);
  }
}

export function ReceiptsSection({
  orgName,
  collectorName,
  openPrograms,
  highestReceiptSeq = 0,
  cloudSavedReceipts,
  cloudSentHistory,
  onCloudUpsertSavedReceipt,
  onCloudMarkSavedReceiptRecorded,
  onCloudDeleteSavedReceipt,
  onCloudUpsertSentReceipt,
  onCloudIncrementSentResend,
  onCloudDeleteSentReceipt,
  onRecordToLedger,
}: ReceiptsSectionProps) {
  const safeOrgName = orgName.trim() || 'SSF VNR Unit';
  const isCloudMode = Boolean(cloudSavedReceipts && cloudSentHistory);

  const [activeTab, setActiveTab] = useState<'new' | 'saved' | 'history'>('new');
  const [localSavedReceipts, setLocalSavedReceipts] = useState<SavedReceiptRecord[]>(() =>
    loadSavedReceipts()
  );
  const [localSentHistory, setLocalSentHistory] = useState<SentReceiptHistoryItem[]>(() =>
    loadSentReceiptHistory()
  );

  const savedReceipts = isCloudMode ? cloudSavedReceipts! : localSavedReceipts;
  const sentHistory = isCloudMode ? cloudSentHistory! : localSentHistory;

  const effectiveHighestSeq = useMemo(() => {
    let maxHistorySeq = 0;
    for (const h of sentHistory) {
      const seq = parseReceiptSeq(h.receiptNumber);
      if (seq !== null && seq > maxHistorySeq) maxHistorySeq = seq;
    }
    return Math.max(highestReceiptSeq, getHighestSavedReceiptSeq(savedReceipts), maxHistorySeq);
  }, [highestReceiptSeq, savedReceipts, sentHistory]);

  const [initialDraft] = useState<ReceiptDraft | null>(() => loadReceiptDraft());

  // Start completely blank unless an unfinished draft is restored from localStorage
  const [amountInput, setAmountInput] = useState<string>(() => initialDraft?.amountInput ?? '');
  const [customAddInput, setCustomAddInput] = useState<string>('');
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(() => initialDraft?.paymentMode ?? 'CASH');
  const [itemGivenEnabled, setItemGivenEnabled] = useState<boolean>(
    () => initialDraft?.itemGivenEnabled ?? false
  );
  const [itemGiven, setItemGiven] = useState<string>(() => initialDraft?.itemGiven ?? '');
  const [savedItems, setSavedItems] = useState<string[]>(() => loadSavedItems());
  const [newItemInput, setNewItemInput] = useState<string>('');
  const [receiptNumber, setReceiptNumber] = useState<string>(() => {
    const draftNo = initialDraft?.receiptNumber?.trim() || '';
    if (draftNo && !isLegacyReceiptNumber(draftNo)) return draftNo;
    return getNextReceiptNumber(Math.max(highestReceiptSeq, getHighestSavedReceiptSeq(savedReceipts)));
  });

  // Donor Information (empty by default, or restored from draft)
  const [donorName, setDonorName] = useState<string>(() => initialDraft?.donorName ?? '');
  const [donorPhone, setDonorPhone] = useState<string>(() => initialDraft?.donorPhone ?? '');
  const [donorArea, setDonorArea] = useState<string>(() => initialDraft?.donorArea ?? '');
  const [donorHistory, setDonorHistory] = useState<DonorHistoryEntry[]>(() => loadDonorHistory());
  const [donorDropdownOpen, setDonorDropdownOpen] = useState<boolean>(false);
  const [highlightedDonorIdx, setHighlightedDonorIdx] = useState<number>(-1);
  const [donorSavedNotice, setDonorSavedNotice] = useState<boolean>(false);
  const donorComboRef = useRef<HTMLDivElement | null>(null);

  // Collection Details
  const [collectionDate, setCollectionDate] = useState<string>(
    () => initialDraft?.collectionDate || getTodayISO()
  );
  const [collectionTime, setCollectionTime] = useState<string>(
    () => initialDraft?.collectionTime || getCurrentTimeHHMM()
  );
  const [collectedBy, setCollectedBy] = useState<string>(() =>
    initialDraft ? initialDraft.collectedBy : collectorName || ''
  );
  const [programId, setProgramId] = useState<string>(() =>
    initialDraft && openPrograms.some((p) => p.id === initialDraft.programId)
      ? initialDraft.programId
      : ''
  );

  // Draft persistence state
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(() => initialDraft?.savedAt ?? null);
  const [draftRestored, setDraftRestored] = useState<boolean>(() => initialDraft !== null);
  const lastSyncedDraftJsonRef = useRef<string | null>(
    initialDraft
      ? JSON.stringify({
          amountInput,
          paymentMode,
          itemGivenEnabled,
          itemGiven,
          receiptNumber,
          donorName,
          donorPhone,
          donorArea,
          collectionDate,
          collectionTime,
          collectedBy,
          programId,
        })
      : null
  );

  // UI feedback states
  const [copied, setCopied] = useState<boolean>(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [savingLedger, setSavingLedger] = useState<boolean>(false);
  const [ledgerStatus, setLedgerStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Auto-save partially filled receipt form to localStorage
  useEffect(() => {
    const draftPayload: ReceiptDraftPayload = {
      amountInput,
      paymentMode,
      itemGivenEnabled,
      itemGiven,
      receiptNumber,
      donorName,
      donorPhone,
      donorArea,
      collectionDate,
      collectionTime,
      collectedBy,
      programId,
    };

    const meaningful = hasMeaningfulDraftContent(draftPayload);
    if (!meaningful) {
      if (lastSyncedDraftJsonRef.current !== null) {
        clearReceiptDraft();
        lastSyncedDraftJsonRef.current = null;
        setDraftSavedAt(null);
        setDraftRestored(false);
      }
      return;
    }

    const serialized = JSON.stringify(draftPayload);
    if (serialized === lastSyncedDraftJsonRef.current) {
      return;
    }

    const savedAt = Date.now();
    saveReceiptDraft({ ...draftPayload, savedAt });
    lastSyncedDraftJsonRef.current = serialized;
    setDraftSavedAt(savedAt);
    setDraftRestored(false);
  }, [
    amountInput,
    paymentMode,
    itemGivenEnabled,
    itemGiven,
    receiptNumber,
    donorName,
    donorPhone,
    donorArea,
    collectionDate,
    collectionTime,
    collectedBy,
    programId,
  ]);

  const numericAmount = useMemo(() => {
    const parsed = Number(amountInput);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return parsed;
  }, [amountInput]);

  const selectedProgram = useMemo(
    () => openPrograms.find((p) => p.id === programId) || null,
    [openPrograms, programId]
  );

  const cleanItemGiven = itemGivenEnabled ? itemGiven.trim() : '';
  const cleanReceiptNo = receiptNumber.trim() || getNextReceiptNumber(effectiveHighestSeq);
  const cleanDonorName = donorName.trim() || 'Donor';
  const cleanDonorPhone = donorPhone.trim();
  const cleanDonorArea = donorArea.trim();
  const cleanCollector = collectedBy.trim();

  const receiptTextParams = useMemo(
    () => ({
      orgName: safeOrgName,
      amount: numericAmount,
      paymentMode,
      receiptNumber: cleanReceiptNo,
      itemGiven: cleanItemGiven,
      programName: selectedProgram?.name || '',
      donorName: cleanDonorName,
      donorPhone: cleanDonorPhone,
      donorArea: cleanDonorArea,
      collectionDate,
      collectionTime,
      collectedBy: cleanCollector,
    }),
    [
      safeOrgName,
      numericAmount,
      paymentMode,
      cleanReceiptNo,
      cleanItemGiven,
      selectedProgram,
      cleanDonorName,
      cleanDonorPhone,
      cleanDonorArea,
      collectionDate,
      collectionTime,
      cleanCollector,
    ]
  );

  // Formatted receipt text for donor WhatsApp & clipboard copy
  const donorReceiptText = useMemo(
    () => buildDonorReceiptText(receiptTextParams),
    [receiptTextParams]
  );

  // Compact report text for Finance Group sharing
  const financeGroupText = useMemo(
    () => buildFinanceGroupText(receiptTextParams),
    [receiptTextParams]
  );

  const donorWhatsAppHref = useMemo(
    () => buildDonorWhatsAppHref(cleanDonorPhone, donorReceiptText),
    [cleanDonorPhone, donorReceiptText]
  );

  const financeGroupWhatsAppHref = useMemo(
    () => buildFinanceGroupWhatsAppHref(financeGroupText),
    [financeGroupText]
  );

  const handleAddAmount = (delta: number) => {
    if (!Number.isFinite(delta) || delta <= 0) return;
    const next = Math.round((numericAmount + delta) * 100) / 100;
    setAmountInput(String(next));
    setLedgerStatus(null);
  };

  const handleAddCustomAmount = () => {
    const parsed = Number(customAddInput);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    handleAddAmount(parsed);
    setCustomAddInput('');
  };

  const handleAddSavedItem = () => {
    const cleaned = newItemInput.trim().replace(/\s+/g, ' ');
    if (!cleaned) return;
    const existing = savedItems.find((i) => i.toLowerCase() === cleaned.toLowerCase());
    if (existing) {
      setItemGiven(existing);
      setNewItemInput('');
      return;
    }
    const next = [...savedItems, cleaned];
    setSavedItems(next);
    saveItemsList(next);
    setItemGiven(cleaned);
    setNewItemInput('');
  };

  const handleRemoveSavedItem = (itemToRemove: string) => {
    if (itemToRemove.toLowerCase() === 'donation') return;
    const next = savedItems.filter((i) => i !== itemToRemove);
    setSavedItems(next);
    saveItemsList(next);
    if (itemGiven === itemToRemove) {
      setItemGiven('');
    }
  };

  // Keep receipt sequence synced with cloud receipts/ledger when form is blank
  useEffect(() => {
    if (draftSavedAt !== null) return;
    const currentSeq = parseReceiptSeq(receiptNumber);
    const minNextSeq = effectiveHighestSeq + 1;
    if (currentSeq !== null && currentSeq < minNextSeq) {
      setReceiptNumber(formatReceiptNumber(minNextSeq));
    }
  }, [effectiveHighestSeq, draftSavedAt, receiptNumber]);

  const mergedDonorHistory = useMemo(() => {
    const map = new Map<string, DonorHistoryEntry>();
    for (const item of donorHistory) {
      const key = `${item.name.toLowerCase()}|${item.phone.replace(/\D/g, '')}`;
      map.set(key, item);
    }
    for (const r of savedReceipts) {
      const cleanName = r.donorName.trim();
      if (!cleanName) continue;
      const key = `${cleanName.toLowerCase()}|${r.donorPhone.replace(/\D/g, '')}`;
      if (!map.has(key)) {
        map.set(key, {
          id: `cloud-${r.id}`,
          name: cleanName,
          phone: r.donorPhone.trim(),
          area: r.donorArea.trim(),
          lastUsedAt: r.savedAt,
        });
      }
    }
    for (const h of sentHistory) {
      const cleanName = h.donorName.trim();
      if (!cleanName) continue;
      const key = `${cleanName.toLowerCase()}|${h.donorPhone.replace(/\D/g, '')}`;
      if (!map.has(key)) {
        map.set(key, {
          id: `cloud-sent-${h.id}`,
          name: cleanName,
          phone: h.donorPhone.trim(),
          area: h.donorArea.trim(),
          lastUsedAt: h.sentAt,
        });
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt)
      .slice(0, MAX_DONOR_HISTORY);
  }, [donorHistory, savedReceipts, sentHistory]);

  const filteredDonors = useMemo(() => {
    const q = donorName.trim().toLowerCase();
    if (!q) return mergedDonorHistory.slice(0, 6);
    const qDigits = q.replace(/\D/g, '');
    return mergedDonorHistory
      .filter((entry) => {
        if (entry.name.toLowerCase().includes(q)) return true;
        if (entry.area.toLowerCase().includes(q)) return true;
        if (qDigits && entry.phone.replace(/\D/g, '').includes(qDigits)) return true;
        return false;
      })
      .slice(0, 6);
  }, [mergedDonorHistory, donorName]);

  useEffect(() => {
    const handlePointerDownOutside = (event: MouseEvent | TouchEvent) => {
      if (donorComboRef.current && !donorComboRef.current.contains(event.target as Node)) {
        setDonorDropdownOpen(false);
        setHighlightedDonorIdx(-1);
      }
    };
    document.addEventListener('mousedown', handlePointerDownOutside);
    document.addEventListener('touchstart', handlePointerDownOutside);
    return () => {
      document.removeEventListener('mousedown', handlePointerDownOutside);
      document.removeEventListener('touchstart', handlePointerDownOutside);
    };
  }, []);

  const recordCurrentDonor = (showFeedback = false) => {
    const cleanedName = donorName.trim().replace(/\s+/g, ' ');
    if (!cleanedName) return;
    const cleanedPhone = donorPhone.trim();
    const cleanedArea = donorArea.trim();
    const normName = cleanedName.toLowerCase();
    const normPhone = cleanedPhone.replace(/\D/g, '');

    setDonorHistory((prev) => {
      const existingIdx = prev.findIndex((item) => {
        const sameName = item.name.toLowerCase() === normName;
        if (!sameName) return false;
        const itemDigits = item.phone.replace(/\D/g, '');
        return !normPhone || !itemDigits || itemDigits === normPhone;
      });

      const entry: DonorHistoryEntry = {
        id:
          existingIdx >= 0
            ? prev[existingIdx].id
            : `donor-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: cleanedName,
        phone: cleanedPhone || (existingIdx >= 0 ? prev[existingIdx].phone : ''),
        area: cleanedArea || (existingIdx >= 0 ? prev[existingIdx].area : ''),
        lastUsedAt: Date.now(),
      };

      const next = [entry, ...prev.filter((_, idx) => idx !== existingIdx)].slice(
        0,
        MAX_DONOR_HISTORY
      );
      saveDonorHistory(next);
      return next;
    });

    if (showFeedback) {
      setDonorSavedNotice(true);
      setTimeout(() => setDonorSavedNotice(false), 2000);
    }
  };

  const handleSelectDonorFromHistory = (entry: DonorHistoryEntry) => {
    setDonorName(entry.name);
    setDonorPhone(entry.phone);
    setDonorArea(entry.area);
    setDonorDropdownOpen(false);
    setHighlightedDonorIdx(-1);
  };

  const handleRemoveDonorFromHistory = (id: string) => {
    setDonorHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveDonorHistory(next);
      return next;
    });
    setHighlightedDonorIdx(-1);
  };

  const saveCurrentReceiptRecord = (options?: { recordedToLedger?: boolean; force?: boolean }) => {
    if (!options?.force && numericAmount <= 0 && !donorName.trim()) {
      return;
    }
    const normNo = cleanReceiptNo.toLowerCase();
    const existingIdx = savedReceipts.findIndex((r) => r.receiptNumber.toLowerCase() === normNo);
    const existing = existingIdx >= 0 ? savedReceipts[existingIdx] : null;
    const nextRecord: SavedReceiptRecord = {
      id: existing?.id || `rcpt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      receiptNumber: cleanReceiptNo,
      amount: numericAmount,
      paymentMode,
      itemGiven: cleanItemGiven,
      programId: programId || '',
      programName: selectedProgram?.name || '',
      donorName: donorName.trim(),
      donorPhone: cleanDonorPhone,
      donorArea: cleanDonorArea,
      collectionDate: collectionDate || getTodayISO(),
      collectionTime: collectionTime || getCurrentTimeHHMM(),
      collectedBy: cleanCollector,
      recordedToLedger: Boolean(options?.recordedToLedger || existing?.recordedToLedger),
      savedAt: Date.now(),
    };

    if (isCloudMode && onCloudUpsertSavedReceipt) {
      void onCloudUpsertSavedReceipt(nextRecord, Boolean(existing));
      return;
    }

    setLocalSavedReceipts((prev) => {
      const idx = prev.findIndex((r) => r.receiptNumber.toLowerCase() === normNo);
      const next = [nextRecord, ...prev.filter((_, i) => i !== idx)];
      saveSavedReceipts(next);
      return next;
    });
  };

  const handleSaveReceiptForLater = () => {
    setLedgerStatus(null);
    if (numericAmount <= 0) {
      setLedgerStatus({ type: 'err', text: 'Enter an amount greater than ₹0 before saving.' });
      return;
    }
    recordCurrentDonor(false);
    markReceiptNumberUsed(cleanReceiptNo, effectiveHighestSeq);
    saveCurrentReceiptRecord({ force: true });
    setLedgerStatus({
      type: 'ok',
      text: `Receipt ${cleanReceiptNo} saved for sending later.`,
    });
  };

  const handleDeleteSavedReceipt = (id: string) => {
    if (isCloudMode && onCloudDeleteSavedReceipt) {
      void onCloudDeleteSavedReceipt(id);
      return;
    }
    setLocalSavedReceipts((prev) => {
      const next = prev.filter((r) => r.id !== id);
      saveSavedReceipts(next);
      return next;
    });
  };

  const handleRecordSavedReceiptToLedger = async (record: SavedReceiptRecord) => {
    if (!onRecordToLedger) return;
    const noteParts = [
      `Receipt ${record.receiptNumber}`,
      record.donorName || null,
      record.donorArea || null,
      record.paymentMode,
      record.itemGiven ? `Item: ${record.itemGiven}` : null,
    ].filter(Boolean);

    await onRecordToLedger({
      date: record.collectionDate || getTodayISO(),
      amount: record.amount,
      category: 'Donation',
      note: noteParts.join(' · '),
      programId: record.programId || null,
    });

    if (isCloudMode && onCloudMarkSavedReceiptRecorded) {
      await onCloudMarkSavedReceiptRecorded(record.id);
      return;
    }

    setLocalSavedReceipts((prev) => {
      const next = prev.map((r) =>
        r.id === record.id ? { ...r, recordedToLedger: true } : r
      );
      saveSavedReceipts(next);
      return next;
    });
  };

  const recordSentReceipt = (params: {
    receiptNumber: string;
    amount: number;
    paymentMode: PaymentMode;
    itemGiven: string;
    programName: string;
    donorName: string;
    donorPhone: string;
    donorArea: string;
    collectionDate: string;
    collectionTime: string;
    collectedBy: string;
    originalWhatsAppUrl: string;
    receiptText: string;
    sentTo: 'donor' | 'finance_group';
  }) => {
    const normNo = params.receiptNumber.trim().toLowerCase();
    if (!normNo || !params.originalWhatsAppUrl) return;
    const now = Date.now();

    const existingIdx = sentHistory.findIndex(
      (item) =>
        item.receiptNumber.toLowerCase() === normNo && item.sentTo === params.sentTo
    );
    const existing = existingIdx >= 0 ? sentHistory[existingIdx] : null;

    const record: SentReceiptHistoryItem = existing
      ? {
          ...existing,
          amount: params.amount,
          paymentMode: params.paymentMode,
          itemGiven: params.itemGiven,
          programName: params.programName,
          donorName: params.donorName,
          donorPhone: params.donorPhone,
          donorArea: params.donorArea,
          collectionDate: params.collectionDate,
          collectionTime: params.collectionTime,
          collectedBy: params.collectedBy,
          originalWhatsAppUrl: params.originalWhatsAppUrl,
          receiptText: params.receiptText,
          resendCount: existing.resendCount + 1,
          lastResentAt: now,
        }
      : {
          id: `sent_${now}_${Math.random().toString(36).slice(2, 7)}`,
          receiptNumber: params.receiptNumber.trim(),
          amount: params.amount,
          paymentMode: params.paymentMode,
          itemGiven: params.itemGiven,
          programName: params.programName,
          donorName: params.donorName,
          donorPhone: params.donorPhone,
          donorArea: params.donorArea,
          collectionDate: params.collectionDate,
          collectionTime: params.collectionTime,
          collectedBy: params.collectedBy,
          originalWhatsAppUrl: params.originalWhatsAppUrl,
          receiptText: params.receiptText,
          sentTo: params.sentTo,
          sentAt: now,
          resendCount: 0,
        };

    if (isCloudMode && onCloudUpsertSentReceipt) {
      void onCloudUpsertSentReceipt(record, Boolean(existing));
      return;
    }

    setLocalSentHistory((prev) => {
      const idx = prev.findIndex(
        (item) =>
          item.receiptNumber.toLowerCase() === normNo && item.sentTo === params.sentTo
      );
      const next = [record, ...prev.filter((_, i) => i !== idx)];
      saveSentReceiptHistory(next);
      return next;
    });
  };

  const handleResendHistoryItem = (id: string) => {
    const now = Date.now();
    const target = sentHistory.find((item) => item.id === id);
    if (isCloudMode && onCloudIncrementSentResend && target) {
      void onCloudIncrementSentResend(id, target.resendCount + 1, now);
      return;
    }
    setLocalSentHistory((prev) => {
      const next = prev.map((item) =>
        item.id === id
          ? { ...item, resendCount: item.resendCount + 1, lastResentAt: now }
          : item
      );
      saveSentReceiptHistory(next);
      return next;
    });
  };

  const handleRemoveHistoryItem = (id: string) => {
    if (isCloudMode && onCloudDeleteSentReceipt) {
      void onCloudDeleteSentReceipt(id);
      return;
    }
    setLocalSentHistory((prev) => {
      const next = prev.filter((item) => item.id !== id);
      saveSentReceiptHistory(next);
      return next;
    });
  };

  const handleNextReceiptNumber = () => {
    const currentSeq = parseReceiptSeq(receiptNumber);
    const baseNext = Math.max(loadNextReceiptSeq(), Math.max(0, effectiveHighestSeq) + 1);
    const nextSeq = currentSeq !== null ? Math.max(baseNext, currentSeq + 1) : baseNext;
    saveNextReceiptSeq(nextSeq);
    setReceiptNumber(formatReceiptNumber(nextSeq));
  };

  const handleCopyReceipt = async () => {
    setCopyError(null);
    recordCurrentDonor(false);
    markReceiptNumberUsed(cleanReceiptNo, effectiveHighestSeq);
    saveCurrentReceiptRecord();
    const ok = await copyTextSafe(donorReceiptText);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else {
      setCopyError('Could not access clipboard. Select and copy manually.');
    }
  };

  const handleClearBlank = () => {
    clearReceiptDraft();
    lastSyncedDraftJsonRef.current = null;
    setDraftSavedAt(null);
    setDraftRestored(false);
    setAmountInput('');
    setCustomAddInput('');
    setPaymentMode('CASH');
    setItemGivenEnabled(false);
    setItemGiven('');
    setNewItemInput('');
    setReceiptNumber(getNextReceiptNumber(effectiveHighestSeq));
    setDonorName('');
    setDonorPhone('');
    setDonorArea('');
    setDonorDropdownOpen(false);
    setHighlightedDonorIdx(-1);
    setCollectionDate(getTodayISO());
    setCollectionTime(getCurrentTimeHHMM());
    setCollectedBy(collectorName || '');
    setProgramId('');
    setLedgerStatus(null);
  };

  const handleRecordToLedger = async () => {
    if (!onRecordToLedger) return;
    setLedgerStatus(null);
    if (numericAmount <= 0) {
      setLedgerStatus({ type: 'err', text: 'Enter an amount greater than ₹0 before saving.' });
      return;
    }

    recordCurrentDonor(false);
    markReceiptNumberUsed(cleanReceiptNo, effectiveHighestSeq);

    const noteParts = [
      `Receipt ${cleanReceiptNo}`,
      donorName.trim() || null,
      cleanDonorArea || null,
      paymentMode,
      cleanItemGiven ? `Item: ${cleanItemGiven}` : null,
    ].filter(Boolean);

    setSavingLedger(true);
    try {
      await onRecordToLedger({
        date: collectionDate || getTodayISO(),
        amount: numericAmount,
        category: 'Donation',
        note: noteParts.join(' · '),
        programId: programId || null,
      });
      saveCurrentReceiptRecord({ recordedToLedger: true, force: true });
      setLedgerStatus({
        type: 'ok',
        text: `${formatINR(numericAmount)} saved to Income Ledger & Saved Receipts.`,
      });
    } catch (err) {
      setLedgerStatus({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not save donation to ledger.',
      });
    } finally {
      setSavingLedger(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Heading & Clear / Discard Draft Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#1c1c1c] dark:text-[#ffffff] tracking-tight">
            Donation Receipt
          </h1>
          <p className="text-xs sm:text-sm text-[#5c5852] dark:text-[#b8b8b8] mt-0.5">
            {activeTab === 'new' && draftSavedAt && !draftRestored ? (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 shrink-0 text-[#d94300] dark:text-[#ffc400]" />
                <span>Draft auto-saved · {formatDraftTimestamp(draftSavedAt)}</span>
              </span>
            ) : activeTab === 'saved' ? (
              'Receipts saved for sending to donors or finance group later'
            ) : activeTab === 'history' ? (
              'All sent WhatsApp receipts with one-tap resend'
            ) : (
              'Enter collection details, save for later, or share via WhatsApp'
            )}
          </p>
        </div>

        {activeTab === 'new' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleSaveReceiptForLater}
              className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33]"
            >
              <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
              <span>Save Receipt</span>
            </button>

            <button
              type="button"
              onClick={handleClearBlank}
              className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-lg border border-[#d6d1c7] dark:border-[#303030] bg-[#ffffff] dark:bg-[#1c1c1c] text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626] whitespace-nowrap cursor-pointer transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>{draftSavedAt ? 'Discard draft' : 'Clear'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Mode Switcher: New Receipt / Saved Receipts / Receipt History */}
      <div
        role="tablist"
        aria-label="Receipt views"
        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#f1eee9] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'new'}
          onClick={() => setActiveTab('new')}
          className={`min-h-[44px] px-2 rounded-lg text-[11px] sm:text-sm font-semibold leading-tight text-center transition-colors cursor-pointer ${
            activeTab === 'new'
              ? 'bg-[#ffffff] dark:bg-[#262626] text-[#ff4f00] dark:text-[#ffc400] shadow-xs'
              : 'text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff]'
          }`}
        >
          New Receipt
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'saved'}
          onClick={() => setActiveTab('saved')}
          className={`min-h-[44px] px-2 rounded-lg text-[11px] sm:text-sm font-semibold leading-tight text-center transition-colors cursor-pointer ${
            activeTab === 'saved'
              ? 'bg-[#ffffff] dark:bg-[#262626] text-[#ff4f00] dark:text-[#ffc400] shadow-xs'
              : 'text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff]'
          }`}
        >
          Saved{savedReceipts.length > 0 ? ` (${savedReceipts.length})` : ''}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          onClick={() => setActiveTab('history')}
          className={`min-h-[44px] px-2 rounded-lg text-[11px] sm:text-sm font-semibold leading-tight text-center transition-colors cursor-pointer ${
            activeTab === 'history'
              ? 'bg-[#ffffff] dark:bg-[#262626] text-[#ff4f00] dark:text-[#ffc400] shadow-xs'
              : 'text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff]'
          }`}
        >
          Receipt History{sentHistory.length > 0 ? ` (${sentHistory.length})` : ''}
        </button>
      </div>

      {activeTab === 'saved' ? (
        <SavedReceiptsList
          orgName={safeOrgName}
          receipts={savedReceipts}
          onDeleteReceipt={handleDeleteSavedReceipt}
          onRecordSavedToLedger={onRecordToLedger ? handleRecordSavedReceiptToLedger : undefined}
          onRecordSent={({ record, sentTo, whatsappUrl, receiptText }) =>
            recordSentReceipt({
              receiptNumber: record.receiptNumber,
              amount: record.amount,
              paymentMode: record.paymentMode,
              itemGiven: record.itemGiven,
              programName: record.programName,
              donorName: record.donorName,
              donorPhone: record.donorPhone,
              donorArea: record.donorArea,
              collectionDate: record.collectionDate,
              collectionTime: record.collectionTime,
              collectedBy: record.collectedBy,
              originalWhatsAppUrl: whatsappUrl,
              receiptText,
              sentTo,
            })
          }
          onCreateNew={() => setActiveTab('new')}
        />
      ) : activeTab === 'history' ? (
        <ReceiptHistorySection
          history={sentHistory}
          onResend={handleResendHistoryItem}
          onRemoveHistoryItem={handleRemoveHistoryItem}
          onCreateNew={() => setActiveTab('new')}
        />
      ) : (
        <>
          {/* Inline Save / Error Notice visible at top too */}
          {ledgerStatus && (
            <div
              role="status"
              className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 text-xs ${
                ledgerStatus.type === 'ok'
                  ? 'border-[#bbf7d0] dark:border-[#14532d] bg-[#f0fdf4] dark:bg-[#0f2417] text-[#15803d] dark:text-[#4ade80]'
                  : 'border-[#fecaca] dark:border-[#7f1d1d] bg-[#fef2f2] dark:bg-[#2a1215] text-[#dc2626] dark:text-[#f87171]'
              }`}
            >
              <span className="font-medium">{ledgerStatus.text}</span>
              {ledgerStatus.type === 'ok' && (
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('saved')}
                    className="font-semibold text-[#1c1c1c] dark:text-[#ffffff] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Open Saved Receipts
                  </button>
                  <button
                    type="button"
                    onClick={handleClearBlank}
                    className="font-semibold text-[#d94300] dark:text-[#ffc400] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    New ({getNextReceiptNumber(effectiveHighestSeq)})
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Restored Draft Notice */}
          {draftRestored && draftSavedAt && (
        <div
          role="status"
          className="rounded-xl border border-[#ffc9ad] dark:border-[#524318] bg-[#fff3eb] dark:bg-[#262115] px-4 py-3 flex flex-wrap items-center justify-between gap-2.5"
        >
          <div className="flex items-center gap-2 text-xs sm:text-sm text-[#9a3412] dark:text-[#fde68a]">
            <Clock className="w-4 h-4 shrink-0 text-[#d94300] dark:text-[#ffc400]" />
            <span>
              Unfinished draft restored{' '}
              <span className="font-num opacity-85">({formatDraftTimestamp(draftSavedAt)})</span>
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleClearBlank}
              className="text-xs font-semibold text-[#d94300] dark:text-[#ffc400] hover:underline cursor-pointer whitespace-nowrap"
            >
              Start fresh
            </button>
            <button
              type="button"
              onClick={() => setDraftRestored(false)}
              aria-label="Dismiss draft restored notice"
              className="p-1 rounded-md text-[#9a3412] dark:text-[#fde68a] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Receipt Entry Form */}
      <section
        aria-label="Donation receipt form"
        className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-5 sm:p-6 space-y-6"
      >
        {/* 1. Amount + Amount Add Option */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="receipt-amount"
              className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff]"
            >
              Donation Amount (₹)
            </label>
            {numericAmount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setAmountInput('');
                  setLedgerStatus(null);
                }}
                className="text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#dc2626] dark:hover:text-[#f87171] cursor-pointer"
              >
                Clear amount
              </button>
            )}
          </div>

          <div className="relative">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-num text-lg font-bold text-[#5c5852] dark:text-[#b8b8b8]">
              ₹
            </span>
            <input
              id="receipt-amount"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={amountInput}
              onChange={(e) => {
                setAmountInput(e.target.value);
                setLedgerStatus(null);
              }}
              placeholder="0"
              className="w-full min-h-[48px] pl-9 pr-4 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#f7f6f3] dark:bg-[#121212] font-num text-xl font-bold text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
            />
          </div>

          {/* Quick Add Buttons */}
          <div className="space-y-2">
            <div className="text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]">
              Quick add to amount
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {QUICK_ADD_AMOUNTS.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => handleAddAmount(val)}
                  className="min-h-[42px] px-2 rounded-lg border border-[#e6e2da] dark:border-[#333333] bg-[#f7f6f3] dark:bg-[#262626] font-num text-xs font-semibold text-[#1c1c1c] dark:text-[#ffffff] hover:border-[#ff4f00] hover:text-[#d94300] dark:hover:border-[#ffc400] dark:hover:text-[#ffc400] transition-colors cursor-pointer whitespace-nowrap"
                >
                  +₹{val >= 1000 ? `${val / 1000}k` : val}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Amount Add Option */}
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="any"
              value={customAddInput}
              onChange={(e) => setCustomAddInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomAmount();
                }
              }}
              aria-label="Add custom amount in rupees"
              placeholder="Add extra amount"
              className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-lg border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] font-num text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
            />
            <button
              type="button"
              onClick={handleAddCustomAmount}
              disabled={!customAddInput || Number(customAddInput) <= 0}
              className="min-h-[44px] px-4 rounded-lg inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer bg-[#1c1c1c] text-[#ffffff] hover:bg-[#333333] dark:bg-[#262626] dark:text-[#ffc400] dark:hover:bg-[#333333] disabled:opacity-40 transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* 2. Payment Mode & Receipt Number */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#efeae2] dark:border-[#303030]">
          <div className="space-y-2">
            <span className="block text-xs font-semibold text-[#5c5852] dark:text-[#b8b8b8]">
              Payment Mode
            </span>
            <div
              role="radiogroup"
              aria-label="Payment mode"
              className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#f1eee9] dark:bg-[#121212] border border-[#e6e2da] dark:border-[#303030]"
            >
              {(['CASH', 'UPI'] as const).map((mode) => {
                const active = paymentMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setPaymentMode(mode)}
                    className={`min-h-[44px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#ff4f00] text-[#ffffff] dark:bg-[#ffc400] dark:text-[#1c1c1c]'
                        : 'text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff]'
                    }`}
                  >
                    {mode === 'UPI' ? (
                      <Smartphone className="w-4 h-4 shrink-0" />
                    ) : (
                      <Banknote className="w-4 h-4 shrink-0" />
                    )}
                    <span>{mode}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="receipt-number"
              className="block text-xs font-semibold text-[#5c5852] dark:text-[#b8b8b8]"
            >
              Receipt Number
            </label>
            <div className="flex items-center gap-2">
              <input
                id="receipt-number"
                type="text"
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                placeholder="ssfvnr0001"
                className="flex-1 min-w-0 min-h-[46px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] font-num text-sm font-medium text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />
              <button
                type="button"
                onClick={handleNextReceiptNumber}
                title="Next sequential receipt number"
                aria-label="Next sequential receipt number"
                className="min-h-[46px] min-w-[46px] inline-flex items-center justify-center rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#f7f6f3] dark:bg-[#262626] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#ebe7e0] dark:hover:bg-[#333333] cursor-pointer shrink-0 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* 3. Optional Item Given (Donation + Add custom items) */}
        <div className="space-y-2.5 pt-2 border-t border-[#efeae2] dark:border-[#303030]">
          <div className="flex items-center justify-between gap-3">
            <label
              htmlFor="receipt-item-toggle"
              className="inline-flex items-center gap-2.5 cursor-pointer select-none min-h-[44px]"
            >
              <input
                id="receipt-item-toggle"
                type="checkbox"
                checked={itemGivenEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setItemGivenEnabled(checked);
                  if (checked && !itemGiven.trim()) {
                    setItemGiven('Donation');
                  }
                }}
                className="w-4 h-4 rounded accent-[#ff4f00] dark:accent-[#ffc400] cursor-pointer"
              />
              <span className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
                Include “Item Given”
              </span>
            </label>
            <span className="text-xs text-[#5c5852] dark:text-[#b8b8b8]">Optional</span>
          </div>

          {itemGivenEnabled && (
            <div className="space-y-3">
              <input
                type="text"
                value={itemGiven}
                onChange={(e) => setItemGiven(e.target.value)}
                placeholder="Enter item name"
                aria-label="Item given to donor"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />

              {/* Selectable Saved Items (Donation + custom added items) */}
              <div className="flex flex-wrap gap-2">
                {savedItems.map((item) => {
                  const isSelected = itemGiven === item;
                  const isDefault = item.toLowerCase() === 'donation';
                  return (
                    <div
                      key={item}
                      className={`inline-flex items-center rounded-lg border text-xs font-medium transition-colors ${
                        isSelected
                          ? 'bg-[#fff3eb] text-[#d94300] border-[#ffc9ad] dark:bg-[#2f2612] dark:text-[#ffc400] dark:border-[#524318]'
                          : 'bg-[#f7f6f3] text-[#5c5852] border-[#e6e2da] dark:bg-[#262626] dark:text-[#b8b8b8] dark:border-[#333333]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setItemGiven(item)}
                        className="min-h-[36px] px-3 cursor-pointer hover:text-[#1c1c1c] dark:hover:text-[#ffffff]"
                      >
                        {item}
                      </button>
                      {!isDefault && (
                        <button
                          type="button"
                          onClick={() => handleRemoveSavedItem(item)}
                          aria-label={`Remove ${item}`}
                          className="min-h-[36px] px-2 border-l border-current/15 cursor-pointer hover:text-[#dc2626] dark:hover:text-[#f87171]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add New Reusable Item */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newItemInput}
                  onChange={(e) => setNewItemInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddSavedItem();
                    }
                  }}
                  aria-label="Add new item preset"
                  placeholder="Add new item"
                  className="flex-1 min-w-0 min-h-[42px] px-3.5 rounded-lg border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
                />
                <button
                  type="button"
                  onClick={handleAddSavedItem}
                  disabled={!newItemInput.trim()}
                  className="min-h-[42px] px-3.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer bg-[#1c1c1c] text-[#ffffff] hover:bg-[#333333] dark:bg-[#262626] dark:text-[#ffc400] dark:hover:bg-[#333333] disabled:opacity-40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>Add item</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* 4. Donor Information Inputs */}
        <div className="space-y-3 pt-2 border-t border-[#efeae2] dark:border-[#303030]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
              Donor Information
            </h2>

            <div className="flex items-center gap-3">
              {donorName.trim() && (
                <button
                  type="button"
                  onClick={() => recordCurrentDonor(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#d94300] dark:text-[#ffc400] hover:underline cursor-pointer whitespace-nowrap"
                >
                  {donorSavedNotice ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
                      <span className="text-[#15803d] dark:text-[#4ade80]">Saved</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>Save donor</span>
                    </>
                  )}
                </button>
              )}

              {mergedDonorHistory.length > 0 && (
                <button
                  type="button"
                  onMouseDown={(e) => e.stopPropagation()}
                  onTouchStart={(e) => e.stopPropagation()}
                  onClick={() => {
                    setDonorDropdownOpen((prev) => !prev);
                    setHighlightedDonorIdx(-1);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff] cursor-pointer whitespace-nowrap"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Recent ({mergedDonorHistory.length})</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div ref={donorComboRef} className="space-y-1.5 sm:col-span-2 relative">
              <label
                htmlFor="donor-name"
                className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]"
              >
                Donor Name
              </label>
              <input
                id="donor-name"
                type="text"
                role="combobox"
                aria-expanded={donorDropdownOpen && filteredDonors.length > 0}
                aria-controls="donor-history-listbox"
                aria-autocomplete="list"
                autoComplete="off"
                value={donorName}
                onFocus={() => {
                  if (mergedDonorHistory.length > 0) setDonorDropdownOpen(true);
                }}
                onChange={(e) => {
                  setDonorName(e.target.value);
                  setDonorDropdownOpen(true);
                  setHighlightedDonorIdx(-1);
                }}
                onKeyDown={(e) => {
                  if (!donorDropdownOpen || filteredDonors.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setHighlightedDonorIdx((prev) => (prev + 1) % filteredDonors.length);
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setHighlightedDonorIdx((prev) =>
                      prev <= 0 ? filteredDonors.length - 1 : prev - 1
                    );
                  } else if (e.key === 'Enter' && highlightedDonorIdx >= 0) {
                    e.preventDefault();
                    handleSelectDonorFromHistory(filteredDonors[highlightedDonorIdx]);
                  } else if (e.key === 'Escape') {
                    setDonorDropdownOpen(false);
                    setHighlightedDonorIdx(-1);
                  }
                }}
                placeholder="Enter donor name"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />

              {donorDropdownOpen && filteredDonors.length > 0 && (
                <div
                  id="donor-history-listbox"
                  role="listbox"
                  aria-label="Recent donors"
                  className="absolute left-0 right-0 top-full mt-1.5 z-20 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#1c1c1c] shadow-lg overflow-hidden"
                >
                  <div className="px-3.5 py-2 border-b border-[#efeae2] dark:border-[#303030] flex items-center justify-between text-[11px] font-medium text-[#5c5852] dark:text-[#b8b8b8]">
                    <span>Recent donors</span>
                    <span>Tap to autofill</span>
                  </div>
                  <ul className="max-h-60 overflow-y-auto divide-y divide-[#efeae2] dark:divide-[#2c2c2c]">
                    {filteredDonors.map((entry, idx) => {
                      const isHighlighted = idx === highlightedDonorIdx;
                      return (
                        <li
                          key={entry.id}
                          role="option"
                          aria-selected={isHighlighted}
                          className={`flex items-center justify-between gap-2 transition-colors ${
                            isHighlighted
                              ? 'bg-[#fff3eb] dark:bg-[#2a231b]'
                              : 'hover:bg-[#f7f6f3] dark:hover:bg-[#262626]'
                          }`}
                        >
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleSelectDonorFromHistory(entry)}
                            className="flex-1 min-w-0 min-h-[48px] px-3.5 py-2 text-left cursor-pointer"
                          >
                            <div className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff] truncate">
                              {entry.name}
                            </div>
                            {(entry.phone || entry.area) && (
                              <div className="text-xs text-[#5c5852] dark:text-[#b8b8b8] flex flex-wrap items-center gap-x-1.5 mt-0.5 truncate">
                                {entry.phone && <span className="font-num">{entry.phone}</span>}
                                {entry.phone && entry.area && <span aria-hidden="true">·</span>}
                                {entry.area && <span className="truncate">{entry.area}</span>}
                              </div>
                            )}
                          </button>

                          {!entry.id.startsWith('cloud-') && (
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRemoveDonorFromHistory(entry.id);
                              }}
                              aria-label={`Remove ${entry.name} from recent donors`}
                              className="min-h-[40px] min-w-[40px] mr-1 inline-flex items-center justify-center rounded-lg text-[#8c867d] hover:text-[#dc2626] dark:text-[#737373] dark:hover:text-[#f87171] cursor-pointer shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="donor-phone"
                className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]"
              >
                Phone (WhatsApp)
              </label>
              <input
                id="donor-phone"
                type="tel"
                inputMode="tel"
                value={donorPhone}
                onChange={(e) => setDonorPhone(e.target.value)}
                placeholder="Enter phone number"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] font-num text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="donor-area"
                className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]"
              >
                Area / Ward
              </label>
              <input
                id="donor-area"
                type="text"
                value={donorArea}
                onChange={(e) => setDonorArea(e.target.value)}
                placeholder="Enter area"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />
            </div>
          </div>
        </div>

        {/* 5. Collection Details Inputs */}
        <div className="space-y-3 pt-2 border-t border-[#efeae2] dark:border-[#303030]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
              Collection Details
            </h2>
            <button
              type="button"
              onClick={() => {
                setCollectionDate(getTodayISO());
                setCollectionTime(getCurrentTimeHHMM());
              }}
              className="text-xs font-semibold text-[#d94300] dark:text-[#ffc400] hover:underline cursor-pointer"
            >
              Set to now
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label
                htmlFor="collection-date"
                className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]"
              >
                Date
              </label>
              <input
                id="collection-date"
                type="date"
                value={collectionDate}
                onChange={(e) => setCollectionDate(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] font-num text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="collection-time"
                className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]"
              >
                Time
              </label>
              <input
                id="collection-time"
                type="time"
                value={collectionTime}
                onChange={(e) => setCollectionTime(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] font-num text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="collected-by"
                className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]"
              >
                Collected By
              </label>
              <input
                id="collected-by"
                type="text"
                value={collectedBy}
                onChange={(e) => setCollectedBy(e.target.value)}
                placeholder="Collector name"
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
              />
            </div>

            {openPrograms.length > 0 && (
              <div className="space-y-1.5">
                <label
                  htmlFor="receipt-programme"
                  className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8]"
                >
                  Programme (Optional)
                </label>
                <select
                  id="receipt-programme"
                  value={programId}
                  onChange={(e) => setProgramId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
                >
                  <option value="">General Collection</option>
                  {openPrograms.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Share & Save Actions */}
        <div className="space-y-2.5 pt-4 border-t border-[#efeae2] dark:border-[#303030]">
          <a
            href={donorWhatsAppHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => {
              recordCurrentDonor(false);
              markReceiptNumberUsed(cleanReceiptNo, effectiveHighestSeq);
              saveCurrentReceiptRecord();
              recordSentReceipt({
                receiptNumber: cleanReceiptNo,
                amount: numericAmount,
                paymentMode,
                itemGiven: cleanItemGiven,
                programName: selectedProgram?.name || '',
                donorName: donorName.trim(),
                donorPhone: cleanDonorPhone,
                donorArea: cleanDonorArea,
                collectionDate: collectionDate || getTodayISO(),
                collectionTime: collectionTime || getCurrentTimeHHMM(),
                collectedBy: cleanCollector,
                originalWhatsAppUrl: donorWhatsAppHref,
                receiptText: donorReceiptText,
                sentTo: 'donor',
              });
            }}
            className="w-full min-h-[48px] px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-semibold whitespace-nowrap transition-colors bg-[#15803d] text-[#ffffff] hover:bg-[#166534] dark:bg-[#22c55e] dark:text-[#052e16] dark:hover:bg-[#16a34a]"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>Send to donor on WhatsApp</span>
          </a>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <a
              href={financeGroupWhatsAppHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                recordCurrentDonor(false);
                markReceiptNumberUsed(cleanReceiptNo, effectiveHighestSeq);
                saveCurrentReceiptRecord();
                recordSentReceipt({
                  receiptNumber: cleanReceiptNo,
                  amount: numericAmount,
                  paymentMode,
                  itemGiven: cleanItemGiven,
                  programName: selectedProgram?.name || '',
                  donorName: donorName.trim(),
                  donorPhone: cleanDonorPhone,
                  donorArea: cleanDonorArea,
                  collectionDate: collectionDate || getTodayISO(),
                  collectionTime: collectionTime || getCurrentTimeHHMM(),
                  collectedBy: cleanCollector,
                  originalWhatsAppUrl: financeGroupWhatsAppHref,
                  receiptText: financeGroupText,
                  sentTo: 'finance_group',
                });
              }}
              className="w-full min-h-[46px] px-4 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33]"
            >
              <Share2 className="w-4 h-4 shrink-0" />
              <span>Share to finance group</span>
            </a>

            <button
              type="button"
              onClick={() => void handleCopyReceipt()}
              className="w-full min-h-[46px] px-4 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#1c1c1c] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626]"
            >
              {copied ? (
                <>
                  <Check className="w-4 h-4 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
                  <span>Copied receipt text</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 shrink-0" />
                  <span>Copy receipt text</span>
                </>
              )}
            </button>
          </div>

          <div className={`grid grid-cols-1 ${onRecordToLedger ? 'sm:grid-cols-2' : ''} gap-2.5`}>
            <button
              type="button"
              onClick={handleSaveReceiptForLater}
              className="w-full min-h-[44px] px-4 rounded-xl inline-flex items-center justify-center gap-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#f7f6f3] dark:bg-[#262626] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#ebe7e0] dark:hover:bg-[#333333]"
            >
              <BookmarkPlus className="w-4 h-4 shrink-0 text-[#d94300] dark:text-[#ffc400]" />
              <span>Save receipt for later</span>
            </button>

            {onRecordToLedger && (
              <button
                type="button"
                disabled={savingLedger}
                onClick={() => void handleRecordToLedger()}
                className="w-full min-h-[44px] px-4 rounded-xl inline-flex items-center justify-center gap-2 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-dashed border-[#d6d1c7] dark:border-[#3a3a3a] bg-transparent text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff] hover:bg-[#f7f6f3] dark:hover:bg-[#262626] disabled:opacity-60"
              >
                <BookPlus className="w-4 h-4 shrink-0" />
                <span>{savingLedger ? 'Saving to ledger...' : 'Save to Income Ledger'}</span>
              </button>
            )}
          </div>

          {copyError && (
            <p className="text-xs text-[#dc2626] dark:text-[#f87171] text-center">{copyError}</p>
          )}

          {ledgerStatus && (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center">
              <p
                className={`text-xs font-medium ${
                  ledgerStatus.type === 'ok'
                    ? 'text-[#15803d] dark:text-[#4ade80]'
                    : 'text-[#dc2626] dark:text-[#f87171]'
                }`}
              >
                {ledgerStatus.text}
              </p>
              {ledgerStatus.type === 'ok' && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveTab('saved')}
                    className="text-xs font-semibold text-[#1c1c1c] dark:text-[#ffffff] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    View saved receipts
                  </button>
                  <button
                    type="button"
                    onClick={handleClearBlank}
                    className="text-xs font-semibold text-[#d94300] dark:text-[#ffc400] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    New receipt ({getNextReceiptNumber(effectiveHighestSeq)})
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </section>
        </>
      )}
    </div>
  );
}
