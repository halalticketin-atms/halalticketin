'use client';

import { useEffect, useRef, useState } from 'react';
import { readBrowserConsentPreferences } from '@/lib/consent';
import { readCampaignAttribution, type CampaignAttribution, type CampaignPermissions } from '@/lib/utm-tracking';

const EMPTY_CAMPAIGN: CampaignAttribution = { utm: {}, clicks: {} };
const HOST_CAMPAIGN_WAIT_MS = 350;

const getEmbedHostOrigin = () => {
    try {
        const origin = new URL(document.referrer).origin;
        return origin === 'null' ? null : origin;
    } catch {
        return null;
    }
};

export const useCampaignAttribution = (
    organizerId: string | null,
    pageKey: string | null,
    embed: boolean,
    permissions: CampaignPermissions,
) => {
    const requestId = useRef(0);
    const permissionKey = JSON.stringify(permissions);
    const visit = `${organizerId}:${pageKey}:${permissionKey}`;
    const [saved, setSaved] = useState<{ visit: string; campaign?: CampaignAttribution }>({ visit });
    if (saved.visit !== visit) setSaved({ visit });

    useEffect(() => {
        if (!organizerId || !Object.values(permissions).some(Boolean)) return;

        const finish = (parentCampaign?: unknown) => {
            const latestConsent = readBrowserConsentPreferences();
            const confirmedPermissions = {
                analytics: permissions.analytics && latestConsent?.analytics !== false,
                meta: permissions.meta && latestConsent?.marketing !== false,
                tiktok: permissions.tiktok && latestConsent?.marketing !== false,
                googleAds: permissions.googleAds && latestConsent?.marketing !== false,
            };
            setSaved({ visit, campaign: readCampaignAttribution(organizerId, confirmedPermissions, parentCampaign) });
        };
        const hostOrigin = embed && window.parent !== window ? getEmbedHostOrigin() : null;
        if (!hostOrigin) {
            finish();
            return;
        }

        const id = ++requestId.current;
        const cleanUp = () => {
            window.removeEventListener('message', onMessage);
            window.clearTimeout(timeout);
        };
        const onMessage = (event: MessageEvent) => {
            if (event.source !== window.parent || event.origin !== hostOrigin ||
                event.data?.source !== 'ht-embed-host' || event.data.type !== 'campaign' || event.data.id !== id) return;
            cleanUp();
            finish(event.data.params);
        };
        const timeout = window.setTimeout(() => {
            cleanUp();
            finish();
        }, HOST_CAMPAIGN_WAIT_MS);
        window.addEventListener('message', onMessage);
        window.parent.postMessage({ source: 'ht-embed', type: 'campaign-request', id, ...permissions }, hostOrigin);
        return cleanUp;
    }, [embed, organizerId, permissions, visit]);

    return {
        ready: !Object.values(permissions).some(Boolean) || (saved.visit === visit && saved.campaign !== undefined),
        campaign: (saved.visit === visit ? saved.campaign : undefined) ?? EMPTY_CAMPAIGN,
    };
};
