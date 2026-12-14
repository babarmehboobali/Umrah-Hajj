/**
 * v10.1: sells ad removal only (lifetime + monthly/yearly). Legacy v10.0 products still restore as ad-free.
 * v9: real Google Play Billing (Billing Library 8+ via react-native-iap 17 / OpenIAP) and StoreKit 2 on iOS.
 * Replaces the v8 stub that granted any pass without payment.
 * Non-consumables are finished (acknowledged on Android) right after a PURCHASED event, then cached offline.
 * There is no app backend, so there is no server-side receipt check (documented in UPGRADE_NOTES).
 */
import { Platform } from 'react-native';
import {
  endConnection,
  fetchProducts,
  finishTransaction,
  getAvailablePurchases,
  initConnection,
  purchaseErrorListener,
  purchaseUpdatedListener,
  requestPurchase,
  type Product,
  type ProductSubscription,
  type SubscriptionOffer,
  type Purchase,
  type PurchaseError,
} from 'react-native-iap';
import { SELLABLE_INAPP_SKUS, SELLABLE_SUB_SKUS, TIER_BY_SKU, resolveEntitlement, type EntitlementTier } from '@/billing/entitlements';

export { REMOVE_ADS_OFFERS, type ProductOffer } from '@/billing/offers';

type Listener = (e: { tier?: EntitlementTier; error?: string; pending?: boolean }) => void;

class BillingService {
  private connected = false;
  private subs: Array<{ remove: () => void }> = [];
  private listeners = new Set<Listener>();
  private products = new Map<string, Product>();
  private subscriptions = new Map<string, ProductSubscription>();

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  }

  private emit(e: Parameters<Listener>[0]): void {
    this.listeners.forEach((l) => l(e));
  }

  async connect(): Promise<boolean> {
    if (this.connected) return true;
    try {
      this.connected = Boolean(await initConnection());
    } catch {
      this.connected = false;
    }
    if (!this.connected) return false;
    this.subs.push(
      purchaseUpdatedListener((purchase: Purchase) => {
        void this.handlePurchase(purchase);
      }),
      purchaseErrorListener((err: PurchaseError) => {
        const code = String(err?.code ?? '');
        if (code.includes('cancel')) this.emit({ error: 'cancelled' });
        else this.emit({ error: err?.message ?? 'Purchase failed' });
      }),
    );
    return true;
  }

  async disconnect(): Promise<void> {
    this.subs.forEach((s) => s.remove());
    this.subs = [];
    if (this.connected) {
      try {
        await endConnection();
      } catch {
        /* ignore */
      }
    }
    this.connected = false;
  }

  private async handlePurchase(purchase: Purchase): Promise<void> {
    const tier = TIER_BY_SKU[purchase.productId];
    if (!tier) return;
    if (purchase.purchaseState === 'pending') {
      this.emit({ pending: true });
      return;
    }
    if (purchase.purchaseState !== 'purchased') return;
    try {
      // Non-consumables and subscriptions: finishTransaction acknowledges on Play (within 3 days) / finishes on StoreKit.
      await finishTransaction({ purchase, isConsumable: false });
    } catch (err) {
      console.warn('[billing] finishTransaction failed; will retry on next restore', err);
    }
    this.emit({ tier });
  }

  async loadPrices(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    if (!(await this.connect())) return out;
    try {
      const list = (await fetchProducts({ skus: [...SELLABLE_INAPP_SKUS], type: 'in-app' })) as Product[] | null;
      for (const p of list ?? []) {
        this.products.set(p.id, p);
        out[p.id] = p.displayPrice;
      }
    } catch (err) {
      console.warn('[billing] fetchProducts(in-app) failed', err);
    }
    try {
      const subs = (await fetchProducts({ skus: [...SELLABLE_SUB_SKUS], type: 'subs' })) as ProductSubscription[] | null;
      for (const p of subs ?? []) {
        this.subscriptions.set(p.id, p);
        const base = this.baseOffer(p);
        out[p.id] = base?.displayPrice ?? p.displayPrice;
      }
    } catch (err) {
      console.warn('[billing] fetchProducts(subs) failed', err);
    }
    return out;
  }

  /** The plain base plan (no free-trial/intro tags) — the price we show is the price that renews. */
  private baseOffer(p: ProductSubscription): SubscriptionOffer | undefined {
    const offers = (p as { subscriptionOffers?: SubscriptionOffer[] | null }).subscriptionOffers ?? [];
    return offers.find((o) => !o.offerTagsAndroid?.length && o.paymentMode !== 'free-trial') ?? offers[0];
  }

  /** Starts the store purchase sheet. Result arrives via subscribe(). Returns false if the store is unreachable. */
  async buy(sku: string): Promise<boolean> {
    if (!(await this.connect())) return false;
    if (this.products.size === 0 && this.subscriptions.size === 0) await this.loadPrices();
    try {
      if (this.subscriptions.has(sku)) {
        const offer = this.baseOffer(this.subscriptions.get(sku)!);
        const token = offer?.offerTokenAndroid;
        if (Platform.OS === 'android' && !token) return false;
        await requestPurchase({
          type: 'subs',
          request:
            Platform.OS === 'ios'
              ? { apple: { sku } }
              : { google: { skus: [sku], subscriptionOffers: [{ sku, offerToken: token! }] } },
        });
        return true;
      }
      if (!this.products.has(sku)) return false;
      await requestPurchase({
        type: 'in-app',
        request: Platform.OS === 'ios' ? { apple: { sku } } : { google: { skus: [sku] } },
      });
      return true;
    } catch (err) {
      console.warn('[billing] requestPurchase failed', err);
      return false;
    }
  }

  /** Restore purchases / startup sync. Returns null when the store could not be reached (keep the cached tier). */
  async restore(): Promise<EntitlementTier | null> {
    if (!(await this.connect())) return null;
    try {
      const owned = (await getAvailablePurchases()) as Purchase[];
      for (const p of owned) {
        const ack = (p as { isAcknowledgedAndroid?: boolean | null }).isAcknowledgedAndroid;
        if (p.purchaseState === 'purchased' && TIER_BY_SKU[p.productId] && ack === false) {
          try {
            await finishTransaction({ purchase: p, isConsumable: false });
          } catch {
            /* retried next launch */
          }
        }
      }
      return resolveEntitlement(owned);
    } catch (err) {
      console.warn('[billing] getAvailablePurchases failed', err);
      return null;
    }
  }
}

export const billing = new BillingService();
