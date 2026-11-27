import { formatDisplayDate, formatINR } from './format';

export type PaymentMode = 'CASH' | 'UPI';

export interface SavedReceiptRecord {
  id: string;
  receiptNumber: string;
  amount: number;
  paymentMode: PaymentMode;
  itemGiven: string;
  programId: string;
  programName: string;
  donorName: string;
  donorPhone: string;
  donorArea: string;
  collectionDate: string;
  collectionTime: string;
  collectedBy: string;
  recordedToLedger: boolean;
  savedAt: number;
}

export const SAVED_RECEIPTS_STORAGE_KEY = 'ssf-vnr-saved-receipts';

export function formatTime12h(hhmm: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || '—';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour12).padStart(2, '0')}:${mStr} ${period}`;
}

export function formatReceiptDateTime(collectionDate: string, collectionTime: string): string {
  const d = collectionDate ? formatDisplayDate(collectionDate) : '—';
  const t = collectionTime ? formatTime12h(collectionTime) : '';
  return t ? `${d} · ${t}` : d;
}

export function normalizeWhatsAppPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for restricted iframe contexts
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export interface ReceiptTextParams {
  orgName: string;
  amount: number;
  paymentMode: PaymentMode;
  receiptNumber: string;
  itemGiven: string;
  programName: string;
  donorName: string;
  donorPhone: string;
  donorArea: string;
  collectionDate: string;
  collectionTime: string;
  collectedBy: string;
}

export function buildDonorReceiptText(params: ReceiptTextParams): string {
  const safeOrgName = params.orgName.trim() || 'SSF VNR Unit';
  const cleanDonorName = params.donorName.trim() || 'Donor';
  const cleanDonorPhone = params.donorPhone.trim();
  const cleanDonorArea = params.donorArea.trim();
  const cleanItemGiven = params.itemGiven.trim();
  const cleanProgram = params.programName.trim();
  const cleanCollector = params.collectedBy.trim();
  const formattedDateTime = formatReceiptDateTime(params.collectionDate, params.collectionTime);

  const lines = [
    `*${safeOrgName}*`,
    `Donation Receipt`,
    `────────────────────`,
    `*Amount:* ${formatINR(params.amount)}`,
    `*Payment Mode:* ${params.paymentMode}`,
    `*Receipt No:* ${params.receiptNumber}`,
  ];
  if (cleanItemGiven) {
    lines.push(`*Item Given:* ${cleanItemGiven}`);
  }
  if (cleanProgram) {
    lines.push(`*Programme:* ${cleanProgram}`);
  }
  lines.push(
    ``,
    `*Donor Information*`,
    `Name: ${cleanDonorName}`,
    ...(cleanDonorPhone ? [`Phone: ${cleanDonorPhone}`] : []),
    ...(cleanDonorArea ? [`Area: ${cleanDonorArea}`] : []),
    ``,
    `*Collection Details*`,
    `Date & Time: ${formattedDateTime}`,
    ...(cleanCollector ? [`Collected By: ${cleanCollector}`] : []),
    `────────────────────`,
    `Thank you for your generous support.`
  );
  return lines.join('\n');
}

export function buildFinanceGroupText(params: ReceiptTextParams): string {
  const safeOrgName = params.orgName.trim() || 'SSF VNR Unit';
  const cleanDonorName = params.donorName.trim() || 'Donor';
  const cleanDonorPhone = params.donorPhone.trim();
  const cleanDonorArea = params.donorArea.trim();
  const cleanItemGiven = params.itemGiven.trim();
  const cleanProgram = params.programName.trim();
  const cleanCollector = params.collectedBy.trim();
  const formattedDateTime = formatReceiptDateTime(params.collectionDate, params.collectionTime);

  const lines = [
    `*Donation Collection Update* — ${safeOrgName}`,
    `Receipt: ${params.receiptNumber}`,
    `Amount: *${formatINR(params.amount)}* (${params.paymentMode})`,
    ...(cleanItemGiven ? [`Item Given: ${cleanItemGiven}`] : []),
    ...(cleanProgram ? [`Programme: ${cleanProgram}`] : []),
    `Donor: ${cleanDonorName}${cleanDonorArea ? ` (${cleanDonorArea})` : ''}`,
    ...(cleanDonorPhone ? [`Phone: ${cleanDonorPhone}`] : []),
    `Time: ${formattedDateTime}`,
    ...(cleanCollector ? [`Collector: ${cleanCollector}`] : []),
  ];
  return lines.join('\n');
}

export function buildDonorWhatsAppHref(donorPhone: string, receiptText: string): string {
  const normalized = normalizeWhatsAppPhone(donorPhone);
  const encoded = encodeURIComponent(receiptText);
  return normalized ? `https://wa.me/${normalized}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildFinanceGroupWhatsAppHref(financeText: string): string {
  return `https://wa.me/?text=${encodeURIComponent(financeText)}`;
}

export function loadSavedReceipts(): SavedReceiptRecord[] {
  try {
    const raw = localStorage.getItem(SAVED_RECEIPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SavedReceiptRecord => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id:
          typeof item.id === 'string' && item.id
            ? item.id
            : `rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        receiptNumber: typeof item.receiptNumber === 'string' ? item.receiptNumber.trim() : '',
        amount: typeof item.amount === 'number' && Number.isFinite(item.amount) ? item.amount : 0,
        paymentMode: (item.paymentMode === 'UPI' ? 'UPI' : 'CASH') as PaymentMode,
        itemGiven: typeof item.itemGiven === 'string' ? item.itemGiven.trim() : '',
        programId: typeof item.programId === 'string' ? item.programId : '',
        programName: typeof item.programName === 'string' ? item.programName.trim() : '',
        donorName: typeof item.donorName === 'string' ? item.donorName.trim() : '',
        donorPhone: typeof item.donorPhone === 'string' ? item.donorPhone.trim() : '',
        donorArea: typeof item.donorArea === 'string' ? item.donorArea.trim() : '',
        collectionDate: typeof item.collectionDate === 'string' ? item.collectionDate : '',
        collectionTime: typeof item.collectionTime === 'string' ? item.collectionTime : '',
        collectedBy: typeof item.collectedBy === 'string' ? item.collectedBy.trim() : '',
        recordedToLedger: Boolean(item.recordedToLedger),
        savedAt: typeof item.savedAt === 'number' && Number.isFinite(item.savedAt) ? item.savedAt : 0,
      }))
      .filter((item) => item.receiptNumber.length > 0)
      .sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export function saveSavedReceipts(records: SavedReceiptRecord[]) {
  try {
    localStorage.setItem(SAVED_RECEIPTS_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // ignore storage errors
  }
}

export function getHighestSavedReceiptSeq(records: SavedReceiptRecord[]): number {
  let maxSeq = 0;
  for (const r of records) {
    const match = r.receiptNumber.trim().match(/^ssfvnr(\d+)$/i);
    if (match) {
      const seq = Number(match[1]);
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = Math.floor(seq);
      }
    }
  }
  return maxSeq;
}

export interface SentReceiptHistoryItem {
  id: string;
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
  sentAt: number;
  resendCount: number;
  lastResentAt?: number;
}

export const RECEIPT_HISTORY_STORAGE_KEY = 'ssf-vnr-receipt-sent-history';

export function loadSentReceiptHistory(): SentReceiptHistoryItem[] {
  try {
    const raw = localStorage.getItem(RECEIPT_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is SentReceiptHistoryItem => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id:
          typeof item.id === 'string' && item.id
            ? item.id
            : `sent-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        receiptNumber: typeof item.receiptNumber === 'string' ? item.receiptNumber.trim() : '',
        amount: typeof item.amount === 'number' && Number.isFinite(item.amount) ? item.amount : 0,
        paymentMode: (item.paymentMode === 'UPI' ? 'UPI' : 'CASH') as PaymentMode,
        itemGiven: typeof item.itemGiven === 'string' ? item.itemGiven.trim() : '',
        programName: typeof item.programName === 'string' ? item.programName.trim() : '',
        donorName: typeof item.donorName === 'string' ? item.donorName.trim() : '',
        donorPhone: typeof item.donorPhone === 'string' ? item.donorPhone.trim() : '',
        donorArea: typeof item.donorArea === 'string' ? item.donorArea.trim() : '',
        collectionDate: typeof item.collectionDate === 'string' ? item.collectionDate : '',
        collectionTime: typeof item.collectionTime === 'string' ? item.collectionTime : '',
        collectedBy: typeof item.collectedBy === 'string' ? item.collectedBy.trim() : '',
        originalWhatsAppUrl:
          typeof item.originalWhatsAppUrl === 'string' ? item.originalWhatsAppUrl : '',
        receiptText: typeof item.receiptText === 'string' ? item.receiptText : '',
        sentTo: (item.sentTo === 'finance_group' ? 'finance_group' : 'donor') as
          | 'donor'
          | 'finance_group',
        sentAt: typeof item.sentAt === 'number' && Number.isFinite(item.sentAt) ? item.sentAt : 0,
        resendCount:
          typeof item.resendCount === 'number' && Number.isFinite(item.resendCount)
            ? Math.max(0, Math.floor(item.resendCount))
            : 0,
        lastResentAt:
          typeof item.lastResentAt === 'number' && Number.isFinite(item.lastResentAt)
            ? item.lastResentAt
            : undefined,
      }))
      .filter((item) => item.receiptNumber.length > 0 && item.originalWhatsAppUrl.length > 0)
      .sort((a, b) => b.sentAt - a.sentAt);
  } catch {
    return [];
  }
}

export function saveSentReceiptHistory(items: SentReceiptHistoryItem[]) {
  try {
    localStorage.setItem(RECEIPT_HISTORY_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export function formatHistoryTimestamp(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return '—';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const timeStr = formatTime12h(`${hh}:${mm}`);
  const dateStr = date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return `${dateStr} · ${timeStr}`;
}

