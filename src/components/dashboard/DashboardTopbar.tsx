'use client';

import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Menu } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/context/auth-context';
import { useOrganizers } from '@/context/organizer-context';
import { buildDashboardPath } from '@/lib/organizer-path';

interface DashboardTopbarProps {
    organizerId?: string;
    mobileMenuOpen?: boolean;
    onMobileMenuToggle?: () => void;
}

export function DashboardTopbar({
    organizerId,
    mobileMenuOpen = false,
    onMobileMenuToggle,
}: DashboardTopbarProps) {
    const router = useRouter();
    const { user, signOut } = useAuth();
    const { organizers, activeOrganizerId } = useOrganizers();

    const activeOrganizer = organizers.find((org) => org.id === (organizerId || activeOrganizerId));
    const isCheckInOnly = activeOrganizer?.role === 'check_in';
    const logoHref = organizerId
        ? buildDashboardPath(organizerId, isCheckInOnly ? '/check-in' : '')
        : '/dashboard';

    const displayName = user?.name || user?.email || 'User';
    const displayEmail = user?.email || '';
    const avatarInitial = displayName.charAt(0).toUpperCase();

    const handleSignOut = () => {
        signOut();
        router.push('/login');
    };

    return (
        <header className="sticky top-0 z-30 border-b border-border/50 bg-card/95 pt-[env(safe-area-inset-top)] lg:bg-card/80 lg:backdrop-blur-md lg:supports-[backdrop-filter]:bg-card/70">
            <div className="flex h-16 items-center gap-3 px-4 lg:px-6">
                <div className="flex w-full items-center justify-between lg:hidden">
                    <Link
                        href="/"
                        aria-label="Back to site"
                        className="inline-flex size-11 items-center justify-center rounded-xl transition-colors hover:bg-muted active:bg-muted/80"
                    >
                        <ArrowLeft className="size-5" aria-hidden="true" />
                    </Link>
                    <Link href={logoHref} className="flex h-11 items-center" aria-label="Organiser dashboard">
                        <Image
                            src="/logos/HTlogocr.png"
                            alt="HalalTicketin' Logo"
                            width={120}
                            height={45}
                            className="h-7 w-auto"
                            priority
                        />
                    </Link>
                    <button
                        type="button"
                        onClick={onMobileMenuToggle}
                        aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                        aria-expanded={mobileMenuOpen}
                        aria-controls="mobile-dashboard-drawer"
                        className="inline-flex size-11 items-center justify-center rounded-xl transition-colors hover:bg-muted active:bg-muted/80"
                    >
                        <Menu className="size-5" aria-hidden="true" />
                    </button>
                </div>

                {/* Desktop left action: Back to site */}
                <Link
                    href="/"
                    className="hidden items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground lg:flex"
                >
                    <ArrowLeft className="h-4 w-4" />
                    Back to site
                </Link>

                {/* Desktop right actions: Create Event + Account menu */}
                <div className="ml-auto hidden items-center gap-3 lg:flex">
                    <Button
                        className="rounded-full bg-gradient-to-r from-[var(--brand-cyan)] to-[var(--brand-teal)] px-6 font-semibold text-white shadow-md hover:opacity-90"
                        asChild
                    >
                        <Link href="/events/new">Create Event</Link>
                    </Button>

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                className="relative h-9 w-9 rounded-full p-0 ring-2 ring-white transition-shadow hover:ring-[var(--brand-cyan)]"
                                aria-label="Account menu"
                            >
                                <Avatar className="h-9 w-9">
                                    <AvatarImage src={user?.avatarUrl ?? undefined} alt={displayName} className="object-cover" />
                                    <AvatarFallback className="bg-[var(--brand-mint)] font-bold text-[var(--brand-teal)]">
                                        {avatarInitial}
                                    </AvatarFallback>
                                </Avatar>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="w-56 bg-white shadow-xl" align="end" forceMount>
                            <DropdownMenuLabel className="font-normal">
                                <div className="flex flex-col space-y-1">
                                    <p className="truncate text-sm font-medium">{displayName}</p>
                                    {displayEmail && (
                                        <p className="truncate text-xs text-muted-foreground">{displayEmail}</p>
                                    )}
                                </div>
                            </DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem asChild>
                                <Link href="/profile">Profile</Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild>
                                <Link href="/settings">Settings</Link>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                onClick={(e) => {
                                    e.preventDefault();
                                    handleSignOut();
                                }}
                            >
                                Sign Out
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
        </header>
    );
}
