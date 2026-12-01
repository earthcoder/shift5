import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('SHIFT // 5 ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let displayMsg = this.state.message;
      if (displayMsg.includes('Quota exceeded')) {
        displayMsg = 'Daily database quota reached. Please try again tomorrow.';
      } else if (displayMsg.startsWith('{') && displayMsg.includes('"operationType"')) {
        displayMsg = 'A cloud sync permission error occurred. Try signing in again or reloading.';
      }

      return (
        <div className="h-[100dvh] w-screen bg-[#0B1220] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#131F35] border border-slate-700 rounded-xl p-6 space-y-4">
            <div className="text-xs font-mono-tabular text-amber-400">SHIFT // 5 RECOVERY</div>
            <h1 className="font-display text-xl font-bold text-white">Something went wrong</h1>
            <p className="text-sm text-slate-300 leading-relaxed">{displayMsg}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm cursor-pointer"
            >
              Reload Factory Floor
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
