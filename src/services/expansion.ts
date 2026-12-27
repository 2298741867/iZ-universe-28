import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, handleFirestoreError, OperationType, requireFirestore } from './firebase';
import {
  CAMPAIGN_SECTORS,
  ExtraSectorDefinition,
  getSectorDefinition,
} from '../data/sectors';

export { CAMPAIGN_SECTORS, getSectorDefinition };
export type { ExtraSectorDefinition };

export const EXPANSION_PACK_ID = 'vanguard_expansion_v1';
export const EXPANSION_PRICE_CENTS = 199;
export const EXPANSION_PRICE_DISPLAY = '$1.99';
const LOCAL_STORAGE_KEY = 'ag_vanguard_expansion_v1';

export interface ExpansionEntitlement {
  unlocked: boolean;
  packId: string;
  priceCents: number;
  billingMode: 'stripe' | 'sandbox_preview';
  receiptId: string;
  unlockedAt: string;
  signature?: string;
}

export interface ExpansionServerConfig {
  packId: string;
  name: string;
  priceCents: number;
  priceDisplay: string;
  currency: string;
  stripeConfigured: boolean;
  billingMode: 'stripe' | 'sandbox_preview';
}

export function loadLocalExpansionEntitlement(): ExpansionEntitlement | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ExpansionEntitlement>;
    if (!parsed || parsed.unlocked !== true || typeof parsed.receiptId !== 'string') return null;
    return {
      unlocked: true,
      packId: typeof parsed.packId === 'string' ? parsed.packId : EXPANSION_PACK_ID,
      priceCents: Number(parsed.priceCents) || EXPANSION_PRICE_CENTS,
      billingMode: parsed.billingMode === 'stripe' ? 'stripe' : 'sandbox_preview',
      receiptId: parsed.receiptId.slice(0, 128),
      unlockedAt: typeof parsed.unlockedAt === 'string' ? parsed.unlockedAt : new Date().toISOString(),
      signature: typeof parsed.signature === 'string' ? parsed.signature : undefined,
    };
  } catch {
    return null;
  }
}

export function saveLocalExpansionEntitlement(entitlement: ExpansionEntitlement | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!entitlement) {
      window.localStorage.removeItem(LOCAL_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(entitlement));
  } catch {
    // Ignore storage restriction errors
  }
}

export async function fetchExpansionServerConfig(): Promise<ExpansionServerConfig> {
  const res = await fetch('/api/expansion/config');
  if (!res.ok) {
    throw new Error(`Unable to load expansion billing configuration (HTTP ${res.status}).`);
  }
  return (await res.json()) as ExpansionServerConfig;
}

export async function startExpansionCheckout(
  uid?: string
): Promise<
  | { mode: 'stripe'; checkoutUrl: string; sessionId: string }
  | { mode: 'sandbox_preview'; entitlement: ExpansionEntitlement }
> {
  const res = await fetch('/api/expansion/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid: uid || 'guest' }),
  });

  const payload = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    throw new Error(
      typeof payload.error === 'string' ? payload.error : 'Unable to start checkout session.'
    );
  }

  if (payload.mode === 'stripe' && typeof payload.checkoutUrl === 'string') {
    return {
      mode: 'stripe',
      checkoutUrl: payload.checkoutUrl,
      sessionId: String(payload.sessionId || ''),
    };
  }

  const activateRes = await fetch('/api/expansion/activate-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ uid: uid || 'guest' }),
  });
  const actPayload = (await activateRes.json()) as Partial<ExpansionEntitlement> & { error?: string };
  if (!activateRes.ok || !actPayload.unlocked || !actPayload.receiptId) {
    throw new Error(actPayload.error || 'Failed to activate $1.99 expansion pass.');
  }

  const entitlement: ExpansionEntitlement = {
    unlocked: true,
    packId: EXPANSION_PACK_ID,
    priceCents: EXPANSION_PRICE_CENTS,
    billingMode: 'sandbox_preview',
    receiptId: actPayload.receiptId,
    unlockedAt: actPayload.unlockedAt || new Date().toISOString(),
    signature: actPayload.signature,
  };
  saveLocalExpansionEntitlement(entitlement);
  return { mode: 'sandbox_preview', entitlement };
}

export async function verifyStripeExpansionSession(
  sessionId: string,
  uid?: string
): Promise<ExpansionEntitlement> {
  const res = await fetch('/api/expansion/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, uid: uid || 'guest' }),
  });
  const payload = (await res.json()) as Partial<ExpansionEntitlement> & { error?: string };
  if (!res.ok || !payload.unlocked || !payload.receiptId) {
    throw new Error(payload.error || 'Unable to verify Stripe payment.');
  }
  const entitlement: ExpansionEntitlement = {
    unlocked: true,
    packId: EXPANSION_PACK_ID,
    priceCents: EXPANSION_PRICE_CENTS,
    billingMode: 'stripe',
    receiptId: payload.receiptId,
    unlockedAt: payload.unlockedAt || new Date().toISOString(),
    signature: payload.signature,
  };
  saveLocalExpansionEntitlement(entitlement);
  return entitlement;
}

export async function fetchCloudExpansionEntitlement(
  uid: string
): Promise<ExpansionEntitlement | null> {
  const docPath = `pilot_entitlements/${uid}`;
  try {
    const snap = await getDoc(doc(requireFirestore(), 'pilot_entitlements', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!data || !data.extraLevelsUnlocked || !data.heatSeekingMissilesUnlocked) return null;
    return {
      unlocked: true,
      packId: String(data.packId || EXPANSION_PACK_ID),
      priceCents: Number(data.priceCents || EXPANSION_PRICE_CENTS),
      billingMode: data.billingMode === 'stripe' ? 'stripe' : 'sandbox_preview',
      receiptId: String(data.receiptId || 'cloud_restored'),
      unlockedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function syncExpansionEntitlementToCloud(
  entitlement: ExpansionEntitlement
): Promise<void> {
  const user = auth?.currentUser;
  if (!user || !user.emailVerified) return;

  const firestore = requireFirestore();
  const uid = user.uid;
  const docPath = `pilot_entitlements/${uid}`;
  const safeReceipt = (entitlement.receiptId || 'sandbox_199').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);

  try {
    const ref = doc(firestore, 'pilot_entitlements', uid);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      return;
    }
    await setDoc(ref, {
      userId: uid,
      packId: EXPANSION_PACK_ID,
      priceCents: EXPANSION_PRICE_CENTS,
      billingMode: entitlement.billingMode,
      receiptId: safeReceipt,
      extraLevelsUnlocked: true,
      heatSeekingMissilesUnlocked: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}
