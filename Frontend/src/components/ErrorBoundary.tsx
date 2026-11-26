import React from 'react';
import ErrorModal from "./ErrorModal.tsx";

type ErrorBoundaryProps = {
    children: React.ReactNode;
};

type ErrorBoundaryState = {
    hasError: boolean;
    error?: Error;
};

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
    constructor(props: ErrorBoundaryProps) {
        super(props);
        this.state = {hasError: false};
    }

    static getDerivedStateFromError(error: Error) {
        return {hasError: true, error};
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        // Log error to monitoring service if needed
        console.error('ErrorBoundary caught an error', error, errorInfo);
    }

    render() {

        if (this.state.hasError) {
            // For development, show detailed error message
            // For production, show generic message because detailed errors may leak sensitive info
            return <ErrorModal
                title={'Something went wrong.'}
                message={window.location.hostname === 'localhost' ? this.state.error?.message : 'Please check logs.'}
                isOpen={true}
                onClose={() => window.location.reload()}
            />;
        }
        return this.props.children;
    }
}
