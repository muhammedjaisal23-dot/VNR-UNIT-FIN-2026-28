import { useMemo, useState } from 'react';
import {
  Banknote,
  Check,
  Clock,
  Copy,
  MessageCircle,
  Plus,
  Search,
  Smartphone,
} from 'lucide-react';
import { formatINR } from '../utils/format';
import {
  copyTextSafe,
  formatHistoryTimestamp,
  formatReceiptDateTime,
  type SentReceiptHistoryItem,
} from '../utils/receiptHelpers';
import { ConfirmButton } from './ConfirmButton';

interface ReceiptHistorySectionProps {
  history: SentReceiptHistoryItem[];
  onResend: (id: string) => void;
  onRemoveHistoryItem: (id: string) => void;
  onCreateNew: () => void;
}

export function ReceiptHistorySection({
  history,
  onResend,
  onRemoveHistoryItem,
  onCreateNew,
}: ReceiptHistorySectionProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'ALL' | 'CASH' | 'UPI'>('ALL');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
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
  }, [history, searchQuery, modeFilter]);

  const filteredTotal = useMemo(
    () => filteredHistory.reduce((sum, item) => sum + item.amount, 0),
    [filteredHistory]
  );

  const handleCopy = async (item: SentReceiptHistoryItem) => {
    if (!item.receiptText) return;
    const ok = await copyTextSafe(item.receiptText);
    if (ok) {
      setCopiedId(item.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 2200);
    }
  };

  if (history.length === 0) {
    return (
      <section className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-8 text-center space-y-3">
        <p className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
          No sent receipts yet
        </p>
        <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] max-w-sm mx-auto">
          Every receipt you send on WhatsApp is recorded here with its original share link so you can resend it in one tap.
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
    <section aria-label="Receipt history" className="space-y-4">
      {/* Search & Mode Filter */}
      <div className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5c5852] dark:text-[#b8b8b8]">
          <span>
            Showing{' '}
            <span className="font-num font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
              {filteredHistory.length}
            </span>{' '}
            sent {filteredHistory.length === 1 ? 'receipt' : 'receipts'}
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
              aria-label="Search sent receipt history"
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

      {/* Sent Receipts List */}
      {filteredHistory.length === 0 ? (
        <div className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-dashed border-[#d6d1c7] dark:border-[#3f3f3f] p-8 text-center">
          <p className="text-sm font-medium text-[#1c1c1c] dark:text-[#ffffff]">
            No sent receipts match your search
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredHistory.map((item) => {
            const isCopied = copiedId === item.id;
            return (
              <article
                key={item.id}
                className="rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-5 space-y-3.5"
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-num text-sm font-bold text-[#1c1c1c] dark:text-[#ffffff]">
                        {item.receiptNumber}
                      </span>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#f1eee9] dark:bg-[#262626] text-[11px] font-semibold text-[#5c5852] dark:text-[#d4d4d4]">
                        {item.paymentMode === 'UPI' ? (
                          <Smartphone className="w-3 h-3 shrink-0" />
                        ) : (
                          <Banknote className="w-3 h-3 shrink-0" />
                        )}
                        <span>{item.paymentMode}</span>
                      </span>
                      <span className="text-[11px] font-medium text-[#5c5852] dark:text-[#b8b8b8]">
                        {item.sentTo === 'finance_group' ? 'Finance group' : 'Donor WhatsApp'}
                      </span>
                    </div>

                    <div className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff] break-words">
                      {item.donorName || 'Donor'}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5c5852] dark:text-[#b8b8b8]">
                      {item.donorPhone && <span className="font-num">{item.donorPhone}</span>}
                      {item.donorPhone && item.donorArea && <span aria-hidden="true">·</span>}
                      {item.donorArea && <span>{item.donorArea}</span>}
                      {item.itemGiven && (
                        <>
                          {(item.donorPhone || item.donorArea) && <span aria-hidden="true">·</span>}
                          <span className="text-[#d94300] dark:text-[#ffc400] font-medium">
                            {item.itemGiven}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="font-num text-xl font-bold text-[#15803d] dark:text-[#4ade80] whitespace-nowrap shrink-0">
                    {formatINR(item.amount)}
                  </div>
                </div>

                {/* Timestamps & Programme */}
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#5c5852] dark:text-[#b8b8b8] pt-2 border-t border-[#efeae2] dark:border-[#2c2c2c]">
                  <span className="inline-flex items-center gap-1 font-num">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>Sent {formatHistoryTimestamp(item.sentAt)}</span>
                  </span>
                  {item.resendCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-num">
                        Resent {item.resendCount}×
                        {item.lastResentAt ? ` (${formatHistoryTimestamp(item.lastResentAt)})` : ''}
                      </span>
                    </>
                  )}
                  {item.programName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[#d94300] dark:text-[#ffc400]">
                        {item.programName}
                      </span>
                    </>
                  )}
                  {(item.collectionDate || item.collectionTime) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-num">
                        Collected {formatReceiptDateTime(item.collectionDate, item.collectionTime)}
                      </span>
                    </>
                  )}
                </div>

                {/* Resend + Copy + Remove */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={item.originalWhatsAppUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => onResend(item.id)}
                    className="flex-1 min-w-[140px] min-h-[44px] px-4 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors bg-[#15803d] text-[#ffffff] hover:bg-[#166534] dark:bg-[#22c55e] dark:text-[#052e16] dark:hover:bg-[#16a34a]"
                  >
                    <MessageCircle className="w-4 h-4 shrink-0" />
                    <span>Resend</span>
                  </a>

                  {item.receiptText && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(item)}
                      className="min-h-[44px] px-3.5 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer border border-[#d6d1c7] dark:border-[#3a3a3a] bg-[#ffffff] dark:bg-[#1c1c1c] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626]"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0 text-[#15803d] dark:text-[#4ade80]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  )}

                  <ConfirmButton
                    label="Remove"
                    confirmLabel="Confirm remove"
                    onConfirm={() => onRemoveHistoryItem(item.id)}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
