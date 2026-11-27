import { useMemo, useState } from 'react';
import {
  Banknote,
  BookPlus,
  Check,
  Copy,
  MessageCircle,
  Plus,
  Search,
  Share2,
  Smartphone,
} from 'lucide-react';
import { formatINR, getTodayISO } from '../utils/format';
import {
  buildDonorReceiptText,
  buildDonorWhatsAppHref,
  buildFinanceGroupText,
  buildFinanceGroupWhatsAppHref,
  copyTextSafe,
  formatReceiptDateTime,
  type SavedReceiptRecord,
} from '../utils/receiptHelpers';
import { ConfirmButton } from './ConfirmButton';

interface SavedReceiptsListProps {
  orgName: string;
  receipts: SavedReceiptRecord[];
  onDeleteReceipt: (id: string) => void;
  onRecordSavedToLedger?: (record: SavedReceiptRecord) => Promise<void>;
  onRecordSent?: (payload: {
    record: SavedReceiptRecord;
    sentTo: 'donor' | 'finance_group';
    whatsappUrl: string;
    receiptText: string;
  }) => void;
  onCreateNew: () => void;
}

export function SavedReceiptsList({
  orgName,
  receipts,
  onDeleteReceipt,
  onRecordSavedToLedger,
  onRecordSent,
  onCreateNew,
}: SavedReceiptsListProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'CASH' | 'UPI'>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [recordErrorById, setRecordErrorById] = useState<Record<string, string>>({});

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return receipts.filter((item) => {
      if (modeFilter !== 'ALL' && item.paymentMode !== modeFilter) return false;
      if (!q) return true;
      const haystack = [
        item.receiptNumber,
        item.donorName,
        item.donorPhone,
        item.donorArea,
        item.itemGiven,
        item.programName,
        String(item.amount),
        formatINR(item.amount),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [receipts, searchQuery, modeFilter]);

  const filteredTotal = useMemo(
    () => filteredReceipts.reduce((sum, r) => sum + r.amount, 0),
    [filteredReceipts]
  );

  const handleCopy = async (record: SavedReceiptRecord, text: string) => {
    const ok = await copyTextSafe(text);
    if (ok) {
      setCopiedId(record.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === record.id ? null : prev));
      }, 2200);
    }
  };

  const handleRecordToLedger = async (record: SavedReceiptRecord) => {
    if (!onRecordSavedToLedger) return;
    if (record.amount <= 0) {
      setRecordErrorById((prev) => ({
        ...prev,
        [record.id]: 'Amount must be greater than ₹0 to save to ledger.',
      }));
      return;
    }
    setRecordErrorById((prev) => {
      const next = { ...prev };
      delete next[record.id];
      return next;
    });
    setRecordingId(record.id);
    try {
      await onRecordSavedToLedger({
        ...record,
        collectionDate: record.collectionDate || getTodayISO(),
      });
    } catch (err) {
      setRecordErrorById((prev) => ({
        ...prev,
        [record.id]: err instanceof Error ? err.message : 'Could not add to ledger.',
      }));
    } finally {
      setRecordingId(null);
    }
  };

  if (receipts.length === 0) {
    return (
      <section className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
          No saved receipts yet
        </p>
        <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] max-w-sm mx-auto">
          Receipts you save, share, or record to the ledger appear here so you can send them to donors anytime later.
        </p>
        <div className="pt-1">
          <button
            type="button"
            onClick={onCreateNew}
            className="min-h-[44px] px-4 inline-flex items-center gap-1.5 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] transition-colors"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Create receipt</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      {/* Filter & Search Bar */}
      <div className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c5852] dark:text-[#b8b8b8]">
          <span>
            Showing <span className="font-num font-semibold text-[#1c1c1c] dark:text-[#ffffff]">{filteredReceipts.length}</span>{' '}
            {filteredReceipts.length === 1 ? 'receipt' : 'receipts'}
          </span>
          <span className="font-num font-semibold text-[#15803d] dark:text-[#4ade80]">
            {formatINR(filteredTotal)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-[#5c5852] dark:text-[#b8b8b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search receipt no, donor, phone, area"
              aria-label="Search saved receipts"
              className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] placeholder:text-[#8c867d] dark:placeholder:text-[#737373] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
            />
          </div>

          <div className="flex p-1 rounded-xl bg-[#f1eee9] dark:bg-[#121212] border border-[#e6e2da] dark:border-[#303030]">
            {(['ALL', 'CASH', 'UPI'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setModeFilter(mode)}
                className={`flex-1 min-h-[36px] text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                  modeFilter === mode
                    ? 'bg-[#ffffff] dark:bg-[#262626] text-[#ff4f00] dark:text-[#ffc400] shadow-xs'
                    : 'text-[#5c5852] dark:text-[#b8b8b8]'
                }`}
              >
                {mode === 'ALL' ? 'All' : mode}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Receipt Cards */}
      {filteredReceipts.length === 0 ? (
        <div className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-dashed border-[#d6d1c7] dark:border-[#3f3f3f] p-8 text-center">
          <p className="text-sm font-medium text-[#1c1c1c] dark:text-[#ffffff]">
            No saved receipts match your search
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReceipts.map((record) => {
            const textParams = {
              orgName,
              amount: record.amount,
              paymentMode: record.paymentMode,
              receiptNumber: record.receiptNumber,
              itemGiven: record.itemGiven,
              programName: record.programName,
              donorName: record.donorName,
              donorPhone: record.donorPhone,
              donorArea: record.donorArea,
              collectionDate: record.collectionDate,
              collectionTime: record.collectionTime,
              collectedBy: record.collectedBy,
            };
            const donorText = buildDonorReceiptText(textParams);
            const financeText = buildFinanceGroupText(textParams);
            const donorHref = buildDonorWhatsAppHref(record.donorPhone, donorText);
            const financeHref = buildFinanceGroupWhatsAppHref(financeText);
            const isCopied = copiedId === record.id;
            const isRecording = recordingId === record.id;
            const recError = recordErrorById[record.id];

            return (
              <article
                key={record.id}
                className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-5 space-y-4"
              >
                {/* Header: Receipt No, Mode, Amount */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-num text-sm font-bold text-[#1c1c1c] dark:text-[#ffffff]">
                        {record.receiptNumber}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#f1eee9] dark:bg-[#262626] text-[11px] font-semibold text-[#5c5852] dark:text-[#d4d4d4]">
                        {record.paymentMode === 'UPI' ? (
                          <Smartphone className="w-3 h-3 shrink-0" />
                        ) : (
                          <Banknote className="w-3 h-3 shrink-0" />
                        )}
                        <span>{record.paymentMode}</span>
                      </span>
                      {record.itemGiven && (
                        <span className="px-2 py-0.5 rounded bg-[#fff3eb] dark:bg-[#2f2612] text-[11px] font-medium text-[#d94300] dark:text-[#ffc400]">
                          {record.itemGiven}
                        </span>
                      )}
                    </div>

                    <div className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff] break-words">
                      {record.donorName || 'Donor'}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5c5852] dark:text-[#b8b8b8]">
                      {record.donorPhone && <span className="font-num">{record.donorPhone}</span>}
                      {record.donorPhone && record.donorArea && <span aria-hidden="true">·</span>}
                      {record.donorArea && <span>{record.donorArea}</span>}
                    </div>
                  </div>

                  <div className="font-num text-xl font-bold text-[#15803d] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                    {formatINR(record.amount)}
                  </div>
                </div>

                {/* Meta line */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5c5852] dark:text-[#b8b8b8] pt-2 border-t border-[#efeae2] dark:border-[#2c2c2c]">
                  <span className="font-num">
                    {formatReceiptDateTime(record.collectionDate, record.collectionTime)}
                  </span>
                  {record.programName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#d94300] dark:text-[#ffc400]">
                        {record.programName}
                      </span>
                    </>
                  )}
                  {record.collectedBy && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>By {record.collectedBy}</span>
                    </>
                  )}
                </div>

                {/* Ready-to-send Actions */}
                <div className="space-y-2">
                  <a
                    href={donorHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() =>
                      onRecordSent?.({
                        record,
                        sentTo: 'donor',
                        whatsappUrl: donorHref,
                        receiptText: donorText,
                      })
                    }
                    className="w-full min-h-[44px] px-4 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors bg-[#15803d] text-[#ffffff] hover:bg-[#166534] dark:bg-[#22c55e] dark:text-[#052e16] dark:hover:bg-[#16a34a]"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>Send to donor on WhatsApp</span>
                  </a>

                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={financeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() =>
                        onRecordSent?.({
                          record,
                          sentTo: 'finance_group',
                          whatsappUrl: financeHref,
                          receiptText: financeText,
                        })
                      }
                      className="min-h-[44px] px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33]"
                    >
                      <Share2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Finance group</span>
                    </a>

                    <button
                      type="button"
                      onClick={() => void handleCopy(record, donorText)}
                      className="min-h-[44px] px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#1c1c1c] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626]"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          <span>Copy text</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Ledger Status & Delete */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#efeae2] dark:border-[#2c2c2c]">
                  {record.recordedToLedger ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803d] dark:text-[#4ade80]">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>In Income Ledger</span>
                    </span>
                  ) : onRecordSavedToLedger ? (
                    <button
                      type="button"
                      disabled={isRecording}
                      onClick={() => void handleRecordToLedger(record)}
                      className="min-h-[44px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold cursor-pointer border border-dashed border-[#d6d1c7] dark:border-[#3a3a3a] text-[#5c5852] dark:text-[#b8b8b8] hover:text-[#1c1c1c] dark:hover:text-[#ffffff] hover:bg-[#f7f6f3] dark:hover:bg-[#262626] disabled:opacity-50"
                    >
                      <BookPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>{isRecording ? 'Adding...' : 'Add to Income Ledger'}</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <ConfirmButton
                    label="Delete"
                    confirmLabel="Confirm delete"
                    onConfirm={() => onDeleteReceipt(record.id)}
                  />
                </div>

                {recError && (
                  <p className="text-xs text-[#dc2626] dark:text-[#f87171]">{recError}</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
