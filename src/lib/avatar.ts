const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
export const AVATAR_ACCEPT = ALLOWED_AVATAR_MIME_TYPES.join(',');

export function getAvatarError(file: File): string | null {
    if (!ALLOWED_AVATAR_MIME_TYPES.includes(file.type)) {
        return 'Please upload a JPG, PNG, GIF, or WebP image';
    }
    if (file.size > 5 * 1024 * 1024) {
        return 'Image must be 5MB or less';
    }
    return null;
}
