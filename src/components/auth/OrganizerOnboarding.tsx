'use client';

import { motion } from 'motion/react';
import { CreditCard, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { AuthUiError } from '@/lib/auth-error-messages';

export const slideVariants = {
    enter: (direction: number) => ({ x: direction > 0 ? 40 : -40, opacity: 0 }),
    center: { x: 0, opacity: 1 },
    exit: (direction: number) => ({ x: direction < 0 ? 40 : -40, opacity: 0 }),
};

export function AuthErrorMessage({ error }: { error: AuthUiError }) {
    return (
        <>
            {error.message}
            {error.showSupportLink ? (
                <>
                    {' '}
                    <a
                        href="/contact"
                        className="text-(--brand-teal) hover:text-(--brand-cyan) font-medium underline underline-offset-2 transition-colors"
                    >
                        Contact support
                    </a>.
                </>
            ) : null}
        </>
    );
}

export function SignupError({ error, fadeOnly }: { error: AuthUiError | null; fadeOnly?: boolean }) {
    if (!error) return null;
    return (
        <motion.p
            initial={fadeOnly ? { opacity: 0 } : { opacity: 0, y: -10 }}
            animate={fadeOnly ? { opacity: 1 } : { opacity: 1, y: 0 }}
            className="text-sm text-rose-600 bg-rose-50 dark:bg-rose-950/30 p-4 rounded-xl border border-rose-200 dark:border-rose-800"
        >
            <AuthErrorMessage error={error} />
        </motion.p>
    );
}

export function StripeSetup({ signup, error, isLoading, handleStripeConnect, handleComplete }: {
    signup?: boolean;
    error: AuthUiError | null;
    isLoading: boolean;
    handleStripeConnect: () => void;
    handleComplete: () => void;
}) {
    return (
        <>
            <div className="text-center">
                <h2 className="text-2xl lg:text-3xl font-display font-bold text-slate-800 dark:text-white">
                    Set up payments
                </h2>
                {!signup && (
                    <p className="text-slate-600 dark:text-slate-400 mt-1">
                        Connect Stripe to receive payouts for ticket sales
                    </p>
                )}
            </div>

            <motion.div
                initial={{ scale: 0.9, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.2 }}
                className={`${signup ? 'bg-linear-to-br' : 'bg-gradient-to-br'} from-violet-50 via-indigo-50 to-purple-50 dark:from-violet-950/30 dark:via-indigo-950/30 dark:to-purple-950/30 rounded-3xl p-10 text-center relative overflow-hidden`}
            >
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(139,92,246,0.15),transparent_50%)]" />
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_70%_80%,rgba(99,102,241,0.15),transparent_50%)]" />
                <div className="relative">
                    <motion.div
                        animate={{ y: [0, -5, 0] }}
                        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
                        className={`w-20 h-20 mx-auto mb-6 ${signup ? 'bg-linear-to-r' : 'bg-gradient-to-br'} from-violet-500 to-indigo-600 rounded-3xl flex items-center justify-center shadow-2xl shadow-violet-500/30`}
                    >
                        <CreditCard className="h-10 w-10 text-white" />
                    </motion.div>
                    <h3 className="font-bold text-xl text-slate-800 dark:text-white mb-2">Stripe Connect</h3>
                    <p className="text-slate-600 dark:text-slate-400">
                        Secure payment processing for your events
                    </p>
                </div>
            </motion.div>

            <SignupError error={error} />

            <div className="space-y-3">
                <Button
                    onClick={handleStripeConnect}
                    disabled={isLoading}
                    className={`w-full h-14 text-lg font-semibold ${signup ? 'bg-linear-to-r' : 'bg-gradient-to-r'} from-violet-500 to-indigo-600 hover:from-violet-600 hover:to-indigo-700 shadow-xl shadow-violet-500/20`}
                >
                    {isLoading ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                        <>
                            <CreditCard className="mr-2 h-5 w-5" />
                            Connect Stripe Account
                        </>
                    )}
                </Button>

                <Button
                    variant="ghost"
                    onClick={handleComplete}
                    disabled={isLoading}
                    className={signup ? 'w-full h-12 text-slate-500 hover:text-slate-700' : 'w-full'}
                >
                    {signup ? 'Skip for now, set up later in Settings' : 'Skip for now'}
                </Button>
            </div>

            <p className="text-xs text-center text-slate-500">
                {signup
                    ? 'You can publish free events without Stripe. Paid events require payment setup.'
                    : 'You can set up payments later in your dashboard settings'}
            </p>
        </>
    );
}
