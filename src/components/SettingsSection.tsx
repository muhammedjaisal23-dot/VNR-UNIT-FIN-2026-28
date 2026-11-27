import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Check, Cloud, CloudUpload, Copy, Download, ExternalLink, Globe, ShieldCheck, Upload } from 'lucide-react';
import type { AuthUser, CommitteeMember, DatabaseSnapshot, OrgMeta } from '../types';
import type { LegacyLocalSummary } from '../services/firestoreStore';
import { parseBackupFile } from '../utils/localBackup';
import { ConfirmButton } from './ConfirmButton';

interface SettingsSectionProps {
  org: OrgMeta;
  currentUser: AuthUser;
  committee: CommitteeMember[];
  customExpenseCategories: string[];
  customIncomeCategories: string[];
  legacyLocalData?: LegacyLocalSummary | null;
  onImportLegacyLocalData?: () => Promise<number>;
  onSaveOrg: (payload: { orgName: string; openingBalance: number }) => Promise<void>;
  onAddCommitteeMember: (name: string) => Promise<void>;
  onDeleteCommitteeMember: (id: string) => Promise<void>;
  onAddCustomCategory: (type: 'income' | 'expense', name: string) => Promise<string>;
  onDeleteCustomCategory: (type: 'income' | 'expense', name: string) => Promise<void>;
  onTogglePublicView: (enabled: boolean) => Promise<void>;
  onOpenPublicView: () => void;
  onDownloadBackup: () => void;
  onRestoreBackup: (snapshot: DatabaseSnapshot) => Promise<void>;
  onOpenShareModal: () => void;
}

export function SettingsSection({
  org,
  currentUser,
  committee,
  customExpenseCategories,
  customIncomeCategories,
  legacyLocalData,
  onImportLegacyLocalData,
  onSaveOrg,
  onAddCommitteeMember,
  onDeleteCommitteeMember,
  onAddCustomCategory,
  onDeleteCustomCategory,
  onTogglePublicView,
  onOpenPublicView,
  onDownloadBackup,
  onRestoreBackup,
  onOpenShareModal,
}: SettingsSectionProps) {
  const [orgName, setOrgName] = useState(org.orgName);
  const [openingBalance, setOpeningBalance] = useState(String(org.openingBalance));
  const [savingOrg, setSavingOrg] = useState(false);
  const [orgMsg, setOrgMsg] = useState<string | null>(null);
  const [orgErr, setOrgErr] = useState<string | null>(null);

  const [memberName, setMemberName] = useState('');
  const [addingMember, setAddingMember] = useState(false);
  const [memberErr, setMemberErr] = useState<string | null>(null);

  const [catType, setCatType] = useState<'expense' | 'income'>('expense');
  const [catName, setCatName] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [catErr, setCatErr] = useState<string | null>(null);

  const [togglingPublic, setTogglingPublic] = useState(false);
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);
  const [fallbackPublicLink, setFallbackPublicLink] = useState<string | null>(null);

  const [restoring, setRestoring] = useState(false);
  const [importingLocal, setImportingLocal] = useState(false);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [backupErr, setBackupErr] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const publicViewEnabled = org.publicViewEnabled !== false;
  const publicUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}#public`
      : '#public';

  const handleCopyPublicLink = async () => {
    setFallbackPublicLink(null);
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(publicUrl);
        setCopiedPublicLink(true);
        setTimeout(() => setCopiedPublicLink(false), 2500);
        return;
      }
      throw new Error('Clipboard unavailable');
    } catch {
      setFallbackPublicLink(publicUrl);
    }
  };

  useEffect(() => {
    setOrgName(org.orgName);
    setOpeningBalance(String(org.openingBalance));
  }, [org.orgName, org.openingBalance]);

  const handleSaveOrg = async (e: FormEvent) => {
    e.preventDefault();
    setOrgErr(null);
    setOrgMsg(null);
    const parsed = Number(openingBalance);
    if (!orgName.trim()) {
      setOrgErr('Organisation name cannot be empty.');
      return;
    }
    if (!Number.isFinite(parsed)) {
      setOrgErr('Opening balance must be a valid number.');
      return;
    }
    setSavingOrg(true);
    try {
      await onSaveOrg({ orgName: orgName.trim(), openingBalance: parsed });
      setOrgMsg('Organisation details saved to Cloud.');
      setTimeout(() => setOrgMsg(null), 3000);
    } catch (err) {
      setOrgErr(err instanceof Error ? err.message : 'Failed to save organisation details.');
    } finally {
      setSavingOrg(false);
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    setMemberErr(null);
    if (!memberName.trim()) {
      setMemberErr('Enter a committee member name.');
      return;
    }
    setAddingMember(true);
    try {
      await onAddCommitteeMember(memberName.trim());
      setMemberName('');
    } catch (err) {
      setMemberErr(err instanceof Error ? err.message : 'Failed to add member.');
    } finally {
      setAddingMember(false);
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    setCatErr(null);
    const cleaned = catName.trim().replace(/\s+/g, ' ');
    if (!cleaned) {
      setCatErr('Enter a category name.');
      return;
    }
    setAddingCat(true);
    try {
      await onAddCustomCategory(catType, cleaned);
      setCatName('');
    } catch (err) {
      setCatErr(err instanceof Error ? err.message : 'Failed to add category.');
    } finally {
      setAddingCat(false);
    }
  };

  const handleRestoreFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBackupErr(null);
    setBackupMsg(null);
    setRestoring(true);
    try {
      const text = await file.text();
      const snapshot = parseBackupFile(text);
      await onRestoreBackup(snapshot);
      setBackupMsg('Backup restored to Cloud successfully.');
      setTimeout(() => setBackupMsg(null), 4000);
    } catch (err) {
      setBackupErr(err instanceof Error ? err.message : 'Could not restore backup file.');
    } finally {
      setRestoring(false);
    }
  };

  const handleImportLegacy = async () => {
    if (!onImportLegacyLocalData) return;
    setBackupErr(null);
    setBackupMsg(null);
    setImportingLocal(true);
    try {
      const count = await onImportLegacyLocalData();
      setBackupMsg(`Imported ${count} item${count === 1 ? '' : 's'} from this browser into Cloud sync.`);
      setTimeout(() => setBackupMsg(null), 5000);
    } catch (err) {
      setBackupErr(err instanceof Error ? err.message : 'Could not import previous browser data.');
    } finally {
      setImportingLocal(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Organisation & Opening Balance */}
      <section className="rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-6">
        <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
          Organisation Settings
        </h2>
        <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
          Used across the ledger header, CSV downloads, and PDF financial reports.
        </p>

        {orgErr && (
          <div className="mt-3 p-3 rounded-lg bg-[#fef2f2] dark:bg-[#2c1515] border border-[#fecaca] dark:border-[#612424] text-sm text-[#b91c1c] dark:text-[#fca5a5]">
            {orgErr}
          </div>
        )}
        {orgMsg && (
          <div className="mt-3 p-3 rounded-lg bg-[#ecfdf3] dark:bg-[#132a1c] border border-[#bbf7d0] dark:border-[#1f4d30] text-sm text-[#15803d] dark:text-[#4ade80]">
            {orgMsg}
          </div>
        )}

        <form onSubmit={handleSaveOrg} className="mt-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-6">
            <label className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] mb-1">
              Organisation name
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
            />
          </div>

          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] mb-1">
              Opening balance (₹)
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              required
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className="font-num w-full min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
            />
          </div>

          <div className="sm:col-span-3">
            <button
              type="submit"
              disabled={savingOrg}
              className="w-full min-h-[44px] px-5 rounded-lg text-sm font-semibold whitespace-nowrap cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] disabled:opacity-50 transition-colors"
            >
              {savingOrg ? 'Saving...' : 'Save settings'}
            </button>
          </div>
        </form>
      </section>

      {/* Cloud Sync & Finance Admin Account */}
      <section className="rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff] flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#ff4f00] dark:text-[#ffc400]" />
              <span>Cloud Sync &amp; Finance Admin</span>
            </h2>
            <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
              Connected to Firebase Cloud. Any entry, programme, loan, or donation receipt added via your shared link updates live on all devices.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803d] dark:text-[#4ade80] bg-[#ecfdf3] dark:bg-[#132a1c] border border-[#bbf7d0] dark:border-[#1f4d30] rounded-md px-2.5 py-1 self-start shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{currentUser.email}</span>
          </span>
        </div>
      </section>

      {/* Committee Members */}
      <section className="rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-6">
        <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
          Committee Members
        </h2>
        <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
          Names added here appear in the “Borrowed from” dropdown under Loans and are tagged as Committee. Only visible to the finance admin.
        </p>

        {memberErr && (
          <div className="mt-3 p-3 rounded-lg bg-[#fef2f2] dark:bg-[#2c1515] border border-[#fecaca] dark:border-[#612424] text-sm text-[#b91c1c] dark:text-[#fca5a5]">
            {memberErr}
          </div>
        )}

        <form onSubmit={handleAddMember} className="mt-4 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            maxLength={100}
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            placeholder="Committee member full name"
            className="flex-1 min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
          />
          <button
            type="submit"
            disabled={addingMember}
            className="min-h-[44px] px-5 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] disabled:opacity-50 transition-colors"
          >
            {addingMember ? 'Adding...' : 'Add member'}
          </button>
        </form>

        {committee.length === 0 ? (
          <div className="mt-4 py-8 px-4 text-center rounded-lg border border-dashed border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3]/60 dark:bg-[#121212]/50 text-xs text-[#5c5852] dark:text-[#b8b8b8]">
            No committee members added yet.
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-[#efeae2] dark:divide-[#303030] border border-[#e6e2da] dark:border-[#303030] rounded-lg">
            {committee.map((member) => (
              <li
                key={member.id}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <span className="text-sm font-medium text-[#1c1c1c] dark:text-[#ffffff] break-words min-w-0">
                  {member.name}
                </span>
                <ConfirmButton
                  label="Remove"
                  confirmLabel="Confirm remove"
                  onConfirm={() => onDeleteCommitteeMember(member.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Custom Categories (Expense & Income) */}
      <section className="rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
              Custom Categories
            </h2>
            <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
              Categories added under “Other” (or added here) appear in the Expense and Income dropdowns.
            </p>
          </div>

          <div className="inline-flex p-1 rounded-lg bg-[#f1eee9] dark:bg-[#121212] border border-[#e6e2da] dark:border-[#303030] self-start sm:self-auto">
            <button
              type="button"
              onClick={() => {
                setCatType('expense');
                setCatErr(null);
              }}
              className={`min-h-[40px] px-3.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                catType === 'expense'
                  ? 'bg-[#ff4f00] text-[#ffffff] dark:bg-[#ff6b2b] dark:text-[#1c1c1c]'
                  : 'text-[#5c5852] dark:text-[#b8b8b8]'
              }`}
            >
              Expense ({customExpenseCategories.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setCatType('income');
                setCatErr(null);
              }}
              className={`min-h-[40px] px-3.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                catType === 'income'
                  ? 'bg-[#15803d] text-[#ffffff] dark:bg-[#22c55e] dark:text-[#1c1c1c]'
                  : 'text-[#5c5852] dark:text-[#b8b8b8]'
              }`}
            >
              Income ({customIncomeCategories.length})
            </button>
          </div>
        </div>

        {catErr && (
          <div className="mt-3 p-3 rounded-lg bg-[#fef2f2] dark:bg-[#2c1515] border border-[#fecaca] dark:border-[#612424] text-sm text-[#b91c1c] dark:text-[#fca5a5]">
            {catErr}
          </div>
        )}

        <form onSubmit={handleAddCategory} className="mt-4 flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            maxLength={60}
            value={catName}
            onChange={(e) => setCatName(e.target.value)}
            placeholder={
              catType === 'expense'
                ? 'Add custom expense category (e.g. Electricity)'
                : 'Add custom income category (e.g. Sponsorship)'
            }
            className="flex-1 min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
          />
          <button
            type="submit"
            disabled={addingCat}
            className="min-h-[44px] px-5 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] disabled:opacity-50 transition-colors"
          >
            {addingCat ? 'Adding...' : 'Add category'}
          </button>
        </form>

        {(catType === 'expense' ? customExpenseCategories : customIncomeCategories).length === 0 ? (
          <div className="mt-4 py-6 px-4 text-center rounded-lg border border-dashed border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3]/60 dark:bg-[#121212]/50 text-xs text-[#5c5852] dark:text-[#b8b8b8]">
            No custom {catType} categories added yet.
          </div>
        ) : (
          <ul className="mt-4 divide-y divide-[#efeae2] dark:divide-[#303030] border border-[#e6e2da] dark:border-[#303030] rounded-lg">
            {(catType === 'expense' ? customExpenseCategories : customIncomeCategories).map(
              (cat) => (
                <li key={cat} className="px-4 py-3 flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-[#1c1c1c] dark:text-[#ffffff] break-words min-w-0">
                    {cat}
                  </span>
                  <ConfirmButton
                    label="Remove"
                    confirmLabel="Confirm remove"
                    onConfirm={() => onDeleteCustomCategory(catType, cat)}
                  />
                </li>
              )
            )}
          </ul>
        )}
      </section>

      {/* Public View */}
      <section className="rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff] flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#ff4f00] dark:text-[#ffc400]" />
              <span>Public View</span>
            </h2>
            <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
              Allow anyone with the Public View link to see the live read-only financial summary, programmes, ledger, and charts. Loans, committee members, and donor phone numbers stay hidden.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={publicViewEnabled}
            disabled={togglingPublic}
            onClick={async () => {
              setTogglingPublic(true);
              try {
                await onTogglePublicView(!publicViewEnabled);
              } finally {
                setTogglingPublic(false);
              }
            }}
            className={`min-h-[44px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
              publicViewEnabled
                ? 'bg-[#ff4f00] text-[#ffffff] dark:bg-[#ffc400] dark:text-[#1c1c1c]'
                : 'border border-[#d6d1c7] dark:border-[#303030] bg-[#f7f6f3] dark:bg-[#121212] text-[#5c5852] dark:text-[#b8b8b8]'
            }`}
          >
            {publicViewEnabled ? 'Public View: ON' : 'Public View: OFF'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyPublicLink}
            disabled={!publicViewEnabled}
            className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer border border-[#ff4f00] text-[#d94300] hover:bg-[#fff3eb] dark:border-[#ffc400] dark:text-[#ffc400] dark:hover:bg-[#262626] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {copiedPublicLink ? (
              <>
                <Check className="w-4 h-4 shrink-0" />
                <span>Public link copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" />
                <span>Copy public link</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenPublicView}
            className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer border border-[#d6d1c7] dark:border-[#303030] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#ebe7e0] dark:hover:bg-[#262626] transition-colors"
          >
            <ExternalLink className="w-4 h-4 shrink-0" />
            <span>Open Public View</span>
          </button>
        </div>

        {fallbackPublicLink && (
          <div className="space-y-1">
            <label className="block text-xs text-[#5c5852] dark:text-[#b8b8b8]">
              Copy this public link manually:
            </label>
            <input
              type="text"
              readOnly
              value={fallbackPublicLink}
              onFocus={(e) => e.currentTarget.select()}
              className="font-num w-full min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-xs text-[#1c1c1c] dark:text-[#ffffff]"
            />
          </div>
        )}
      </section>

      {/* Data Backup & Restore (+ Optional Old Local Data Import) */}
      <section className="rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
              Data Backup &amp; Restore
            </h2>
            <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
              Your accounts are synced live to Firebase Cloud across all devices and shared links. Download a JSON backup anytime for offline records.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onDownloadBackup}
              className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] transition-colors"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>Download backup</span>
            </button>
            <button
              type="button"
              disabled={restoring}
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer border border-[#ff4f00] text-[#d94300] hover:bg-[#fff3eb] dark:border-[#ffc400] dark:text-[#ffc400] dark:hover:bg-[#262626] disabled:opacity-50 transition-colors"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>{restoring ? 'Restoring...' : 'Restore backup'}</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleRestoreFileChange}
              className="hidden"
            />
          </div>
        </div>

        {legacyLocalData && onImportLegacyLocalData && (
          <div className="p-4 rounded-xl border border-[#ffc9ad] dark:border-[#524318] bg-[#fff3eb] dark:bg-[#262115] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#9a3412] dark:text-[#fde68a]">
              <p className="font-semibold">Previous browser-only data found on this device</p>
              <p className="mt-0.5 opacity-90">
                {legacyLocalData.entriesCount} ledger entries · {legacyLocalData.programsCount} programmes · {legacyLocalData.savedReceiptsCount} saved receipts · {legacyLocalData.sentReceiptsCount} sent history
              </p>
            </div>
            <button
              type="button"
              disabled={importingLocal}
              onClick={() => void handleImportLegacy()}
              className="min-h-[44px] px-4 inline-flex items-center gap-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] disabled:opacity-50"
            >
              <CloudUpload className="w-4 h-4 shrink-0" />
              <span>{importingLocal ? 'Uploading...' : 'Import to Cloud'}</span>
            </button>
          </div>
        )}

        {backupErr && (
          <div className="p-3 rounded-lg bg-[#fef2f2] dark:bg-[#2c1515] border border-[#fecaca] dark:border-[#612424] text-sm text-[#b91c1c] dark:text-[#fca5a5]">
            {backupErr}
          </div>
        )}
        {backupMsg && (
          <div className="p-3 rounded-lg bg-[#ecfdf3] dark:bg-[#132a1c] border border-[#bbf7d0] dark:border-[#1f4d30] text-sm text-[#15803d] dark:text-[#4ade80]">
            {backupMsg}
          </div>
        )}
      </section>

      {/* Access shortcut */}
      <section className="rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
            Secretaries &amp; View-Only Access
          </h2>
          <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
            Invite programme secretaries by Google email or manage who has view-only access.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenShareModal}
          className="min-h-[44px] px-5 rounded-lg text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer border border-[#ff4f00] text-[#d94300] hover:bg-[#fff3eb] dark:border-[#ffc400] dark:text-[#ffc400] dark:hover:bg-[#262626] transition-colors"
        >
          Manage Share &amp; Access
        </button>
      </section>
    </div>
  );
}
