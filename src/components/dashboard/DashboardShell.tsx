'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { DashboardSidebar } from './DashboardSidebar';
import { DashboardTopbar } from './DashboardTopbar';

interface DashboardShellProps {
    organizerId: string;
    children: React.ReactNode;
}

export function DashboardShell({ organizerId, children }: DashboardShellProps) {
    const pathname = usePathname();
    // Binding the open state to the current pathname closes the drawer automatically
    // on navigation without triggering an extra effect render.
    const [openForPathname, setOpenForPathname] = useState<string | null>(null);
    const mobileMenuOpen = openForPathname === pathname;

    const handleMobileOpenChange = useCallback((open: boolean) => {
        setOpenForPathname(open ? pathname : null);
    }, [pathname]);

    const toggleMobileMenu = useCallback(() => {
        setOpenForPathname((current) => (current === pathname ? null : pathname));
    }, [pathname]);

    // Close the mobile drawer if the viewport widens to desktop.
    useEffect(() => {
        if (!mobileMenuOpen || typeof window === 'undefined') return;
        const media = window.matchMedia('(min-width: 1024px)');
        const handleChange = (event: MediaQueryListEvent) => {
            if (event.matches) setOpenForPathname(null);
        };
        media.addEventListener('change', handleChange);
        return () => media.removeEventListener('change', handleChange);
    }, [mobileMenuOpen]);

    return (
        <div className="min-h-screen -mt-[var(--nav-safe-offset)] max-lg:[&_input]:text-base max-lg:[&_textarea]:text-base max-lg:[&_button]:touch-manipulation">
            <DashboardSidebar
                organizerId={organizerId}
                mobileOpen={mobileMenuOpen}
                onMobileOpenChange={handleMobileOpenChange}
            />
            <div className="pl-0 lg:pl-[280px]">
                <DashboardTopbar
                    organizerId={organizerId}
                    mobileMenuOpen={mobileMenuOpen}
                    onMobileMenuToggle={toggleMobileMenu}
                />
                <div className="pb-[env(safe-area-inset-bottom)]">
                    {children}
                </div>
            </div>
        </div>
    );
}
