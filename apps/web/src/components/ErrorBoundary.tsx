'use client';

import React from 'react';
import { IconAlert } from './icons';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  override componentDidCatch(error: Error): void {
    console.error('BugSnap UI boundary caught error:', error.message);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#15151B] flex items-center justify-center p-6">
          <div className="neo-surface max-w-md w-full p-8 text-center">
            <div className="neo-inset w-12 h-12 rounded-xl flex items-center justify-center mx-auto mb-4 text-[#FB7185]">
              <IconAlert size={22} />
            </div>
            <h2 className="text-lg font-semibold text-[#F5F3FA] mb-2">Interface Recovery</h2>
            <p className="text-sm text-[#A09DAC] mb-6">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="neo-btn-primary"
            >
              Retry View
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
