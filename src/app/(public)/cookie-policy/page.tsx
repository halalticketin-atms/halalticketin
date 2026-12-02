'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { LazyMotion, domAnimation } from 'motion/react';
import * as m from 'motion/react-m';
import { Card, CardContent } from '@/components/ui/card';
import { ManageCookiesButton } from '@/components/privacy/manage-cookies-button';
import {
    BROWSER_STORAGE_ITEMS,
    FIRST_PARTY_COOKIES,
    OPTIONAL_TECHNOLOGIES,
    SERVER_SIDE_ANALYTICS_TECHNOLOGIES,
    SERVER_SIDE_MARKETING_TECHNOLOGIES,
    getConsentCategory,
} from '@/lib/consent-inventory';

type Section = {
    title: string;
    content: ReactNode;
};

const essentialCategory = getConsentCategory('essential');
const analyticsCategory = getConsentCategory('analytics');
const marketingCategory = getConsentCategory('marketing');
const effectiveDate = '2 December 2026';

const sections: Section[] = [
    {
        title: '1. Storage categories we use',
        content: (
            <div className="space-y-3 text-muted-foreground">
                <p>{essentialCategory?.description ?? "Essential storage keeps Halal Ticketin' working across visits."}</p>
                <p>{analyticsCategory?.description ?? 'Analytics storage only runs after you opt in.'}</p>
                <p>{marketingCategory?.description ?? 'Marketing storage only runs after you opt in.'}</p>
            </div>
        )
    },
    {
        title: '2. Our first-party cookie',
        content: (
            <ul className="space-y-4">
                {FIRST_PARTY_COOKIES.map((cookie) => (
                    <li key={cookie.name} className="rounded-lg border p-4">
                        <p className="font-medium">{cookie.name}</p>
                        <p className="text-sm text-muted-foreground">{cookie.purpose}</p>
                        <p className="text-xs text-muted-foreground mt-1">Retention: {cookie.retention}</p>
                    </li>
                ))}
                {FIRST_PARTY_COOKIES.length === 0 && (
                    <li className="text-sm text-muted-foreground">We do not set any first-party cookies.</li>
                )}
            </ul>
        )
    },
    {
        title: '3. Browser storage beyond cookies',
        content: (
            <ul className="space-y-4">
                {BROWSER_STORAGE_ITEMS.map((item) => (
                    <li key={`${item.storage}:${item.key}`} className="rounded-lg border p-4">
                        <p className="font-medium">
                            {item.key}
                        </p>
                        <p className="text-sm text-muted-foreground">{item.purpose}</p>
                        <p className="text-xs text-muted-foreground mt-1">{item.retention}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                            {item.categoryId === 'optional' ? 'Analytics or marketing storage' : getConsentCategory(item.categoryId)?.label} · {item.storage}
                        </p>
                    </li>
                ))}
            </ul>
        )
    },
    {
        title: '4. Optional analytics and marketing technology',
        content: (
            <ul className="space-y-4">
                {OPTIONAL_TECHNOLOGIES.map((tech) => (
                    <li key={tech.name} className="rounded-lg border p-4">
                        <p className="font-medium">{tech.name}</p>
                        <p className="text-sm text-muted-foreground">{tech.purpose}</p>
                        <p className="text-xs text-muted-foreground mt-1">
                            Provider: {tech.provider} &middot; Host: {tech.host}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                            Cookies placed: {tech.cookies.join(', ')} &middot; {tech.runsWhen}
                        </p>
                        <p className="text-xs text-muted-foreground mt-1">
                            Category: {getConsentCategory(tech.categoryId)?.label ?? tech.categoryId}
                        </p>
                    </li>
                ))}
                {OPTIONAL_TECHNOLOGIES.length === 0 && (
                    <li className="text-sm text-muted-foreground">
                        We are not loading any optional analytics or marketing scripts right now.
                    </li>
                )}
            </ul>
        )
    },
    {
        title: '5. Purchase reporting from our servers',
        content: (
            <div className="space-y-4">
                <p className="text-muted-foreground">
                    When you allow the relevant optional category, Halal Ticketin may report a completed purchase
                    directly to an organiser&apos;s configured provider. We check that your consent still applies before sending.
                </p>
                <ul className="space-y-4">
                    {[...SERVER_SIDE_ANALYTICS_TECHNOLOGIES, ...SERVER_SIDE_MARKETING_TECHNOLOGIES].map((tech) => (
                        <li key={tech.name} className="rounded-lg border p-4">
                            <p className="font-medium">{tech.name}</p>
                            <p className="text-sm text-muted-foreground">{tech.purpose}</p>
                            <p className="text-xs text-muted-foreground mt-1">
                                Provider: {tech.provider} &middot; Endpoint: {tech.endpoint}
                            </p>
                            <p className="text-xs text-muted-foreground mt-1">Data shared: {tech.dataShared}</p>
                            <p className="text-xs text-muted-foreground mt-1">{tech.runsWhen}</p>
                        </li>
                    ))}
                </ul>
            </div>
        )
    },
    {
        title: '6. Your choices',
        content: (
            <div className="space-y-3 text-muted-foreground">
                <p>
                    You can change analytics and marketing storage at any time using “Manage cookies” in the site
                    footer or at the bottom of the embedded checkout.
                </p>
                <p>
                    Choose “Reject optional” to stop both categories, or switch either category off separately.
                    Booking still works. Your choice stops new tracking and purchase reports still waiting to be sent once
                    we receive it. Clearing site data in your browser resets saved choices and can also sign you out.
                </p>
                <ManageCookiesButton className="underline underline-offset-2" />
            </div>
        )
    },
    {
        title: '7. Legal basis',
        content: (
            <div className="space-y-3 text-muted-foreground">
                <p>
                    For EEA users, optional cookies and similar technologies are managed under the ePrivacy rules and
                    GDPR consent standards. Essential storage is always on because it is necessary to provide requested
                    services and secure key account flows.
                </p>
                <p>
                    If you are in regions such as California where ad-related identifiers can be treated as
                    data-sharing for advertising, you can keep optional marketing storage disabled at any time through
                    our cookie controls. Analytics storage is separately controlled and can also stay disabled.
                </p>
            </div>
        )
    },
    {
        title: '8. Updates & contact',
        content: (
            <div className="space-y-3 text-muted-foreground">
                <p>We update this policy whenever our storage inventory changes and will note the new effective date.</p>
                <p>
                    Questions? Email us at info@halalticketin.com or{' '}
                    <Link href="/contact" className="text-primary underline">
                        contact support
                    </Link>
                    .
                </p>
            </div>
        )
    }
];

export default function CookiePolicyPage() {
    return (
        <LazyMotion features={domAnimation} strict>
            <CookiePolicyContent />
        </LazyMotion>
    );
}

function CookiePolicyContent() {
    return (
        <div className="min-h-screen bg-muted/30">
            <div className="border-b bg-background">
                <div className="container py-10 text-center">
                    <m.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
                        <p className="text-sm uppercase tracking-wide text-muted-foreground">Halal Ticketin’</p>
                        <h1 className="font-display text-4xl font-bold mt-3">Cookie Policy</h1>
                        <p className="mt-3 text-muted-foreground">Effective Date: {effectiveDate}</p>
                        <p className="mt-2 text-sm text-muted-foreground">
                            Need more details?{' '}
                            <Link href="/contact" className="text-primary underline">
                                Contact us
                            </Link>
                            .
                        </p>
                    </m.div>
                </div>
            </div>

            <div className="container py-10">
                <div className="mx-auto max-w-3xl space-y-6">
                    {sections.map((section, index) => (
                        <m.div
                            key={section.title}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: index * 0.05, duration: 0.4 }}
                        >
                            <Card className="border-border/50">
                                <CardContent className="p-6 space-y-4">
                                    <h2 className="text-xl font-semibold">{section.title}</h2>
                                    <div>{section.content}</div>
                                </CardContent>
                            </Card>
                        </m.div>
                    ))}
                </div>
            </div>
        </div>
    );
}
