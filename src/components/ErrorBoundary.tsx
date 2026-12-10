import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[TradeMaster ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0A0D12] text-[#E6ECF5] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#11161F] border border-[#263143] rounded-lg p-6 space-y-4">
            <h1 className="text-base font-semibold text-[#F8FAFC]">
              Workspace View Recovery
            </h1>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              A temporary view synchronization error occurred ({this.state.message}). Reset the workspace view to continue.
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 bg-[#D4A843] hover:bg-[#E1B95A] text-[#0A0D12] text-xs font-semibold rounded cursor-pointer"
              >
                Recover Workspace
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 bg-[#161E2B] hover:bg-[#1E293B] border border-[#2A3649] text-[#E6ECF5] text-xs font-medium rounded cursor-pointer"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
