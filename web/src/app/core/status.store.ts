import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { MeStore } from './api.service';
import { ChatStore } from './chat/chat.store';

export type StatusTag = 'general' | 'scheme' | 'new_stock' | 'short_supply' | 'notice';
export type StatusBg = 'green' | 'blue' | 'plum' | 'amber' | 'slate' | 'red';

export interface StatusItem {
  id: string; kind: 'text' | 'image'; body?: string; bg?: StatusBg; tag: StatusTag; mediaUrl?: string;
  createdAt: string; expiresAt: string; seen: boolean; viewCount?: number; authorName?: string; audience: 'partners' | 'selected';
}
export interface StatusGroup {
  businessId: string; businessName: string; logoUrl?: string; businessKind: string; verified: boolean; chatId?: string;
  allSeen: boolean; muted: boolean; latestAt: string; items: StatusItem[];
}
export interface StatusFeed { mine?: StatusGroup; canPost: boolean; cannotPostReason?: string; updates: StatusGroup[]; }
export interface StatusViewer { userId: string; name: string; businessName?: string; avatarUrl?: string; viewedAt: string; }

export const STATUS_TAGS: { value: StatusTag; label: string }[] = [
  { value: 'general', label: 'Update' },
  { value: 'scheme', label: 'Scheme or offer' },
  { value: 'new_stock', label: 'New stock' },
  { value: 'short_supply', label: 'Short supply' },
  { value: 'notice', label: 'Notice' },
];
export const STATUS_BGS: StatusBg[] = ['green', 'blue', 'plum', 'amber', 'slate', 'red'];
export function tagLabel(t: string | undefined): string | null {
  return t && t !== 'general' ? STATUS_TAGS.find(x => x.value === t)?.label ?? null : null;
}

/** Status updates for the business the person is working as. Reloads on business switch, live pings and every two minutes. */
@Injectable({ providedIn: 'root' })
export class StatusStore {
  private readonly http = inject(HttpClient);
  private readonly me = inject(MeStore);
  private readonly chats = inject(ChatStore);
  private readonly base = `${environment.apiUrl}/api/v1/status`;

  readonly feed = signal<StatusFeed | null>(null);
  readonly loaded = signal(false);
  readonly unseen = computed(() => (this.feed()?.updates ?? []).filter(g => !g.allSeen && !g.muted).length);
  readonly byBusiness = computed(() => new Map((this.feed()?.updates ?? []).map(g => [g.businessId, g])));
  private timer?: ReturnType<typeof setInterval>;

  constructor() {
    effect(() => {
      const id = this.me.activeBusiness()?.businessId;
      this.chats.statusPing();
      untracked(() => {
        if (id) void this.load();
        else { this.feed.set(null); this.loaded.set(true); }
      });
    });
    this.timer = setInterval(() => { if (this.me.activeBusiness()) void this.load(); }, 120_000);
  }

  private get businessId(): string { return this.me.activeBusiness()?.businessId ?? ''; }

  async load(): Promise<void> {
    const id = this.businessId;
    if (!id) return;
    try {
      const feed = await firstValueFrom(this.http.get<StatusFeed>(`${this.base}/feed`, { params: { businessId: id } }));
      if (id === this.businessId) this.feed.set(feed);
    } catch {
      /* keep the last feed; the next ping or poll retries */
    } finally {
      this.loaded.set(true);
    }
  }

  async post(input: { kind: 'text' | 'image'; body?: string; bg?: StatusBg; tag: StatusTag; file?: File; audienceIds?: string[] }): Promise<void> {
    const f = new FormData();
    f.append('businessId', this.businessId);
    f.append('kind', input.kind);
    if (input.body) f.append('body', input.body);
    if (input.bg) f.append('bg', input.bg);
    f.append('tag', input.tag);
    if (input.audienceIds?.length) { f.append('audience', 'selected'); f.append('audienceIds', input.audienceIds.join(',')); }
    if (input.file) f.append('file', input.file);
    await firstValueFrom(this.http.post<StatusItem>(this.base, f));
    await this.load();
  }

  /** Marks one item seen straight away so rings update, then tells the server. */
  markViewed(group: StatusGroup, item: StatusItem): void {
    if (item.seen || group.businessId === this.feed()?.mine?.businessId) return;
    this.feed.update(f => f && {
      ...f,
      updates: f.updates.map(g => g.businessId !== group.businessId ? g : {
        ...g,
        items: g.items.map(i => (i.id === item.id ? { ...i, seen: true } : i)),
        allSeen: g.items.every(i => i.seen || i.id === item.id),
      }),
    });
    item.seen = true;
    this.http.post(`${this.base}/${item.id}/view`, { asBusinessId: this.businessId }).subscribe({ error: () => {} });
  }

  viewers(id: string) { return firstValueFrom(this.http.get<{ count: number; viewers: StatusViewer[] }>(`${this.base}/${id}/viewers`)); }

  reply(id: string, text: string) {
    return firstValueFrom(this.http.post<{ chatId: string }>(`${this.base}/${id}/reply`, { asBusinessId: this.businessId, text }));
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.base}/${id}`));
    await this.load();
  }

  async mute(businessId: string, on: boolean): Promise<void> {
    const url = `${this.base}/mutes/${businessId}`;
    await firstValueFrom(on ? this.http.put(url, {}) : this.http.delete(url));
    await this.load();
  }
}
