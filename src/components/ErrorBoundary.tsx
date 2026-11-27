import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || 'An unexpected error occurred.';
    let friendly = raw;
    let isQuotaError = raw.toLowerCase().includes('quota exceeded');

    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === 'string') {
        if (parsed.error.toLowerCase().includes('quota exceeded')) {
          isQuotaError = true;
          friendly =
            'Daily Firestore free-tier quota was reached. Quota resets tomorrow, or you can upgrade in the Firebase console.';
        } else if (parsed.error.toLowerCase().includes('permission')) {
          friendly = `Permission denied while accessing ${parsed.path || 'database'}. Please sign in with an authorized account.`;
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      // Non-JSON error message
    }

    return {
      hasError: true,
      message: friendly,
      isQuotaError,
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center px-4 bg-[#f7f6f3] dark:bg-[#121212] text-[#1c1c1c] dark:text-[#ffffff]">
          <div className="w-full max-w-md rounded-2xl bg-[#ffffff] dark:bg-[#1c1c1c] border border-[#e6e2da] dark:border-[#303030] p-6 text-center space-y-4 shadow-sm">
            <AlertTriangle className="w-8 h-8 text-[#dc2626] dark:text-[#f87171] mx-auto" />
            <div>
              <h1 className="text-base font-bold text-[#1c1c1c] dark:text-[#ffffff]">
                {this.state.isQuotaError ? 'Firestore Quota Reached' : 'Something went wrong'}
              </h1>
              <p className="text-sm text-[#5c5852] dark:text-[#b8b8b8] mt-1.5 break-words">
                {this.state.message}
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 inline-flex items-center gap-2 rounded-lg text-sm font-semibold cursor-pointer bg-[#ff4f00] text-[#ffffff] hover:bg-[#e04500] dark:bg-[#ffc400] dark:text-[#1c1c1c] dark:hover:bg-[#ffcf33]"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload App</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
