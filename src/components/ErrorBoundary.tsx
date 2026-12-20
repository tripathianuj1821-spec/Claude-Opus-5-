import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

function getFriendlyMessage(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Your session does not have permission to access this data. Please sign out and sign in again.';
      }
      return 'We ran into an unexpected account sync error. Please reload and try again.';
    }
  } catch {
    // not JSON
  }
  return 'Something went wrong while loading the app. Please reload to continue.';
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: getFriendlyMessage(error.message || ''),
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Unhandled UI error:', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F9F9F8] dark:bg-[#191918] text-[#1A1918] dark:text-[#EFECE6]">
          <div className="max-w-md w-full rounded-2xl border border-[#E4E2DB] dark:border-[#2E2D2A] bg-[#FFFFFF] dark:bg-[#222220] p-6 text-center shadow-sm">
            <h1 className="text-[18px] font-semibold mb-2">Something went wrong</h1>
            <p className="text-[13.5px] leading-relaxed text-[#66625A] dark:text-[#9A958C] mb-5">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#A84A2C] hover:bg-[#8F3D23] dark:bg-[#D47B5B] dark:hover:bg-[#E18D6F] text-white dark:text-[#191918] text-[13px] font-medium transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reload app</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
