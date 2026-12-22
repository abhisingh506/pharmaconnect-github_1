import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Connector { id: string; erp: string; name?: string; status: string; machineName?: string; agentVersion?: string; lastSeenAt?: string; lastError?: string; online: boolean; createdAt: string; }
export interface ErpParty { code: string; name: string; gstin?: string; drugLicenseNo?: string; phone?: string; city?: string; partnerBusinessId?: string; partnerName?: string; matchMethod?: string; }
export interface ReconRow { partyCode: string; partyName: string; erpBalance?: number; erpBalanceAt?: string; appBalance: number; difference?: number; }
export interface SyncLog { kind: string; received: number; created: number; updated: number; skipped: number; errors?: string; createdAt: string; }
export interface MatchCandidate { itemCode: string; name: string; pack?: string; stock?: number; ptr?: number; mrp?: number; salt?: string; score: number;
  company?: string; source: 'distributor' | 'master'; }
export interface DraftLine {
  index: number; raw: string; name: string; qty?: number; unit?: string; note?: string; readConfidence: number;
  status: 'matched' | 'confirm' | 'unmatched'; match?: MatchCandidate; alternatives: MatchCandidate[]; substitutes: MatchCandidate[];
}
export interface OrderDraft { id: string; chatId: string; source: string; transcript?: string; lines: DraftLine[]; unreadable: string[]; hasCatalog: boolean; previewUrl?: string;
  usesMedicineMaster: boolean; }

@Injectable({ providedIn: 'root' })
export class ErpApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1`;

  connectors(businessId: string) { return firstValueFrom(this.http.get<Connector[]>(`${this.base}/erp/connectors`, { params: { businessId } })); }
  createConnector(businessId: string) { return firstValueFrom(this.http.post<{ connectorId: string; pairingCode: string; expiresAt: string }>(`${this.base}/erp/connectors`, { businessId })); }
  connectorAction(id: string, action: 'pause' | 'resume' | 'revoke') { return firstValueFrom(this.http.post(`${this.base}/erp/connectors/${id}/${action}`, {})); }
  parties(businessId: string, unmatched: boolean) { return firstValueFrom(this.http.get<ErpParty[]>(`${this.base}/erp/parties`, { params: { businessId, unmatched } })); }
  link(businessId: string, partyCode: string, partnerBusinessId: string | null) {
    return firstValueFrom(this.http.put(`${this.base}/erp/parties/link`, { businessId, partyCode, partnerBusinessId }));
  }
  reconciliation(businessId: string) { return firstValueFrom(this.http.get<ReconRow[]>(`${this.base}/erp/reconciliation`, { params: { businessId } })); }
  logs(businessId: string) { return firstValueFrom(this.http.get<SyncLog[]>(`${this.base}/erp/logs`, { params: { businessId } })); }

  draft(body: { chatId: string; text?: string; mediaPath?: string; fromMessageSeq?: number }) { return firstValueFrom(this.http.post<OrderDraft>(`${this.base}/ai/order-drafts`, body)); }
  placeDraft(id: string, lines: { index: number; name?: string; itemCode?: string; source?: string; qty: number; unit?: string }[], notes?: string) {
    return firstValueFrom(this.http.post(`${this.base}/ai/order-drafts/${id}/place`, { lines, notes }));
  }
  searchItems(chatId: string, q: string) { return firstValueFrom(this.http.get<MatchCandidate[]>(`${this.base}/ai/items/search`, { params: { chatId, q } })); }
}
