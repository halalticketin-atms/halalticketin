import { MemoryStorage } from './test/memory-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
    clearPendingInviteContext,
    getPendingInviteContext,
    resolveContinuationPath,
    savePendingInviteContext,
} from './pending-invite';

describe('pending invite context', () => {
    beforeEach(() => {
        vi.stubGlobal('window', {
            localStorage: new MemoryStorage(),
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('saves and reads pending invite context with normalized email', () => {
        savePendingInviteContext({
            token: 'invite-token-1234567890',
            invitedEmail: ' INVITED@Example.com ',
            nextPath: '/invitations/accept?token=invite-token-1234567890',
        });

        const context = getPendingInviteContext();
        expect(context).not.toBeNull();
        expect(context?.token).toBe('invite-token-1234567890');
        expect(context?.invitedEmail).toBe('invited@example.com');
        expect(context?.nextPath).toBe('/invitations/accept?token=invite-token-1234567890');
    });

    it('invalidates expired pending invite context', () => {
        const nowSpy = vi.spyOn(Date, 'now');
        nowSpy.mockReturnValue(1_000_000);
        savePendingInviteContext({
            token: 'invite-token-1234567890',
            nextPath: '/invitations/accept?token=invite-token-1234567890',
        });

        nowSpy.mockReturnValue(1_000_000 + 8 * 24 * 60 * 60 * 1000);
        const context = getPendingInviteContext();

        expect(context).toBeNull();
    });

    it('resolves continuation path with explicit-next precedence over pending context', () => {
        const pending = {
            token: 'invite-token-1234567890',
            invitedEmail: 'invitee@example.com',
            nextPath: '/invitations/accept?token=invite-token-1234567890',
            createdAt: Date.now(),
        };

        expect(resolveContinuationPath('/dashboard', pending)).toBe('/dashboard');
        expect(resolveContinuationPath(null, pending)).toBe('/invitations/accept?token=invite-token-1234567890');
    });

    it('preserves internal continuation paths with query and hash', () => {
        expect(resolveContinuationPath('/settings?tab=payments&organizerId=org_123')).toBe(
            '/settings?tab=payments&organizerId=org_123',
        );
        expect(resolveContinuationPath('/dashboard#top')).toBe('/dashboard#top');
    });

    it('rejects protocol-relative and slash-backslash explicit continuation paths', () => {
        const pending = {
            token: 'invite-token-1234567890',
            invitedEmail: 'invitee@example.com',
            nextPath: '/invitations/accept?token=invite-token-1234567890',
            createdAt: Date.now(),
        };

        expect(resolveContinuationPath('//evil.example', pending)).toBe(
            '/invitations/accept?token=invite-token-1234567890',
        );
        expect(resolveContinuationPath('/\\evil.example', pending)).toBe(
            '/invitations/accept?token=invite-token-1234567890',
        );
    });

    it('rejects protocol-relative and slash-backslash pending continuation paths', () => {
        expect(resolveContinuationPath(null, {
            token: 'invite-token-1234567890',
            nextPath: '//evil.example',
            createdAt: Date.now(),
        })).toBe('/invitations/accept?token=invite-token-1234567890');

        expect(resolveContinuationPath(null, {
            token: 'invite-token-1234567890',
            nextPath: '/\\evil.example',
            createdAt: Date.now(),
        })).toBe('/invitations/accept?token=invite-token-1234567890');
    });

    it('clears stored context', () => {
        savePendingInviteContext({
            token: 'invite-token-1234567890',
            nextPath: '/invitations/accept?token=invite-token-1234567890',
        });

        clearPendingInviteContext();
        expect(getPendingInviteContext()).toBeNull();
    });
});
