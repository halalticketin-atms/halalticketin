import { toast as sonnerToast } from 'sonner';
import { ApiError } from './api';
import { getBackendErrorMessage } from './api-errors';

interface ToastOptions {
    /** Optional description text shown below the main message */
    description?: string;
    /** Duration in milliseconds (default: 4000) */
    duration?: number;
    /** Action button configuration */
    action?: {
        label: string;
        onClick: () => void;
    };
    /** Custom icon (emoji or text) */
    icon?: string;
    /** Toast position on screen */
    position?: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
}

const statusMessages: Record<number, string> = {
    400: 'Invalid request. Please check your input',
    401: 'Please sign in to continue',
    403: "You don't have permission to do this",
    404: "We couldn't find what you're looking for",
    409: 'This action conflicts with existing data',
    429: 'Too many requests. Please wait a moment',
    500: 'Something went wrong. Please try again later',
    502: 'Server is temporarily unavailable',
    503: 'Service is temporarily unavailable',
};

export function getUserFriendlyMessage(error: unknown): string {
    if (error instanceof ApiError) {
        return getBackendErrorMessage(error.payload, '') || statusMessages[error.status] || error.message;
    }
    if (error instanceof Error) return error.message;
    return typeof error === 'string' ? error : 'An unexpected error occurred';
}

const messageToast = (kind: 'success' | 'warning' | 'info') =>
    (message: string, options?: ToastOptions) =>
        sonnerToast[kind](message, { ...options, duration: options?.duration || 4000 });

function error(err: unknown, customMessage?: string, options?: Omit<ToastOptions, 'description'>) {
    const message = customMessage || getUserFriendlyMessage(err);
    const payload = err instanceof ApiError ? err.payload : undefined;
    const details = payload && typeof payload === 'object' && 'details' in payload ? payload.details : undefined;

    if (process.env.NODE_ENV === 'development') {
        console.error('Toast Error:', err);
    }

    return sonnerToast.error(message, {
        ...options,
        description: typeof details === 'string' ? details : undefined,
        duration: options?.duration || 5000,
    });
}

export const toast = {
    success: messageToast('success'),
    error,
    warning: messageToast('warning'),
    info: messageToast('info'),
};
