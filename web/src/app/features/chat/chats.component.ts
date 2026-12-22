import { DatePipe } from '@angular/common';
import { Component, DoCheck, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Subject, debounceTime, switchMap } from 'rxjs';
import { MeStore } from '../../core/api.service';
import { BusinessCard, Chat, SearchHit, preview } from '../../core/chat/chat.models';
import { native } from '../../core/native';
import { ChatStore } from '../../core/chat/chat.store';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';
import { NewGroupDialogComponent } from './group-dialogs.component';

@Component({
  selector: 'pc-chats',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, FormsModule, DatePipe, NewGroupDialogComponent, IconComponent],
  template: `
    <div class="chat-layout">
      <aside class="chat-list" aria-label="Chats">
        @if (isApp) {
          <header class="appbar brandbar">
            <h1>{{ chats.connection() === 'connected' ? 'PharmaConnect' : chats.connection() === 'offline' ? 'Waiting for network…' : 'Connecting…' }}</h1>
            @if (store.activeBusiness()?.kind === 'retailer') { <a class="icon-btn" routerLink="/catalog" [queryParams]="{ photo: 1 }" aria-label="Order from a photo"><pc-icon name="camera" [size]="24" /></a> }
            <details class="conv-menu app-menu" #more>
              <summary class="icon-btn" aria-label="More options"><pc-icon name="dots" [size]="24" /></summary>
              <div class="menu" (click)="more.open = false">
                @if (store.activeBusiness()) { <button class="menu-item" (click)="toggleNew()">New chat</button> }
                <button class="menu-item" (click)="newGroup.open()">New group</button>
                @if (store.activeBusiness()) { <a class="menu-item" routerLink="/broadcasts">New broadcast</a> }
                <a class="menu-item" routerLink="/starred">Starred messages</a>
                <a class="menu-item" routerLink="/settings/devices">Linked devices</a>
                <a class="menu-item" routerLink="/more">Settings</a>
              </div>
            </details>
          </header>
        } @else {
        <header class="chat-list-head">
          <h1>Chats</h1>
          <span class="row-actions">
            @if (store.activeBusiness()) {
              <button class="btn sm" [class.primary]="!showNew()" (click)="toggleNew()"><pc-icon [name]="showNew() ? 'close' : 'plus'" [size]="16" />{{ showNew() ? 'Close' : 'New chat' }}</button>
            }
            <button class="icon-btn" (click)="newGroup.open()" title="New group" aria-label="New group"><pc-icon name="users" [size]="18" /></button>
          </span>
        </header>
        }
        <pc-new-group-dialog #newGroup (created)="groupCreated($event)" />
        @if (notice()) { <p class="conn-banner notice" role="status">{{ notice() }} <button class="link" (click)="notice.set(null)">Close</button></p> }

        @if (!isApp && chats.connection() !== 'connected') {
          <p class="conn-banner" role="status">
            {{ chats.connection() === 'offline' ? 'Waiting for network. Messages will send when you reconnect.' : 'Connecting…' }}
          </p>
        }

        @if (showNew()) {
          <div class="new-chat">
            @if (isApp) { <header class="appbar"><button class="icon-btn" data-back (click)="toggleNew()" aria-label="Back"><pc-icon name="arrowLeft" [size]="24" /></button><h1>New chat</h1></header>
              <button class="more-row" (click)="toggleNew(); newGroup.open()"><span class="more-icon"><pc-icon name="users" [size]="22" /></span><span class="more-text"><strong>New group</strong></span></button>
              @if (store.activeBusiness()?.kind === 'retailer') { <a class="more-row" routerLink="/add-distributor"><span class="more-icon"><pc-icon name="qr" [size]="22" /></span><span class="more-text"><strong>Scan a distributor's bill QR</strong></span></a> } }
            <label for="dir">Find a {{ store.activeBusiness()?.kind === 'distributor' ? 'chemist' : 'distributor' }}</label>
            <input id="dir" [(ngModel)]="query" (ngModelChange)="search$.next($event)" placeholder="Name, GSTIN or owner's mobile" autofocus />
            <ul class="rows">
              @for (b of results(); track b.id) {
                <li class="row">
                  <div><strong>{{ b.name }}</strong>
                    <p class="muted small">{{ b.city ?? '' }}@if (b.verificationStatus === 'verified') { <span class="verified" title="Licence verified">✓ Verified</span> }</p></div>
                  <button class="btn primary" (click)="start(b)">{{ b.chatId ? 'Open' : 'Message' }}</button>
                </li>
              } @empty {
                @if (query.length >= 3) { <li class="row muted">No businesses found. They may not have joined PharmaConnect yet.</li> }
              }
            </ul>
          </div>
        }

        <form class="chat-filter-row" (ngSubmit)="searchMessages()">
          <span class="search-field"><pc-icon name="search" [size]="16" />
            <input class="chat-filter" name="filter" [(ngModel)]="filter" [placeholder]="isApp ? 'Search chats and messages' : 'Search chats. Press Enter to search messages'" enterkeyhint="search" aria-label="Search" /></span>
          @if (!isApp) { <a routerLink="/starred" class="icon-btn" title="Starred messages" aria-label="Starred messages"><pc-icon name="star" [size]="18" /></a> }
        </form>
        @if (isApp && !hits()) {
          <div class="chips chat-chips" role="group" aria-label="Show">
            @for (k of kinds; track k.key) { <button type="button" class="chip" [class.on]="only() === k.key" [attr.aria-pressed]="only() === k.key" (click)="only.set(k.key)">{{ k.label }}@if (k.key === 'unread' && unreadChats()) { <span>{{ unreadChats() }}</span> }</button> }
          </div>
        }
        @if (hits()) {
          <div class="search-results">
            <p class="muted small">{{ hits()!.length }} message(s) found <button class="link" (click)="hits.set(null)">Back to chats</button></p>
            @for (h of hits(); track h.message.chatId + ':' + h.message.seq) {
              <button class="chat-tile hit" (click)="openHit(h)">
                <span class="tile-main">
                  <span class="tile-top"><strong>{{ h.chatTitle }}</strong><time>{{ when(h.message.createdAt) }}</time></span>
                  <span class="preview">{{ h.message.body }}</span>
                </span>
              </button>
            }
          </div>
        }
        <nav [hidden]="!!hits()">
          @for (c of visible(); track c.id) {
            <a class="chat-tile" [routerLink]="['/chats', c.id]" routerLinkActive="on">
              <span class="avatar" [class.group]="c.kind === 'group'" [style.--hue]="hue(c.title)" aria-hidden="true">
                @if (c.avatarUrl) { <img [src]="c.avatarUrl" alt="" /> } @else { {{ initials(c.title) }} }
              </span>
              <span class="tile-main">
                <span class="tile-top">
                  <strong>{{ c.title }}@if (c.otherVerificationStatus === 'verified') { <span class="verified-dot" title="Licence verified"><pc-icon name="check" [size]="11" /></span> }</strong>
                  <time [class.unread-time]="c.unread > 0">{{ when(c.lastMessageAt) }}</time>
                </span>
                <span class="tile-bottom">
                  <span class="preview">@if (typingIn(c)) { <em>typing…</em> } @else {@if (isApp && myTick(c); as t) {<span class="tick" [class.read]="t === 'read'"><pc-icon [name]="t === 'pending' ? 'clock' : t === 'sent' ? 'check' : 'checks'" [size]="17" /></span>}{{ previewOf(c) }} }</span>
                  @if (isApp && c.mutedUntil) { <pc-icon name="mute" [size]="16" /> }
                  @if (c.unread > 0) { <span class="unread" [class.muted-badge]="!!c.mutedUntil">{{ c.unread > 99 ? '99+' : c.unread }}</span> }
                </span>
              </span>
            </a>
          } @empty {
            <div class="empty-list">
              <pc-icon name="chat" [size]="28" />
              <p><strong>{{ filter || only() !== 'all' ? 'Nothing here' : 'No chats yet' }}</strong></p>
              <p class="muted small">Use New chat to find a {{ store.activeBusiness()?.kind === 'distributor' ? 'chemist' : 'distributor' }} by name, GSTIN or mobile number.</p>
            </div>
          }
        </nav>
        @if (isApp && store.activeBusiness() && !showNew()) { <button class="fab" (click)="toggleNew()" aria-label="New chat"><pc-icon name="compose" [size]="26" /></button> }
      </aside>
      <section class="chat-pane"><router-outlet /></section>
    </div>
  `,
})
export class ChatsComponent implements OnInit, DoCheck {
  protected readonly hue = avatarHue;
  protected readonly initials = initials;
  protected readonly chats = inject(ChatStore);
  protected readonly store = inject(MeStore);
  private readonly router = inject(Router);
  protected readonly showNew = signal(false);
  protected readonly results = signal<BusinessCard[]>([]);
  protected readonly search$ = new Subject<string>();
  protected readonly hits = signal<SearchHit[] | null>(null);
  protected readonly notice = signal<string | null>(null);
  protected query = '';
  protected filter = '';
  private readonly filterSig = signal('');
  protected readonly isApp = !!native();
  protected readonly kinds = [{ key: 'all', label: 'All' }, { key: 'unread', label: 'Unread' }, { key: 'groups', label: 'Groups' }] as const;
  protected readonly only = signal<'all' | 'unread' | 'groups'>('all');
  protected readonly unreadChats = computed(() => this.chats.sortedChats().filter(c => c.unread > 0).length);
  /** Ticks in the list, when the last message is mine. */
  protected myTick(c: Chat) {
    const m = c.lastMessage;
    return m && !m.deleted && m.kind !== 'system' && m.senderUserId === this.chats.myUserId ? this.chats.tickFor(m, c) : null;
  }

  protected readonly visible = computed(() => {
    const f = this.filterSig().toLowerCase();
    const mine = this.store.activeBusiness()?.businessId;
    // Groups show under every business; business chats under the business you're working as.
    return this.chats.sortedChats().filter(c => (c.kind === 'group' || !mine || c.myBusinessId === mine) && (!f || c.title.toLowerCase().includes(f))
      && (this.only() === 'all' || (this.only() === 'unread' ? c.unread > 0 : c.kind === 'group')));
  });

  ngOnInit(): void {
    void this.chats.start();
    this.search$.pipe(
      debounceTime(300),
      switchMap(q => this.chats.directory(this.store.activeBusiness()!.businessId, q.trim())),
    ).subscribe({ next: r => this.results.set(r), error: () => this.results.set([]) });
  }

  protected toggleNew(): void { this.showNew.update(v => !v); this.results.set([]); this.query = ''; }

  protected async start(b: BusinessCard): Promise<void> {
    const chat = b.chatId ? { id: b.chatId } : await this.chats.startChat(this.store.activeBusiness()!.businessId, b.id);
    this.showNew.set(false);
    await this.router.navigate(['/chats', chat.id]);
  }

  protected searchMessages(): void {
    const q = this.filter.trim();
    if (q.length < 2) return;
    this.chats.search(q).subscribe({ next: h => this.hits.set(h), error: () => this.hits.set([]) });
  }

  protected async openHit(h: SearchHit): Promise<void> {
    await this.router.navigate(['/chats', h.message.chatId]);
    await this.chats.reveal(h.message.chatId, h.message.seq!);
  }

  protected async groupCreated(e: { chatId: string; skipped: string[] }): Promise<void> {
    if (e.skipped.length) this.notice.set(`${e.skipped.join(', ')} couldn't be added because of their privacy settings. Share an invite link from Group info.`);
    await this.router.navigate(['/chats', e.chatId]);
  }

  protected previewOf(c: Chat): string {
    const m = c.lastMessage;
    if (!m) return 'Say hello';
    const name = (id: string) => id === this.chats.myUserId ? 'You' : c.members.find(x => x.userId === id)?.displayName ?? 'Someone';
    const prefix = m.kind === 'system' ? '' : m.senderUserId === this.chats.myUserId ? (this.isApp ? '' : 'You: ') : c.kind === 'group' ? `${name(m.senderUserId)}: ` : '';
    return prefix + preview(m, name);
  }

  protected typingIn(c: Chat): boolean { return this.chats.typing().has(c.id); }

  protected when(iso?: string): string {
    if (!iso) return '';
    const d = new Date(iso);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }

  ngDoCheck(): void { if (this.filter !== this.filterSig()) this.filterSig.set(this.filter); }
}

@Component({
  selector: 'pc-chat-empty',
  standalone: true,
  imports: [IconComponent],
  template: `
    <div class="chat-empty">
      <div class="chat-empty-inner">
        <span class="chat-empty-mark"><pc-icon name="receipt" [size]="30" /></span>
        <h2>Pick a chat to get started</h2>
        <p class="muted">Messages, orders, invoices and payments with each partner stay together in one thread.</p>
      </div>
    </div>`,
})
export class ChatEmptyComponent {}
