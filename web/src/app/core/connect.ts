import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

export interface ConnectPreview { distributorId: string; name: string; city?: string; verified: boolean; }
export interface ConnectResult { chatId: string; distributorName: string; alreadyConnected: boolean; billsLinked: boolean; }
export interface PartySuggestion {
  retailerId: string; retailerName: string; city?: string; verified: boolean; partyCode: string; partyName: string; partyCity?: string; scannedAt: string;
}
export interface MyQr { code: string; url: string; name: string; opens: number; joined: number; canLink: boolean; suggestions: PartySuggestion[]; }
export interface ConnectLink { code: string; party?: string; }

/** Must match applicationId in mobile/android/app/build.gradle. */
export const ANDROID_PACKAGE = 'in.pharmaconnect.app';

/** The code travels through the Play Store, so the app knows the distributor the first time it opens. */
export function playStoreUrl(l: ConnectLink): string {
  const referrer = `d=${l.code}${l.party ? `&p=${encodeURIComponent(l.party)}` : ''}`;
  return `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}&referrer=${encodeURIComponent(referrer)}`;
}

const CODE = /^[A-HJ-NP-Z2-9]{8}$/;

/** Reads a scanned bill QR or a typed code. Anything else, such as a UPI QR, gives null. */
export function parseConnect(text: string): ConnectLink | null {
  const t = text.trim();
  const typed = t.replace(/[\s-]/g, '').toUpperCase();
  if (CODE.test(typed)) return { code: typed };
  try {
    const u = new URL(t);
    const code = /^\/d\/([^/]+)\/?$/.exec(u.pathname)?.[1]?.toUpperCase() ?? '';
    return CODE.test(code) ? { code, party: party(u.searchParams.get('p')) } : null;
  } catch { return null; }
}

/** The install referrer from the Play Store: "d=ABCD2345&p=G012". */
export function parseReferrer(referrer: string): ConnectLink | null {
  const q = new URLSearchParams(referrer);
  const code = (q.get('d') ?? '').toUpperCase();
  return CODE.test(code) ? { code, party: party(q.get('p')) } : null;
}
function party(p: string | null): string | undefined { return p?.trim() ? p.trim().slice(0, 40) : undefined; }

// ---- kept while the person signs in and registers the shop ----
const KEY = 'pc.connect';
const KEEP_MS = 7 * 86_400_000;
let memory: string | null = null;

export function rememberConnect(l: ConnectLink): void {
  memory = JSON.stringify({ ...l, at: Date.now() });
  try { localStorage.setItem(KEY, memory); } catch { /* storage blocked: kept for this visit */ }
}
export function pendingConnect(): ConnectLink | null {
  try {
    let raw = memory;
    try { raw = localStorage.getItem(KEY) ?? memory; } catch { /* storage blocked */ }
    const v = JSON.parse(raw ?? 'null') as (ConnectLink & { at: number }) | null;
    return v && CODE.test(v.code) && Date.now() - v.at < KEEP_MS ? { code: v.code, party: v.party } : null;
  } catch { return null; }
}
export function forgetConnect(): void {
  memory = null;
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

@Injectable({ providedIn: 'root' })
export class ConnectApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1/connect`;
  preview(code: string, count: boolean) { return firstValueFrom(this.http.get<ConnectPreview>(`${this.base}/${code}`, { params: { count } })); }
  connect(l: ConnectLink, businessId: string) { return firstValueFrom(this.http.post<ConnectResult>(`${this.base}/${l.code}`, { businessId, partyCode: l.party })); }
  mine(businessId: string) { return firstValueFrom(this.http.get<MyQr>(`${this.base}/mine`, { params: { businessId } })); }
  dismiss(businessId: string, retailerId: string) { return firstValueFrom(this.http.post<void>(`${this.base}/suggestions/dismiss`, { businessId, retailerId })); }
}
