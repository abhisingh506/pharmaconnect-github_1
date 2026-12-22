import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

export interface BatchRow {
  key: string; invoiceId: string; invoiceNumber: string; invoiceDate: string; chatId: string; partnerId: string; partnerName: string;
  name: string; batch?: string; expiresOn: string; daysLeft: number; qty: number; qtyLeft?: number | null; returned: number; returnable: number;
  unitCost: number; claimNumber?: string; claimStatus?: string;
}
export interface BatchExpiry { isDistributor: boolean; rows: BatchRow[]; unreadable: number; truncated: boolean; }
export interface ReturnResult { partnerName: string; chatId: string; claimNumber?: string; items: number; value: number; error?: string; }
export interface ReturnSummary {
  id: string; number: string; chatId: string; otherName: string; type: string; status: string; items: number; value: number; credit?: number;
  resolutionNote?: string; createdAt: string;
}

/** Batch expiry: batches read from the bills, shelf counts, and returns. */
@Injectable({ providedIn: 'root' })
export class ExpiryApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1/docs`;

  list(businessId: string, days = 180) { return firstValueFrom(this.http.get<BatchExpiry>(`${this.base}/expiry`, { params: { businessId, days } })); }
  count(businessId: string, r: BatchRow, qtyLeft: number | null) {
    return firstValueFrom(this.http.put<void>(`${this.base}/expiry/count`, { businessId, invoiceId: r.invoiceId, name: r.name, batch: r.batch ?? null, qtyLeft }));
  }
  returnBatches(businessId: string, items: { key: string; qty: number }[], notes?: string) {
    return firstValueFrom(this.http.post<ReturnResult[]>(`${this.base}/expiry/return`, { businessId, items, notes }));
  }
  returns(businessId: string) { return firstValueFrom(this.http.get<ReturnSummary[]>(`${this.base}/returns`, { params: { businessId } })); }
}
