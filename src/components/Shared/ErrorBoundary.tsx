import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackLabel?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render errors in child components and displays a friendly fallback.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="error-boundary-fallback">
          <div className="error-boundary-title">
            {this.props.fallbackLabel || '这个面板加载出了点问题'}
          </div>
          <div className="error-boundary-message">{this.state.error.message}</div>
          <button
            type="button"
            className="primary-button"
            onClick={() => this.setState({ error: null })}
          >
            重新加载
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
