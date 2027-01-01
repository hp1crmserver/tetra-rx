import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{children: React.ReactNode}, State> {
  public state: State = {hasError: false, message: ''};

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Error inesperado al renderizar la interfaz.',
    };
  }

  public componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('TETRA RX ErrorBoundary:', error, info.componentStack);
  }

  public render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#080C12] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full border border-rose-500/50 bg-[#0F1622] p-6">
            <h1 className="text-base font-semibold text-rose-300">
              No se pudo iniciar TETRA RX
            </h1>
            <p className="mt-2 font-mono text-xs text-slate-300 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                try {
                  localStorage.removeItem('tetra_rx_session_v1');
                  localStorage.removeItem('tetra_rx_calls_v1');
                  localStorage.removeItem('tetra_rx_memories_v1');
                  localStorage.removeItem('tetra_rx_theme_v1');
                } catch {
                  // ignore
                }
                window.location.reload();
              }}
              className="mt-4 bg-cyan-500 px-4 py-2 text-xs font-medium text-slate-950 hover:bg-cyan-400 cursor-pointer"
            >
              Restablecer ajustes y recargar
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
