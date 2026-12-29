'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { getAvatarError } from '@/lib/avatar';
import type { AuthUiError } from '@/lib/auth-error-messages';

export function useOrganizerAvatar(setError: (error: AuthUiError | null) => void) {
    const [avatarFile, setAvatarFile] = useState<File | null>(null);
    const [avatarPreview, setAvatarPreview] = useState('');
    const avatarInputRef = useRef<HTMLInputElement>(null);
    const reader = useRef<FileReader | null>(null);

    const selectAvatar = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        const message = getAvatarError(file);
        if (message) {
            setError({ message, showSupportLink: false });
            return;
        }

        reader.current?.abort();
        setAvatarFile(file);
        setAvatarPreview('');
        setError(null);
        const next = new FileReader();
        reader.current = next;
        next.onload = () => {
            if (typeof next.result === 'string') setAvatarPreview(next.result);
        };
        next.readAsDataURL(file);
    };

    const removeAvatar = () => {
        reader.current?.abort();
        setAvatarFile(null);
        setAvatarPreview('');
        if (avatarInputRef.current) avatarInputRef.current.value = '';
    };

    return { avatarFile, avatarPreview, avatarInputRef, selectAvatar, removeAvatar };
}
