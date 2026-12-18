"use client";

import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * React Error Boundary guarding the Command Center UI against runtime render faults.
 */
export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || "Unexpected rendering fault in Command Center.",
    };
  }

  override componentDidCatch(): void {
    // Error details intentionally suppressed from exposing raw stacks to UI
  }

  handleReset = (): void => {
    this.setState({ hasError: false, message: "" });
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="m-6 rounded-2xl border border-rose-200 bg-rose-50 p-6 text-rose-950 shadow-sm"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-6 w-6 shrink-0 text-rose-600" aria-hidden="true" />
            <h2 className="text-lg font-bold">
              Command Center Interface Recovery
            </h2>
          </div>
          <p className="mt-2 text-sm text-rose-800">{this.state.message}</p>
          <button
            type="button"
            onClick={this.handleReset}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reload View
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
