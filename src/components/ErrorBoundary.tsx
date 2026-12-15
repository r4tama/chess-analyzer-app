import { Component, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Batas kesalahan React: menangkap error runtime pada render anak agar
 * aplikasi tidak pernah berakhir di layar kosong tanpa pesan apa pun.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'Kesalahan tak terduga.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('[ErrorBoundary]', error);
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, message: '' });
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex flex-col items-center gap-3 px-6 pt-10 text-center">
          <span className="text-3xl" aria-hidden="true">
            ⚠️
          </span>
          <p className="text-sm font-semibold text-slate-200">
            Ups, terjadi kendala saat menampilkan halaman ini.
          </p>
          <p className="max-w-[300px] text-xs text-slate-500">Silakan coba lagi atau buka menu lain.</p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="tap-target rounded-lg bg-classification-best px-4 py-2 text-sm font-semibold text-surface-950"
          >
            Coba Lagi
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
