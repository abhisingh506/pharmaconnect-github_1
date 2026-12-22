import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';

export interface DayRow { day: string; messages: number; orders: number; invoices: number; newBusinesses: number; }
export interface Overview {
  users: number; activeUsers7d: number; distributors: number; retailers: number; verified: number; pendingVerification: number; suspended: number;
  messagesToday: number; messages7d: number; ordersToday: number; ordersOpen: number;
  invoices30d: number; invoiceValue30d: number; outstanding: number; paymentsConfirmed30d: number;
  erpConnectorsActive: number; erpConnectorsOnline: number; aiDraftsToday: number; aiDraftsPlacedToday: number; openReports: number;
  last14Days: DayRow[];
}
export interface AdminBusiness {
  id: string; name: string; kind: string; gstin?: string; city?: string; verificationStatus: string; suspended: boolean;
  ownerName?: string; ownerPhone?: string; members: number; chats: number; orders30d: number; createdAt: string;
}

@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1/admin`;

  overview() { return firstValueFrom(this.http.get<Overview>(`${this.base}/overview`)); }
  businesses(q: string, kind: string, status: string) {
    return firstValueFrom(this.http.get<AdminBusiness[]>(`${this.base}/businesses`, { params: { q, kind, status } }));
  }
  suspendBusiness(id: string, suspend: boolean, reason: string) {
    return firstValueFrom(this.http.post<void>(`${this.base}/businesses/${id}/suspension`, { suspend, reason }));
  }
}
