import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(err: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: err instanceof Error ? err.message : 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(err: unknown, info: React.ErrorInfo): void {
    console.error('EZ DTF Studio ErrorBoundary caught:', err, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] w-full flex items-center justify-center bg-[var(--bg-app)] text-[var(--text-primary)] p-6">
          <div className="max-w-md w-full rounded-xl border border-[var(--border-strong)] bg-[var(--bg-panel)] p-6 space-y-4 shadow-2xl">
            <h1 className="text-base font-semibold">EZ DTF Studio hit an unexpected error</h1>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              {this.state.message}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-3.5 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-btn)] hover:bg-[var(--bg-btn-hover)] text-xs font-medium cursor-pointer"
              >
                Try Recover
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-3.5 py-2 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold cursor-pointer"
              >
                Reload Studio
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

