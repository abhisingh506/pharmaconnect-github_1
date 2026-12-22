import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

export type PriceBasis = 'special' | 'item_discount' | 'party_discount' | 'standard';

export interface CatalogDistributor {
  distributorId: string; chatId: string; name: string; city?: string; items: number; inStock: number;
  updatedAt?: string; partyDiscountPct: number; specialPrices: number;
}
export interface CatalogItem {
  itemCode: string; name: string; pack?: string; company?: string; salt?: string; mrp?: number; ptr?: number;
  yourRate?: number; priceBasis: PriceBasis; discountPct?: number; stock?: number; schemeText?: string; buyQty?: number; freeQty?: number;
  lastQty?: number; lastOrderedAt?: string; barcode?: string;
}
export interface CatalogPage { distributorId: string; chatId: string; items: CatalogItem[]; total: number; page: number; pageSize: number; }

export interface CartItem {
  id: string; name: string; pack?: string; itemCode?: string; source: string; written?: string; status: 'ok' | 'check' | 'out';
  qty: number; unit?: string; ptr?: number; stock?: number; lineTotal: number; free: number; schemeText?: string;
  substitute?: MatchOption; alternatives?: MatchOption[];
  /** The list had no quantity: qty is only a placeholder until the chemist enters one. */
  qtyMissing?: boolean;
}
export interface MatchOption { itemCode: string; name: string; pack?: string; stock?: number; ptr?: number; mrp?: number; salt?: string; source: string; }
export interface Cart {
  chatId: string; distributorId: string; distributorName: string; deliverySlot?: string; notes?: string; items: CartItem[];
  subtotal: number; gst: number; total: number; flags: number; canCheckout: boolean; hasCatalog: boolean; credit?: CreditStatus;
}
export interface CreditStatus { outstanding: number; overdue: number; creditLimit?: number; creditDays: number; autoAccept: boolean; autoAcceptUpTo?: number; }
export interface OrderRules { autoAccept: boolean; maxOrderValue?: number | null; requireInStock: boolean; skipIfOverdue: boolean; respectCreditLimit: boolean; }

export interface CartAddResult { cart: Cart; added: number; merged: number; unreadable: string[]; transcript?: string; }
export interface CatalogOffer {
  distributorId: string; chatId: string; distributorName: string; itemCode: string; name: string; pack?: string; ptr?: number; mrp?: number;
  stock?: number; schemeText?: string; buyQty?: number; freeQty?: number; effectivePtr?: number; best: boolean; yourRate?: number; priceBasis?: PriceBasis;
}
export interface CatalogProduct { key: string; name: string; pack?: string; company?: string; salt?: string; mrp?: number; offers: CatalogOffer[]; }
export interface CatalogSearch { query: string; products: CatalogProduct[]; distributorsSearched: number; }

export interface PricingRetailer {
  retailerId: string; name: string; city?: string; chatId?: string; discountPct: number; note?: string; specialItems: number; updatedAt?: string;
}
export interface PricingItem {
  itemCode: string; name: string; pack?: string; company?: string; mrp?: number; ptr?: number; stock?: number;
  specialRate?: number; itemDiscountPct?: number; validTo?: string; source?: 'manual' | 'marg'; yourRate?: number; basis: PriceBasis;
}
export interface PricingPage { items: PricingItem[]; total: number; page: number; pageSize: number; partyDiscountPct: number; }

@Injectable({ providedIn: 'root' })
export class CatalogApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1`;

  // ----- retailer catalog -----
  distributors(businessId: string) {
    return firstValueFrom(this.http.get<CatalogDistributor[]>(`${this.base}/catalog/distributors`, { params: { businessId } }));
  }
  items(businessId: string, distributorId: string, opts: { q?: string; inStock?: boolean; schemes?: boolean; ordered?: boolean; special?: boolean; page?: number }) {
    const params: Record<string, string> = { businessId, distributorId, page: String(opts.page ?? 1) };
    if (opts.q) params['q'] = opts.q;
    if (opts.inStock) params['inStock'] = 'true';
    if (opts.schemes) params['schemes'] = 'true';
    if (opts.ordered) params['ordered'] = 'true';
    if (opts.special) params['special'] = 'true';
    return firstValueFrom(this.http.get<CatalogPage>(`${this.base}/catalog/items`, { params }));
  }

  /** Same medicine across all my distributors, cheapest effective rate marked Best. */
  search(businessId: string, q: string) {
    return firstValueFrom(this.http.get<CatalogSearch>(`${this.base}/catalog/search`, { params: { businessId, q } }));
  }

  // ----- reading an order (voice transcript, typed list or a recorded voice note) into the cart -----
  readIntoCart(chatId: string, body: { text?: string; mediaPath?: string }) {
    return firstValueFrom(this.http.post<CartAddResult>(`${this.base}/carts/${chatId}/read`, { chatId, ...body }));
  }
  uploadVoice(chatId: string, blob: Blob, fileName: string) {
    const f = new FormData();
    f.append('file', blob, fileName);
    return firstValueFrom(this.http.post<{ mediaPath: string }>(`${this.base}/chats/${chatId}/media`, f));
  }

  // ----- cart (one per distributor chat) -----
  cart(chatId: string) { return firstValueFrom(this.http.get<Cart>(`${this.base}/carts/${chatId}`)); }
  addToCart(chatId: string, itemCode: string, qty: number) {
    return firstValueFrom(this.http.post<Cart>(`${this.base}/carts/${chatId}/items`, { itemCode, qty, source: 'search' }));
  }
  setQty(chatId: string, itemId: string, qty: number) {
    return firstValueFrom(this.http.patch<Cart>(`${this.base}/carts/${chatId}/items/${itemId}`, { qty }));
  }
  /** Settle a line the reader wasn't sure about: pick one of the suggestions, take the substitute, or keep it as it is. */
  fixLine(chatId: string, itemId: string, body: { chooseItemCode?: string; chooseSource?: string; useSubstitute?: boolean; confirm?: boolean }) {
    return firstValueFrom(this.http.patch<Cart>(`${this.base}/carts/${chatId}/items/${itemId}`, body));
  }
  removeFromCart(chatId: string, itemId: string) { return firstValueFrom(this.http.delete<Cart>(`${this.base}/carts/${chatId}/items/${itemId}`)); }
  updateCart(chatId: string, body: { deliverySlot?: string; notes?: string }) { return firstValueFrom(this.http.put<Cart>(`${this.base}/carts/${chatId}`, body)); }
  repeatLast(chatId: string) { return firstValueFrom(this.http.post<Cart>(`${this.base}/carts/${chatId}/repeat-last`, {})); }
  reorderSuggested(chatId: string) { return firstValueFrom(this.http.post<Cart>(`${this.base}/carts/${chatId}/reorder-suggested`, {})); }

  // ----- distributor: zero-touch order rules -----
  orderRules(businessId: string) { return firstValueFrom(this.http.get<OrderRules>(`${this.base}/docs/order-rules`, { params: { businessId } })); }
  saveOrderRules(businessId: string, r: OrderRules) { return firstValueFrom(this.http.put<OrderRules>(`${this.base}/docs/order-rules`, { businessId, ...r })); }

  checkout(chatId: string) { return firstValueFrom(this.http.post<{ id: string; number: string }>(`${this.base}/carts/${chatId}/checkout`, {})); }

  // ----- distributor: retailer-wise prices -----
  pricingRetailers(businessId: string) {
    return firstValueFrom(this.http.get<PricingRetailer[]>(`${this.base}/pricing/retailers`, { params: { businessId } }));
  }
  setPartyDiscount(businessId: string, retailerId: string, discountPct: number, note?: string) {
    return firstValueFrom(this.http.put(`${this.base}/pricing/retailers/${retailerId}`, { discountPct, note }, { params: { businessId } }));
  }
  pricingItems(businessId: string, retailerId: string, opts: { q?: string; special?: boolean; page?: number }) {
    const params: Record<string, string> = { businessId, retailerId, page: String(opts.page ?? 1) };
    if (opts.q) params['q'] = opts.q;
    if (opts.special) params['special'] = 'true';
    return firstValueFrom(this.http.get<PricingPage>(`${this.base}/pricing/items`, { params }));
  }
  setItemPrice(businessId: string, body: { retailerId: string; itemCode: string; rate?: number | null; discountPct?: number | null; validTo?: string | null }) {
    return firstValueFrom(this.http.put<PricingItem | null>(`${this.base}/pricing/items`, body, { params: { businessId } }));
  }
  clearItemPrice(businessId: string, retailerId: string, itemCode: string) {
    return firstValueFrom(this.http.delete(`${this.base}/pricing/items`, { params: { businessId, retailerId, itemCode } }));
  }
}

const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function money(n: number | null | undefined): string { return n == null ? '–' : inr2.format(n); }

export function basisLabel(basis: PriceBasis, discount?: number): string | null {
  switch (basis) {
    case 'special': return 'Special rate';
    case 'item_discount': return `${discount}% off`;
    case 'party_discount': return `${discount}% off`;
    default: return null;
  }
}

/** Stock shown to chemists: the number when it is known, with a plain-word level. */
export function stockLevel(stock: number | null | undefined): { tone: 'ok' | 'low' | 'out' | 'unknown'; text: string } {
  if (stock == null) return { tone: 'unknown', text: 'Ask for stock' };
  if (stock <= 0) return { tone: 'out', text: 'Out of stock' };
  if (stock <= 10) return { tone: 'low', text: `Only ${stock} left` };
  return { tone: 'ok', text: `${stock} in stock` };
}
