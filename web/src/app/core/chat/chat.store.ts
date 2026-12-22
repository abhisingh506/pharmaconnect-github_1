import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { HubConnection, HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { MeStore } from '../api.service';
import { problemMessage } from '../models';
import { AuthService } from '../auth.service';
import {
  AddMembersResult, AdminReport, BlockEntry, Broadcast, BroadcastList, BusinessCard, Chat, ChatListResponse, ChatMessage, Contact,
  InviteLink, MyReport, Partner, Presence, SearchHit, SendAck, Starred, SyncResponse,
} from './chat.models';

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'offline';

/**
 * Real-time chat state for the web desk. One SignalR connection; on every (re)connect it
 * catches up over REST (chat list delta + message sync + deletions), then sends anything queued.
 */
@Injectable({ providedIn: 'root' })
export class ChatStore {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly meStore = inject(MeStore);
  private readonly base = `${environment.apiUrl}/api/v1/chats`;

  private hub?: HubConnection;
  private heartbeat?: ReturnType<typeof setInterval>;
  private flushing = false;
  private lastSync?: string;
  private watchedPresence = new Set<string>();
  private deliveredTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private lastTypingSent = 0;

  readonly connection = signal<ConnectionState>('offline');
  readonly chats = signal<Map<string, Chat>>(new Map());
  readonly messages = signal<Map<string, ChatMessage[]>>(new Map());
  readonly presence = signal<Map<string, Presence>>(new Map());
  readonly typing = signal<Map<string, { userId: string; until: number }>>(new Map());
  readonly activeChatId = signal<string | null>(null);
  /** Bumped when a partner posts a status or someone views ours; the status store reloads on change. */
  readonly statusPing = signal(0);
  /** Changes every time the live connection (re)connects; calls re-attach to the server on change. */
  readonly connectedAt = signal(0);
  /** Extra hub events (calls) registered by other stores; re-attached whenever the hub is rebuilt. */
  private extraHandlers: [string, (...args: any[]) => void][] = [];
  /** "chatId:seq" keys of messages I starred. */
  readonly starred = signal<Set<string>>(new Set());

  readonly sortedChats = computed(() =>
    [...this.chats().values()].filter(c => !c.archived).sort((a, b) =>
      Number(b.pinned) - Number(a.pinned) || (b.lastMessageAt ?? '').localeCompare(a.lastMessageAt ?? '')));
  readonly totalUnread = computed(() => [...this.chats().values()].reduce((n, c) => n + (c.mutedUntil ? 0 : c.unread), 0));

  get myUserId(): string { return this.meStore.me()?.id ?? ''; }

  // ---------------- connection ----------------
  async start(): Promise<void> {
    if (this.hub) return;
    this.hub = new HubConnectionBuilder()
      .withUrl(`${environment.apiUrl}/hubs/chat`, {
        // Fresh token on every (re)connect; a long-lived socket stays valid after its token expires.
        accessTokenFactory: async () => (await firstValueFrom(this.auth.refresh())) ?? '',
      })
      .withAutomaticReconnect({
        // Full jitter: after a server restart, 100k clients spread their reconnects over seconds instead of all at once.
        nextRetryDelayInMilliseconds: ctx => 250 + Math.random() * Math.min(30_000, 5000 * 2 ** ctx.previousRetryCount),
      })
      .configureLogging(environment.production ? LogLevel.Warning : LogLevel.Information)
      .build();

    this.hub.on('message', (m: ChatMessage) => this.onMessage(m));
    this.hub.on('receipt', (r: { chatId: string; userId: string; deliveredSeq: number; readSeq?: number | null }) => this.onReceipt(r));
    this.hub.on('typing', (t: { chatId: string; userId: string }) => this.onTyping(t.chatId, t.userId));
    this.hub.on('presence', (p: Presence) => this.presence.update(map => new Map(map).set(p.userId, p)));
    for (const [event, fn] of this.extraHandlers) this.hub.on(event, fn);
    this.hub.on('statusPosted', () => this.statusPing.update(n => n + 1));
    this.hub.on('statusViewed', () => this.statusPing.update(n => n + 1));
    this.hub.on('messageDeleted', (d: { chatId: string; seq: number }) => this.markDeleted(d.chatId, d.seq));
    // Trade cards change in place (order accepted, invoice paid…)
    this.hub.on('messageUpdated', (m: ChatMessage) => this.onUpdated(m));
    this.hub.on('chatsChanged', (e: { chatId?: string; broadcastId?: string }) =>
      void (e?.chatId ? this.refreshChat(e.chatId) : this.loadChats(!e?.broadcastId)));

    this.hub.onreconnecting(() => this.connection.set('reconnecting'));
    this.hub.onreconnected(() => void this.afterConnect());
    this.hub.onclose(() => {
      this.connection.set('offline');
      if (this.hub) setTimeout(() => void this.connect(), 5000 + Math.random() * 25_000); // automatic reconnect gave up; keep trying
    });
    document.addEventListener('visibilitychange', this.onVisible);
    await this.connect();
  }

  /** Listen to a hub event from another store (works before or after the connection starts). */
  onHub(event: string, fn: (...args: any[]) => void): void {
    this.extraHandlers.push([event, fn]);
    this.hub?.on(event, fn);
  }

  /** Call a hub method; fails fast when the live connection is down. */
  invokeHub<T>(method: string, ...args: unknown[]): Promise<T> {
    if (!this.hub || this.hub.state !== HubConnectionState.Connected) return Promise.reject(new Error('You are offline. Check your internet and try again.'));
    return this.hub.invoke<T>(method, ...args);
  }

  get connectionId(): string | null { return this.hub?.connectionId ?? null; }

  async stop(): Promise<void> {
    clearInterval(this.heartbeat);
    document.removeEventListener('visibilitychange', this.onVisible);
    const hub = this.hub;
    this.hub = undefined;
    await hub?.stop();
    this.chats.set(new Map());
    this.messages.set(new Map());
    this.lastSync = undefined;
  }

  private async connect(): Promise<void> {
    if (!this.hub || this.hub.state !== HubConnectionState.Disconnected) return;
    this.connection.set('connecting');
    try {
      await this.hub.start();
      await this.afterConnect();
    } catch {
      this.connection.set('offline');
      // Show the chat list over plain HTTP even while the live connection is down (a proxy blocking WebSockets, a server restart).
      if (!this.chats().size) void this.loadChats(true).catch(() => {});
      setTimeout(() => void this.connect(), 5000);
    }
  }

  private async afterConnect(): Promise<void> {
    this.connection.set('connected');
    this.connectedAt.set(Date.now());
    clearInterval(this.heartbeat);
    this.heartbeat = setInterval(() => this.hub?.invoke('Heartbeat').catch(() => {}), 30_000);
    await this.loadChats(false);
    await this.syncLoaded();
    void this.loadStarred();
    if (this.watchedPresence.size) await this.subscribePresence([...this.watchedPresence]);
    void this.flush();
  }

  /** Re-fetch one chat (block state, suspension, membership changed). */
  async refreshChat(chatId: string): Promise<void> {
    try {
      const chat = await firstValueFrom(this.http.get<Chat>(`${this.base}/${chatId}`));
      this.chats.update(map => new Map(map).set(chat.id, chat));
    } catch {
      this.chats.update(map => { const next = new Map(map); next.delete(chatId); return next; }); // no longer a member
    }
  }

  // ---------------- loading ----------------
  async loadChats(full: boolean): Promise<void> {
    const params: Record<string, string> = !full && this.lastSync ? { updatedSince: this.lastSync } : {};
    const res = await firstValueFrom(this.http.get<ChatListResponse>(this.base, { params }));
    this.chats.update(map => {
      const next = full ? new Map<string, Chat>() : new Map(map);
      res.chats.forEach(c => next.set(c.id, c));
      res.removedChatIds.forEach(id => next.delete(id));
      return next;
    });
    res.chats.forEach(c => { if (c.lastMessage && c.lastMessage.senderUserId !== this.myUserId) this.scheduleDelivered(c.id, c.lastSeq); });
    this.lastSync ??= res.serverTime;
  }

  /** Catch up chats whose messages are already in memory. */
  private async syncLoaded(): Promise<void> {
    const loaded = this.messages();
    const cursors = [...loaded.entries()].map(([chatId, list]) => ({ chatId, afterSeq: maxSeq(list) }));
    const res = await firstValueFrom(this.http.post<SyncResponse>(`${this.base}/sync`, { cursors, deletedSince: this.lastSync }));
    res.messages.forEach(m => this.upsert({ ...m, status: 'sent' }));
    res.deleted.forEach(d => this.markDeleted(d.chatId, d.seq));
    (res.updated ?? []).forEach(m => this.onUpdated(m));
    this.lastSync = res.serverTime;
  }

  async open(chatId: string): Promise<void> {
    this.activeChatId.set(chatId);
    if (!this.messages().has(chatId)) {
      const list = await firstValueFrom(this.http.get<ChatMessage[]>(`${this.base}/${chatId}/messages`, { params: { limit: 60 } }));
      this.messages.update(map => new Map(map).set(chatId, list.map(m => ({ ...m, status: 'sent' as const }))));
    }
    const chat = this.chats().get(chatId);
    if (chat) {
      const others = chat.members.filter(m => m.businessId !== chat.myBusinessId).map(m => m.userId);
      others.forEach(u => this.watchedPresence.add(u));
      await this.subscribePresence(others);
      this.markRead(chatId);
    }
  }

  close(chatId: string): void {
    if (this.activeChatId() === chatId) this.activeChatId.set(null);
  }

  async loadOlder(chatId: string): Promise<boolean> {
    const list = this.messages().get(chatId) ?? [];
    const oldest = list.find(m => m.seq)?.seq;
    if (!oldest || oldest <= 1) return false;
    const older = await firstValueFrom(this.http.get<ChatMessage[]>(`${this.base}/${chatId}/messages`, { params: { beforeSeq: oldest, limit: 60 } }));
    older.forEach(m => this.upsert({ ...m, status: 'sent' }));
    return older.length > 0;
  }

  // ---------------- sending ----------------
  sendText(chatId: string, body: string, replyToSeq?: number): void {
    this.enqueue({ chatId, kind: 'text', body, replyToSeq });
  }

  sendFile(chatId: string, file: File, caption?: string): void {
    const isImage = file.type.startsWith('image/');
    this.enqueue({
      chatId, kind: isImage ? 'image' : 'document', body: caption || null, localFile: file,
      localPreview: isImage ? URL.createObjectURL(file) : undefined,
      payload: { fileName: file.name, size: file.size, contentType: file.type },
    });
  }

  sendVoice(chatId: string, audio: Blob, durationMs: number): void {
    const ext = audio.type.includes('ogg') ? 'ogg' : audio.type.includes('mp4') ? 'm4a' : 'webm';
    const file = new File([audio], `voice-message.${ext}`, { type: audio.type });
    this.enqueue({ chatId, kind: 'voice', localFile: file, payload: { fileName: file.name, size: file.size, contentType: file.type, durationMs } });
  }

  retry(m: ChatMessage): void {
    this.patch(m.chatId, m.clientMsgId, { status: 'pending', error: undefined });
    void this.flush();
  }

  private enqueue(partial: Partial<ChatMessage> & { chatId: string; kind: ChatMessage['kind'] }): void {
    if (!this.messages().has(partial.chatId)) this.messages.update(map => new Map(map).set(partial.chatId, []));
    const m: ChatMessage = {
      clientMsgId: crypto.randomUUID(), senderUserId: this.myUserId, createdAt: new Date().toISOString(), status: 'pending', ...partial,
    };
    this.upsert(m);
    void this.flush();
  }

  /** Sends queued messages one at a time, in order. Stops at the first connection problem; reconnect resumes it. */
  private async flush(): Promise<void> {
    if (this.flushing || this.hub?.state !== HubConnectionState.Connected) return;
    this.flushing = true;
    try {
      for (;;) {
        const next = [...this.messages().values()].flat().find(m => m.status === 'pending');
        if (!next) break;
        try {
          if (next.localFile && !next.payload?.mediaPath) {
            this.patch(next.chatId, next.clientMsgId, { status: 'uploading' });
            const form = new FormData();
            form.append('file', next.localFile);
            const up = await firstValueFrom(this.http.post<{ mediaPath: string; contentType: string; size: number; url: string }>(
              `${this.base}/${next.chatId}/media`, form));
            next.payload = { ...next.payload, mediaPath: up.mediaPath, contentType: up.contentType, size: up.size };
            this.patch(next.chatId, next.clientMsgId, { payload: next.payload, mediaUrl: up.url });
          }
          const ack = await this.hub!.invoke<SendAck>('SendMessage', {
            chatId: next.chatId, clientMsgId: next.clientMsgId, kind: next.kind, body: next.body,
            payload: next.forwardFrom ? null : next.payload ?? null, replyToSeq: next.replyToSeq ?? null, forwarded: !!next.forwarded,
            forwardFrom: next.forwardFrom ?? null,
          });
          this.patch(next.chatId, next.clientMsgId, { seq: ack.seq, id: ack.id, createdAt: ack.createdAt, expiresAt: ack.expiresAt, status: 'sent', localFile: undefined });
        } catch (err) {
          if (String((err as Error)?.message).includes('session_revoked')) { void this.stop(); this.auth.clearSession(); return; }
          const offline = this.hub?.state !== HubConnectionState.Connected || (err instanceof HttpErrorResponse && err.status === 0);
          if (offline) { this.patch(next.chatId, next.clientMsgId, { status: 'pending' }); break; } // retried after reconnect
          // The server refused it (e.g. removed from chat, file too large): show why and let the user retry or delete.
          const error = err instanceof HttpErrorResponse
            ? problemMessage(err)
            : String((err as Error)?.message ?? err).replace(/^.*HubException: /, '').replace(/^\w+: /, '');
          this.patch(next.chatId, next.clientMsgId, { status: 'failed', error });
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  // ---------------- receipts, typing, actions ----------------
  markRead(chatId: string): void {
    const chat = this.chats().get(chatId);
    if (!chat || document.visibilityState !== 'visible') return;
    const seq = chat.lastSeq;
    if (seq > chat.readSeq) {
      this.hub?.invoke('MarkRead', chatId, seq).catch(() => {});
      this.updateChat(chatId, c => ({ ...c, readSeq: seq, unread: 0 }));
    }
  }

  typed(chatId: string): void {
    const now = Date.now();
    if (now - this.lastTypingSent < 3000) return;
    this.lastTypingSent = now;
    this.hub?.invoke('Typing', chatId).catch(() => {});
  }

  async deleteMessage(m: ChatMessage, forEveryone: boolean): Promise<void> {
    if (!m.seq) {
      this.messages.update(map => new Map(map).set(m.chatId, (map.get(m.chatId) ?? []).filter(x => x.clientMsgId !== m.clientMsgId)));
      return;
    }
    await firstValueFrom(this.http.delete(`${this.base}/${m.chatId}/messages/${m.seq}`, { params: { forEveryone } }));
    if (forEveryone) this.markDeleted(m.chatId, m.seq);
    else this.messages.update(map => new Map(map).set(m.chatId, (map.get(m.chatId) ?? []).filter(x => x.clientMsgId !== m.clientMsgId)));
  }

  async setMute(chatId: string, hours: number): Promise<void> {
    await firstValueFrom(this.http.patch(`${this.base}/${chatId}/prefs`, { muteHours: hours }));
    await this.loadChats(true);
  }

  async setDisappearing(chatId: string, seconds: number | null): Promise<void> {
    await firstValueFrom(this.http.put(`${this.base}/${chatId}/disappearing`, { seconds }));
    this.updateChat(chatId, c => ({ ...c, disappearSeconds: seconds }));
  }

  async freshMediaUrl(m: ChatMessage): Promise<string | undefined> {
    if (!m.payload?.mediaPath) return undefined;
    const r = await firstValueFrom(this.http.get<{ url: string }>(`${this.base}/${m.chatId}/media-url`, { params: { path: m.payload.mediaPath } }));
    this.patch(m.chatId, m.clientMsgId, { mediaUrl: r.url });
    return r.url;
  }

  // ---------------- safety ----------------
  blocks() { return this.http.get<BlockEntry[]>(`${environment.apiUrl}/api/v1/blocks`); }

  async blockBusiness(chat: Chat): Promise<void> {
    await firstValueFrom(this.http.post(`${environment.apiUrl}/api/v1/blocks`, { blockedBusinessId: chat.otherBusinessId, asBusinessId: chat.myBusinessId }));
    await this.refreshChat(chat.id);
  }

  async unblock(blockId: string, chatId?: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${environment.apiUrl}/api/v1/blocks/${blockId}`));
    if (chatId) await this.refreshChat(chatId);
  }

  async unblockChat(chat: Chat): Promise<void> {
    const list = await firstValueFrom(this.blocks());
    const b = list.find(x => x.kind === 'business' && x.targetId === chat.otherBusinessId && x.asBusinessId === chat.myBusinessId);
    if (b) await this.unblock(b.id, chat.id);
  }

  report(body: { chatId?: string; targetUserId?: string; targetBusinessId?: string; messageSeqs?: number[]; reason: string; notes?: string; block: boolean }) {
    return firstValueFrom(this.http.post<{ id: string; message: string }>(`${environment.apiUrl}/api/v1/reports`, body));
  }

  myReports() { return this.http.get<MyReport[]>(`${environment.apiUrl}/api/v1/reports/mine`); }
  adminReports(status = 'open') { return this.http.get<AdminReport[]>(`${environment.apiUrl}/api/v1/admin/reports`, { params: { status } }); }
  resolveReport(id: string, action: string, note: string) {
    return this.http.post(`${environment.apiUrl}/api/v1/admin/reports/${id}/resolve`, { action, note });
  }

  directory(businessId: string, q: string) {
    return this.http.get<BusinessCard[]>(`${this.base}/directory`, { params: { businessId, q } });
  }

  async startChat(myBusinessId: string, otherBusinessId: string): Promise<Chat> {
    const chat = await firstValueFrom(this.http.post<Chat>(`${this.base}/business`, { myBusinessId, otherBusinessId }));
    this.chats.update(map => new Map(map).set(chat.id, chat));
    return chat;
  }

  /**
   * Business chat: ✓✓ / blue when anyone on the other business's side has it.
   * Group: when every other member has it, as on WhatsApp (large groups without a member list show ✓).
   */
  tickFor(m: ChatMessage, chat: Chat): 'pending' | 'failed' | 'sent' | 'delivered' | 'read' {
    if (m.status === 'failed') return 'failed';
    if (!m.seq) return 'pending';
    const readsVisible = this.meStore.me()?.privacy.readReceipts !== false; // reciprocal, like WhatsApp
    if (chat.kind === 'group') {
      const others = chat.members.filter(x => x.userId !== this.myUserId);
      if (!others.length) return 'sent';
      if (readsVisible && others.every(o => (o.readSeq ?? 0) >= m.seq!)) return 'read';
      return others.every(o => o.deliveredSeq >= m.seq!) ? 'delivered' : 'sent';
    }
    const others = chat.members.filter(x => x.userId !== this.myUserId && x.businessId !== chat.myBusinessId);
    if (readsVisible && others.some(o => (o.readSeq ?? 0) >= m.seq!)) return 'read';
    if (others.some(o => o.deliveredSeq >= m.seq!)) return 'delivered';
    return 'sent';
  }

  // ---------------- forward, star, search ----------------
  /** Forwarding copies the message server-side, so files are shared safely without re-uploading. */
  forward(m: ChatMessage, toChatIds: string[]): void {
    for (const chatId of toChatIds.slice(0, 5)) {
      this.enqueue({ chatId, kind: m.kind, body: m.body, payload: m.payload, mediaUrl: m.mediaUrl, forwarded: true, forwardFrom: { chatId: m.chatId, seq: m.seq! } });
    }
  }

  isStarred(m: ChatMessage): boolean { return !!m.seq && this.starred().has(`${m.chatId}:${m.seq}`); }

  async toggleStar(m: ChatMessage): Promise<void> {
    if (!m.seq) return;
    const key = `${m.chatId}:${m.seq}`;
    const on = !this.starred().has(key);
    const url = `${this.base}/${m.chatId}/messages/${m.seq}/star`;
    await firstValueFrom(on ? this.http.put(url, {}) : this.http.delete(url));
    this.starred.update(set => { const next = new Set(set); on ? next.add(key) : next.delete(key); return next; });
  }

  starredList() { return this.http.get<Starred[]>(`${environment.apiUrl}/api/v1/starred`); }

  private async loadStarred(): Promise<void> {
    const list = await firstValueFrom(this.starredList()).catch(() => [] as Starred[]);
    this.starred.set(new Set(list.map(s => `${s.message.chatId}:${s.message.seq}`)));
  }

  search(q: string, chatId?: string) {
    return this.http.get<SearchHit[]>(`${environment.apiUrl}/api/v1/search`, { params: chatId ? { q, chatId } : { q } });
  }

  /** Opens a chat and pages back until the message is loaded (for search results and starred). */
  async reveal(chatId: string, seq: number): Promise<void> {
    await this.open(chatId);
    for (let i = 0; i < 10 && !(this.messages().get(chatId) ?? []).some(m => m.seq === seq); i++) {
      if (!(await this.loadOlder(chatId))) break;
    }
  }

  // ---------------- groups ----------------
  private readonly groups = `${environment.apiUrl}/api/v1/groups`;
  contacts() { return this.http.get<Contact[]>(`${this.groups}/contacts`); }
  async createGroup(title: string, userIds: string[], myBusinessId?: string) {
    const r = await firstValueFrom(this.http.post<{ chat: Chat; members: AddMembersResult }>(this.groups, { title, userIds, myBusinessId }));
    this.chats.update(map => new Map(map).set(r.chat.id, r.chat));
    return r;
  }
  addMembers(id: string, userIds: string[]) { return firstValueFrom(this.http.post<AddMembersResult>(`${this.groups}/${id}/members`, { userIds })); }
  removeMember(id: string, userId: string) { return firstValueFrom(this.http.delete(`${this.groups}/${id}/members/${userId}`)); }
  setAdmin(id: string, userId: string, admin: boolean) { return firstValueFrom(this.http.put(`${this.groups}/${id}/members/${userId}/admin`, { admin })); }
  updateGroup(id: string, body: { title?: string; description?: string }) { return firstValueFrom(this.http.patch(`${this.groups}/${id}`, body)); }
  groupSettings(id: string, body: { adminOnlySend?: boolean; adminOnlyEditInfo?: boolean; adminOnlyAddMembers?: boolean }) {
    return firstValueFrom(this.http.patch(`${this.groups}/${id}/settings`, body));
  }
  createInvite(id: string) { return firstValueFrom(this.http.post<InviteLink>(`${this.groups}/${id}/invites`, {})); }
  resetInvites(id: string) { return firstValueFrom(this.http.delete(`${this.groups}/${id}/invites`)); }
  previewInvite(code: string) {
    return this.http.get<{ chatId: string; title: string; description?: string; avatarUrl?: string; memberCount: number; alreadyMember: boolean }>(`${this.groups}/join/${code}`);
  }
  async joinGroup(code: string): Promise<Chat> {
    const chat = await firstValueFrom(this.http.post<Chat>(`${this.groups}/join/${code}`, {}));
    this.chats.update(map => new Map(map).set(chat.id, chat));
    return chat;
  }

  // ---------------- broadcasts ----------------
  private readonly bc = `${environment.apiUrl}/api/v1/broadcasts`;
  partners(businessId: string) { return this.http.get<Partner[]>(`${this.bc}/partners`, { params: { businessId } }); }
  broadcastLists(businessId: string) { return this.http.get<BroadcastList[]>(`${this.bc}/lists`, { params: { businessId } }); }
  saveBroadcastList(businessId: string, name: string, businessIds: string[], id?: string) {
    const body = { businessId, name, businessIds };
    return firstValueFrom(id ? this.http.put<BroadcastList>(`${this.bc}/lists/${id}`, body) : this.http.post<BroadcastList>(`${this.bc}/lists`, body));
  }
  deleteBroadcastList(id: string) { return firstValueFrom(this.http.delete(`${this.bc}/lists/${id}`)); }
  broadcasts(businessId: string) { return this.http.get<Broadcast[]>(this.bc, { params: { businessId } }); }
  async sendBroadcast(businessId: string, target: { listId?: string; allPartners: boolean }, body: string, file?: File): Promise<Broadcast> {
    let kind = 'text';
    let payload: unknown = null;
    if (file) {
      const form = new FormData();
      form.append('file', file);
      const up = await firstValueFrom(this.http.post<{ mediaPath: string; contentType: string; size: number }>(`${this.bc}/media`, form, { params: { businessId } }));
      kind = file.type.startsWith('image/') ? 'image' : 'document';
      payload = { mediaPath: up.mediaPath, contentType: up.contentType, size: up.size, fileName: file.name };
    }
    return firstValueFrom(this.http.post<Broadcast>(this.bc, { businessId, ...target, kind, body: body || null, payload }));
  }

  private async subscribePresence(userIds: string[]): Promise<void> {
    if (!userIds.length || this.hub?.state !== HubConnectionState.Connected) return;
    const list = await this.hub.invoke<Presence[]>('SubscribePresence', userIds).catch(() => [] as Presence[]);
    this.presence.update(map => { const next = new Map(map); list.forEach(p => next.set(p.userId, p)); return next; });
  }

  // ---------------- incoming ----------------
  private onMessage(m: ChatMessage): void {
    this.upsert({ ...m, status: 'sent' });
    const mine = m.senderUserId === this.myUserId;
    this.updateChat(m.chatId, c => ({
      ...c,
      lastSeq: Math.max(c.lastSeq, m.seq ?? 0),
      lastMessage: m,
      lastMessageAt: m.createdAt,
      unread: mine || this.isViewing(m.chatId) ? c.unread : c.unread + 1,
      readSeq: mine ? Math.max(c.readSeq, m.seq ?? 0) : c.readSeq,
    }));
    if (!this.chats().has(m.chatId)) void this.loadChats(true);
    if (!mine) {
      this.typing.update(map => { const next = new Map(map); next.delete(m.chatId); return next; });
      if (this.isViewing(m.chatId)) this.markRead(m.chatId);
      else this.scheduleDelivered(m.chatId, m.seq ?? 0);
    }
  }

  private onUpdated(m: ChatMessage): void {
    this.messages.update(map => {
      const list = map.get(m.chatId);
      if (!list) return map;
      return new Map(map).set(m.chatId, list.map(x => x.seq === m.seq ? { ...x, ...m, status: 'sent' as const } : x));
    });
    this.updateChat(m.chatId, c => c.lastMessage?.seq === m.seq ? { ...c, lastMessage: { ...m, status: 'sent' } } : c);
  }

  private onReceipt(r: { chatId: string; userId: string; deliveredSeq: number; readSeq?: number | null }): void {
    this.updateChat(r.chatId, c => ({
      ...c,
      members: c.members.map(m => m.userId === r.userId
        ? { ...m, deliveredSeq: Math.max(m.deliveredSeq, r.deliveredSeq), readSeq: r.readSeq == null ? m.readSeq : Math.max(m.readSeq ?? 0, r.readSeq) }
        : m),
    }));
  }

  private onTyping(chatId: string, userId: string): void {
    this.typing.update(map => new Map(map).set(chatId, { userId, until: Date.now() + 4000 }));
    setTimeout(() => this.typing.update(map => {
      const t = map.get(chatId);
      if (!t || t.until > Date.now()) return map;
      const next = new Map(map); next.delete(chatId); return next;
    }), 4100);
  }

  private markDeleted(chatId: string, seq: number): void {
    this.messages.update(map => {
      const list = map.get(chatId);
      if (!list) return map;
      return new Map(map).set(chatId, list.map(m => m.seq === seq ? { ...m, deleted: true, body: null, payload: null, mediaUrl: null } : m));
    });
    this.updateChat(chatId, c => c.lastMessage?.seq === seq ? { ...c, lastMessage: { ...c.lastMessage, deleted: true } } : c);
  }

  private scheduleDelivered(chatId: string, seq: number): void {
    clearTimeout(this.deliveredTimers.get(chatId));
    this.deliveredTimers.set(chatId, setTimeout(() => this.hub?.invoke('MarkDelivered', chatId, seq).catch(() => {}), 300));
  }

  private isViewing(chatId: string): boolean {
    return this.activeChatId() === chatId && document.visibilityState === 'visible';
  }

  private readonly onVisible = () => {
    const id = this.activeChatId();
    if (id && document.visibilityState === 'visible') this.markRead(id);
  };

  // ---------------- state helpers ----------------
  private upsert(m: ChatMessage): void {
    this.messages.update(map => {
      const list = map.get(m.chatId);
      if (!list && m.status === 'sent') return map; // chat not opened yet; the list preview is enough
      const next = [...(list ?? [])];
      const i = next.findIndex(x => x.clientMsgId === m.clientMsgId);
      if (i >= 0) next[i] = { ...next[i], ...m, localPreview: next[i].localPreview };
      else next.push(m);
      next.sort(bySeq);
      return new Map(map).set(m.chatId, next);
    });
  }

  private patch(chatId: string, clientMsgId: string, change: Partial<ChatMessage>): void {
    this.messages.update(map => {
      const list = map.get(chatId);
      if (!list) return map;
      return new Map(map).set(chatId, list.map(m => m.clientMsgId === clientMsgId ? { ...m, ...change } : m).sort(bySeq));
    });
  }

  private updateChat(chatId: string, fn: (c: Chat) => Chat): void {
    this.chats.update(map => {
      const c = map.get(chatId);
      return c ? new Map(map).set(chatId, fn(c)) : map;
    });
  }
}

/** Confirmed messages by seq; unconfirmed ones stay at the bottom in the order they were written. */
function bySeq(a: ChatMessage, b: ChatMessage): number {
  if (a.seq && b.seq) return a.seq - b.seq;
  if (a.seq) return -1;
  if (b.seq) return 1;
  return a.createdAt.localeCompare(b.createdAt);
}

function maxSeq(list: ChatMessage[]): number {
  return list.reduce((max, m) => Math.max(max, m.seq ?? 0), 0);
}
