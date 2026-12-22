import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  AdminQueueItem, Business, DataExport, Device, HomeData, Invite, Me, Member, MyInvite, OtpRequested, Privacy, Role,
  UserSettings, VerificationDoc, VerificationInfo, WorkQueue,
} from './models';

@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1`;

  // ----- me -----
  me() { return this.http.get<Me>(`${this.base}/me`); }
  updateProfile(body: { displayName?: string; about?: string; preferredLang?: string }) { return this.http.patch<void>(`${this.base}/me`, body); }
  uploadAvatar(file: File) { return this.http.put<{ avatarUrl: string }>(`${this.base}/me/avatar`, form({ file })); }
  removeAvatar() { return this.http.delete<void>(`${this.base}/me/avatar`); }
  updatePrivacy(p: Privacy) { return this.http.put<Privacy>(`${this.base}/me/privacy`, p); }
  updateSettings(s: UserSettings) { return this.http.put<UserSettings>(`${this.base}/me/settings`, s); }
  devices() { return this.http.get<Device[]>(`${this.base}/me/devices`); }
  savePushToken(pushToken: string) { return this.http.put<void>(`${this.base}/me/devices/current/push-token`, { pushToken }); }
  revokeDevice(id: string) { return this.http.delete<void>(`${this.base}/me/devices/${id}`); }
  requestPhoneChange(newPhone: string) { return this.http.post<OtpRequested>(`${this.base}/me/phone/change/request`, { newPhone }); }
  confirmPhoneChange(newPhone: string, code: string) { return this.http.post<void>(`${this.base}/me/phone/change/verify`, { newPhone, code }); }
  requestDeletion() { return this.http.post<OtpRequested>(`${this.base}/me/delete/request`, {}); }
  confirmDeletion(code: string) { return this.http.post<void>(`${this.base}/me/delete`, { code }); }
  requestDataExport() { return this.http.post<DataExport>(`${this.base}/me/data-export`, {}); }
  myInvites() { return this.http.get<MyInvite[]>(`${this.base}/me/invites`); }
  acceptInvite(id: string) { return this.http.post<void>(`${this.base}/me/invites/${id}/accept`, {}); }
  declineInvite(id: string) { return this.http.post<void>(`${this.base}/me/invites/${id}/decline`, {}); }

  // ----- businesses -----
  createBusiness(body: Partial<Business>) { return this.http.post<Business>(`${this.base}/businesses`, body); }
  business(id: string) { return this.http.get<Business>(`${this.base}/businesses/${id}`); }
  updateBusiness(id: string, body: Partial<Business>) { return this.http.patch<Business>(`${this.base}/businesses/${id}`, body); }
  uploadLogo(id: string, file: File) { return this.http.put<{ logoUrl: string }>(`${this.base}/businesses/${id}/logo`, form({ file })); }
  verification(id: string) { return this.http.get<VerificationInfo>(`${this.base}/businesses/${id}/verification`); }
  uploadVerificationDoc(id: string, docType: string, file: File) {
    return this.http.post<VerificationDoc>(`${this.base}/businesses/${id}/verification/documents`, form({ docType, file }));
  }
  submitVerification(id: string) { return this.http.post<VerificationInfo>(`${this.base}/businesses/${id}/verification/submit`, {}); }
  members(id: string) { return this.http.get<Member[]>(`${this.base}/businesses/${id}/members`); }
  changeRole(id: string, userId: string, role: Role) { return this.http.patch<void>(`${this.base}/businesses/${id}/members/${userId}`, { role }); }
  removeMember(id: string, userId: string) { return this.http.delete<void>(`${this.base}/businesses/${id}/members/${userId}`); }
  transferOwnership(id: string, userId: string) { return this.http.post<void>(`${this.base}/businesses/${id}/transfer-ownership`, { userId }); }
  invites(id: string) { return this.http.get<Invite[]>(`${this.base}/businesses/${id}/invites`); }
  invite(id: string, phone: string, role: Role) { return this.http.post<Invite>(`${this.base}/businesses/${id}/invites`, { phone, role }); }
  revokeInvite(id: string, inviteId: string) { return this.http.delete<void>(`${this.base}/businesses/${id}/invites/${inviteId}`); }

  // ----- home dashboard -----
  home(businessId: string) { return this.http.get<HomeData>(`${this.base}/home`, { params: { businessId } }); }
  workQueue(businessId: string) { return this.http.get<WorkQueue>(`${this.base}/home/queue`, { params: { businessId } }); }
  dismissQueueItem(businessId: string, key: string) { return this.http.post<void>(`${this.base}/home/queue/dismiss`, { businessId, key }); }

  // ----- platform admin -----
  verificationQueue(status = 'pending') { return this.http.get<AdminQueueItem[]>(`${this.base}/admin/verifications`, { params: { status } }); }
  decideVerification(id: string, approve: boolean, note?: string) {
    return this.http.post<void>(`${this.base}/admin/businesses/${id}/verification`, { approve, note });
  }
}

/** Current user, reloaded after anything that changes profile or memberships. */
@Injectable({ providedIn: 'root' })
export class MeStore {
  private readonly api = inject(Api);
  readonly me = signal<Me | null>(null);
  readonly selectedBusinessId = signal<string | null>(null);
  readonly activeBusiness = computed(() => {
    const me = this.me();
    if (!me) return null;
    return me.memberships.find(m => m.businessId === this.selectedBusinessId()) ?? me.memberships[0] ?? null;
  });

  async load(): Promise<Me> {
    const me = await firstValueFrom(this.api.me());
    this.me.set(me);
    return me;
  }
}

function form(fields: Record<string, string | Blob>): FormData {
  const f = new FormData();
  Object.entries(fields).forEach(([k, v]) => f.append(k, v));
  return f;
}

