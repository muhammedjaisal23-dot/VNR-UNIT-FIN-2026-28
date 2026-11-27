import { useState } from 'react';
import { AlertCircle, Cloud, Globe, ShieldCheck } from 'lucide-react';

interface AdminAuthScreenProps {
  orgName: string;
  publicViewEnabled: boolean;
  onGoogleSignIn: () => Promise<void>;
  onOpenPublicView: () => void;
}

export function AdminAuthScreen({
  orgName,
  publicViewEnabled,
  onGoogleSignIn,
  onOpenPublicView,
}: AdminAuthScreenProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      await onGoogleSignIn();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not sign in with Google.';
      if (msg.includes('popup-closed-by-user') || msg.includes('cancelled-popup-request')) {
        setError('Sign-in popup was closed. Tap Continue with Google to try again.');
      } else if (msg.includes('popup-blocked')) {
        setError('Popup was blocked by your browser. Please allow popups for this site and try again.');
      } else if (msg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setError(
          `This domain (${host}) is not authorized for Google Sign-In yet. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`
        );
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex-1 flex items-center justify-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-md rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="w-12 h-12 rounded-xl bg-[#fff3eb] dark:bg-[#262626] border border-[#ffc9ad] dark:border-[#3f3f3f] flex items-center justify-center text-[#ff4f00] dark:text-[#ffc400]">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-[#1c1c1c] dark:text-[#ffffff] tracking-tight">
            {orgName} Finance
          </h1>
          <p className="text-xs sm:text-sm text-[#5c5852] dark:text-[#b8b8b8] mt-1.5 leading-relaxed">
            Sign in with your authorized Google account. Every ledger entry, programme, and donation receipt syncs live across your shared link and all devices.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-[#fef2f2] dark:bg-[#2c1515] border border-[#fecaca] dark:border-[#612424] text-xs sm:text-sm text-[#b91c1c] dark:text-[#fca5a5] flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSignIn()}
            className="w-full min-h-[48px] px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-3 cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33] disabled:opacity-60 transition-colors"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.38-1.56 4.04-5.27 4.04-3.17 0-5.76-2.62-5.76-5.85s2.59-5.85 5.76-5.85c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.79 3.89 14.69 3 12.17 3 7.1 3 3 7.1 3 12.27s4.1 9.27 9.17 9.27c5.29 0 8.8-3.72 8.8-8.95 0-.6-.06-1.06-.14-1.49z"
              />
            </svg>
            <span>{busy ? 'Signing in...' : 'Continue with Google'}</span>
          </button>

          {publicViewEnabled && (
            <button
              type="button"
              disabled={busy}
              onClick={onOpenPublicView}
              className="w-full min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer border border-[#d6d1c7] dark:border-[#3f3f3f] text-[#1c1c1c] dark:text-[#ffffff] hover:bg-[#f1eee9] dark:hover:bg-[#262626] disabled:opacity-50 transition-colors"
            >
              <Globe className="w-4 h-4 text-[#ff4f00] dark:text-[#ffc400]" />
              <span>Open Public Read-Only Report</span>
            </button>
          )}
        </div>

        <div className="pt-4 border-t border-[#efeae2] dark:border-[#303030] flex items-center justify-center gap-2 text-xs text-[#5c5852] dark:text-[#b8b8b8]">
          <Cloud className="w-3.5 h-3.5 text-[#ff4f00] dark:text-[#ffc400] shrink-0" />
          <span>One account · Live cloud sync · No separate registration</span>
        </div>
      </div>
    </div>
  );
}
