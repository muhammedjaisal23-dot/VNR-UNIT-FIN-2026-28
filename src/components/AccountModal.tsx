import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  LogOut,
  Mail,
  RefreshCw,
  X,
} from 'lucide-react';
import type { AuthUser, ManagedUser } from '../types';
import { ConfirmButton } from './ConfirmButton';

interface AccountModalProps {
  open: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  users?: ManagedUser[];
  publicViewEnabled: boolean;
  onTogglePublicView: (enabled: boolean) => Promise<void>;
  onOpenPublicView: () => void;
  onSwitchGoogleAccount: () => Promise<void>;
  onLogout: () => Promise<void>;
  onInviteUser: (payload: {
    email: string;
    name: string;
    role: 'secretary' | 'viewer';
  }) => Promise<void>;
  onRemoveUser: (id: string) => Promise<void>;
}

export function AccountModal({
  open,
  onClose,
  currentUser,
  users = [],
  publicViewEnabled,
  onTogglePublicView,
  onOpenPublicView,
  onSwitchGoogleAccount,
  onLogout,
  onInviteUser,
  onRemoveUser,
}: AccountModalProps) {
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'secretary' | 'viewer'>('secretary');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);
  const [fallbackPublicLink, setFallbackPublicLink] = useState<string | null>(null);

  if (!open) return null;

  const isAdmin = currentUser.role === 'admin';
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

  const handleInvite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!inviteEmail.trim() || !inviteEmail.includes('@')) {
      setError('Enter a valid Google email address to invite.');
      return;
    }
    setBusy(true);
    try {
      await onInviteUser({
        email: inviteEmail.trim(),
        name: inviteName.trim() || inviteEmail.trim().split('@')[0],
        role: inviteRole,
      });
      setNotice(
        `Invited ${inviteEmail.trim()} as ${inviteRole === 'secretary' ? 'Secretary' : 'View-only'}. They can now sign in with Google.`
      );
      setInviteEmail('');
      setInviteName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to invite user.');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchAccount = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSwitchGoogleAccount();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not switch Google account.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await onLogout();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const roleLabel =
    currentUser.role === 'admin'
      ? 'Finance Admin'
      : currentUser.role === 'secretary'
        ? 'Secretary'
        : 'View-only';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1c1c1c]/70 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Account and access management"
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-5 sm:p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-[#e6e2da] dark:border-[#303030]">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
              Account &amp; Access
            </h2>
            <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-0.5 break-all">
              Signed in as <strong className="text-[#1c1c1c] dark:text-[#ffffff]">{currentUser.name}</strong> ({roleLabel}) · {currentUser.email}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleSignOut}
              disabled={busy}
              className="min-h-[40px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium border border-[#d6d1c7] dark:border-[#3f3f3f] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626] cursor-pointer disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dialog"
              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-[#5c5852] dark:text-[#b8b8b8] hover:bg-[#f1eee9] dark:hover:bg-[#262626] cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-[#fef2f2] dark:bg-[#2c1515] border border-[#fecaca] dark:border-[#612424] text-sm text-[#b91c1c] dark:text-[#fca5a5]">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 p-3 rounded-lg bg-[#ecfdf3] dark:bg-[#132a1c] border border-[#bbf7d0] dark:border-[#1f4d30] text-sm text-[#15803d] dark:text-[#4ade80]">
            {notice}
          </div>
        )}

        {/* Public View Share Option (Admin only) */}
        {isAdmin && (
          <div className="mt-5 pb-6 border-b border-[#e6e2da] dark:border-[#303030]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff] flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#ff4f00] dark:text-[#ffc400]" />
                  <span>Public View Link</span>
                </h3>
                <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
                  Open or share a live read-only unit finance report. Loans, committee members, and donor phone numbers stay private.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await onTogglePublicView(!publicViewEnabled);
                    setNotice(
                      !publicViewEnabled ? 'Public View enabled.' : 'Public View turned off.'
                    );
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Failed to update Public View.');
                  } finally {
                    setBusy(false);
                  }
                }}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                  publicViewEnabled
                    ? 'bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33]'
                    : 'border border-[#d6d1c7] dark:border-[#3f3f3f] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626]'
                }`}
              >
                {publicViewEnabled ? 'Public View: ON' : 'Public View: OFF'}
              </button>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyPublicLink}
                disabled={!publicViewEnabled}
                className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold border border-[#ff4f00] text-[#d94300] hover:bg-[#fff3eb] dark:border-[#ffc400] dark:text-[#ffc400] dark:hover:bg-[#262626] whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {copiedPublicLink ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Public link copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy public link</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenPublicView();
                  onClose();
                }}
                className="min-h-[44px] px-3.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-medium border border-[#d6d1c7] dark:border-[#3f3f3f] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626] whitespace-nowrap cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Preview Public View</span>
              </button>
            </div>

            {fallbackPublicLink && (
              <div className="mt-2.5 space-y-1">
                <label className="block text-[11px] text-[#5c5852] dark:text-[#b8b8b8]">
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
          </div>
        )}

        {/* Invite Secretary or Viewer by Google Email (Admin only) */}
        {isAdmin && (
          <div className="mt-5 pb-6 border-b border-[#e6e2da] dark:border-[#303030]">
            <h3 className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff] flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#ff4f00] dark:text-[#ffc400]" />
              <span>Invite Secretary or Viewer by Google Email</span>
            </h3>
            <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-1">
              Secretaries sign in with their Google email and can only record expenses through a programme link copied from Programmes. They never see loans, committee members, or saved receipts.
            </p>

            <form onSubmit={handleInvite} className="mt-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] mb-1">
                    Google email address
                  </label>
                  <input
                    type="email"
                    required
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="secretary@gmail.com"
                    className="w-full min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] mb-1">
                    Display name
                  </label>
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="e.g. Rashid K."
                    className="w-full min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-[#5c5852] dark:text-[#b8b8b8] mb-1">
                    Access role
                  </label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value as 'secretary' | 'viewer')}
                    className="w-full min-h-[44px] px-3 rounded-lg border border-[#d6d1c7] dark:border-[#3f3f3f] bg-[#f7f6f3] dark:bg-[#121212] text-sm text-[#1c1c1c] dark:text-[#ffffff] focus:outline-none focus:ring-2 focus:ring-[#ff4f00] dark:focus:ring-[#ffc400]"
                  >
                    <option value="secretary">Secretary (programme expenses only)</option>
                    <option value="viewer">View-only user</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[44px] px-5 rounded-lg text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] disabled:opacity-50"
                >
                  {busy ? 'Saving...' : 'Save access'}
                </button>
              </div>
            </form>

            {users.length > 0 && (
              <div className="mt-5">
                <h4 className="text-xs font-semibold text-[#5c5852] dark:text-[#b8b8b8] mb-2">
                  People with access ({users.length})
                </h4>
                <div className="divide-y divide-[#efeae2] dark:divide-[#303030] border border-[#e6e2da] dark:border-[#303030] rounded-lg">
                  {users.map((u) => (
                    <div
                      key={u.id}
                      className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-[#1c1c1c] dark:text-[#ffffff] break-words">
                          {u.name}
                          <span className="ml-2 text-xs font-normal text-[#5c5852] dark:text-[#b8b8b8]">
                            · {u.role === 'admin' ? 'Finance Admin' : u.role === 'secretary' ? 'Secretary' : 'View-only'}
                          </span>
                        </div>
                        <div className="text-xs text-[#5c5852] dark:text-[#b8b8b8] break-all">
                          {u.email}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {u.role !== 'admin' && (
                          <ConfirmButton
                            label="Revoke"
                            confirmLabel="Confirm revoke"
                            onConfirm={() => onRemoveUser(u.id)}
                          />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Switch Google Account */}
        <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1c1c1c] dark:text-[#ffffff]">
              Switch Google Account
            </h3>
            <p className="text-xs text-[#5c5852] dark:text-[#b8b8b8] mt-0.5">
              Sign in with a different authorized Google account on this device.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSwitchAccount()}
            className="min-h-[44px] px-4 inline-flex items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer border border-[#ff4f00] text-[#d94300] hover:bg-[#fff3eb] dark:border-[#ffc400] dark:text-[#ffc400] dark:hover:bg-[#262626] disabled:opacity-50"
          >
            <RefreshCw className="w-4 h-4 shrink-0" />
            <span>Switch account</span>
          </button>
        </div>
      </div>
    </div>
  );
}
