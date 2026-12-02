import api, { ApiError } from '@/lib/api';
import { readCheckoutProof } from '@/lib/checkout-proof';
import {
    isPurchaseConsentToken,
    PURCHASE_CONSENT_CATEGORIES,
    type ConsentPreferences,
    type PurchaseConsentCategory,
} from '@/lib/consent';

const ENDPOINT = '/api/v1/consent/purchase-withdrawals';
const TOKEN_QUEUE_PREFIX = 'ht_purchase_withdrawal:';
const ORDER_QUEUE_PREFIX = 'ht_purchase_order_withdrawal:';
const pendingTokens = new Set<string>();
const pendingOrders = new Map<string, OrderWithdrawal>();
const withdrawnOrderCategories = new Map<string, PurchaseConsentCategory[]>();

interface OrderConsentProof {
    orderId: string;
    proof: string;
    onWithdraw?: (categories: PurchaseConsentCategory[]) => void;
}

interface OrderWithdrawal extends Pick<OrderConsentProof, 'orderId' | 'proof'> {
    categories: PurchaseConsentCategory[];
}

let currentOrder: OrderConsentProof | undefined;
let activeFlush: Promise<void> | undefined;

export function registerPurchaseConsentProof(order: OrderConsentProof) {
    currentOrder = order;
    return () => {
        if (currentOrder === order) currentOrder = undefined;
    };
}

export function hasWithdrawnPurchaseConsent(orderId: string, category: PurchaseConsentCategory) {
    return withdrawnOrderCategories.get(orderId)?.includes(category) === true;
}

export function queuePurchaseConsentWithdrawal(
    previous: ConsentPreferences | null,
    next: ConsentPreferences,
    includeCurrentOrder = false,
) {
    const categories = PURCHASE_CONSENT_CATEGORIES.filter(category => !next[category]);
    for (const category of categories) {
        const token = previous?.[`${category}ConsentToken`];
        if (!token) continue;
        pendingTokens.add(token);
        try { window.localStorage.setItem(`${TOKEN_QUEUE_PREFIX}${token}`, '1'); } catch { /* Retry in memory. */ }
    }

    if (includeCurrentOrder && currentOrder && categories.length) {
        const { orderId, proof, onWithdraw } = currentOrder;
        const order: OrderWithdrawal = {
            orderId,
            proof,
            categories: [...new Set([...(withdrawnOrderCategories.get(orderId) ?? []), ...categories])],
        };
        withdrawnOrderCategories.set(order.orderId, order.categories);
        onWithdraw?.(order.categories);
        pendingOrders.set(order.orderId, order);
        try {
            // Checkout already keeps the proof in this tab. The queue only stores the categories.
            window.sessionStorage.setItem(`${ORDER_QUEUE_PREFIX}${order.orderId}`, JSON.stringify(order.categories));
        } catch { /* Retry in memory. */ }
    }
    void flushPurchaseConsentWithdrawals();
}

export function flushPurchaseConsentWithdrawals(): Promise<void> {
    if (activeFlush) return activeFlush;

    try {
        for (const key of Object.keys(window.localStorage)) {
            if (!key.startsWith(TOKEN_QUEUE_PREFIX)) continue;
            const token = key.slice(TOKEN_QUEUE_PREFIX.length);
            if (isPurchaseConsentToken(token)) pendingTokens.add(token);
        }
    } catch { /* The in-memory queue is still available. */ }
    try {
        for (const key of Object.keys(window.sessionStorage)) {
            if (!key.startsWith(ORDER_QUEUE_PREFIX)) continue;
            const orderId = key.slice(ORDER_QUEUE_PREFIX.length);
            if (pendingOrders.has(orderId)) continue;
            const checkoutProof = readCheckoutProof(orderId);
            const proof = checkoutProof.accessToken ?? checkoutProof.sessionId;
            const saved = JSON.parse(window.sessionStorage.getItem(key) ?? 'null');
            const categories = PURCHASE_CONSENT_CATEGORIES.filter(category => Array.isArray(saved) && saved.includes(category));
            if (proof && categories.length) {
                pendingOrders.set(orderId, { orderId, proof, categories });
                withdrawnOrderCategories.set(orderId, categories);
            } else window.sessionStorage.removeItem(key);
        }
    } catch { /* The in-memory queue is still available. */ }
    if (!pendingTokens.size && !pendingOrders.size) return Promise.resolve();

    activeFlush = (async () => {
        while (pendingTokens.size || pendingOrders.size) {
            const tokens = [...pendingTokens].slice(0, 10);
            const order = pendingOrders.values().next().value as OrderWithdrawal | undefined;
            // Submit separately so an expired checkout proof cannot block grant withdrawal.
            const [tokenResult, orderResult] = await Promise.allSettled([
                tokens.length && api.post(ENDPOINT, { tokens }, { anonymous: true, keepalive: true }),
                order && api.post(ENDPOINT, { order }, { anonymous: true, keepalive: true }),
            ]);
            if (tokenResult.status === 'fulfilled') {
                for (const token of tokens) {
                    pendingTokens.delete(token);
                    try { window.localStorage.removeItem(`${TOKEN_QUEUE_PREFIX}${token}`); } catch { /* Already revoked. */ }
                }
            }
            const invalidOrder = orderResult.status === 'rejected' && orderResult.reason instanceof ApiError &&
                [400, 401, 403, 404, 410].includes(orderResult.reason.status);
            if (order && (orderResult.status === 'fulfilled' || invalidOrder) && pendingOrders.get(order.orderId) === order) {
                pendingOrders.delete(order.orderId);
                try { window.sessionStorage.removeItem(`${ORDER_QUEUE_PREFIX}${order.orderId}`); } catch { /* No retry needed. */ }
            }
            if (tokenResult.status === 'rejected' || (orderResult.status === 'rejected' && !invalidOrder)) return;
        }
    })().finally(() => { activeFlush = undefined; });

    return activeFlush;
}
