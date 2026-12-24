import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Clears the error when this changes, e.g. when another tab is selected. */
  resetKey?: string;
  fullScreen?: boolean;
}

/** Shows a reload prompt instead of a blank page when a screen fails to load or render. */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidUpdate(prev: ErrorBoundaryProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className={`flex flex-col items-center justify-center gap-3 p-8 text-center ${
          this.props.fullScreen ? 'min-h-screen stadium-bg' : 'flex-1'
        }`}
      >
        <p className="text-sm font-semibold text-slate-300">
          This screen could not be loaded. Check your connection and reload.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-xl kpfs-gradient px-5 py-2 text-xs font-extrabold uppercase text-white shadow-glowKpfs hover:brightness-110"
        >
          Reload
        </button>
      </div>
    );
  }
}
