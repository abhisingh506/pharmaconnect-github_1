import { Location } from '@angular/common';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { Api, MeStore } from '../core/api.service';
import { pendingConnect } from '../core/connect';
import { native } from '../core/native';
import { AuthService } from '../core/auth.service';
import { ChatStore } from '../core/chat/chat.store';
import { StatusStore } from '../core/status.store';
import { CallStore } from '../core/call.store';
import { CallOverlayComponent } from './call/call-overlay.component';
import { roleLabel } from '../core/models';
import { IconComponent, avatarHue, initials } from '../shared/icon.component';

@Component({
  selector: 'pc-shell',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, IconComponent, CallOverlayComponent],
  template: `
    @if (isApp) {
      <!-- Phone app: bottom tabs on the main screens, a back arrow everywhere else. -->
      <div class="app-shell" [class.with-tabs]="tab()">
        @if (bar()) {
          <header class="appbar">
            @if (!tab()) { <button type="button" class="icon-btn" (click)="back()" aria-label="Back"><pc-icon name="arrowLeft" [size]="24" /></button> }
            <h1>{{ title() }}</h1>
          </header>
        }
        <main class="content"><router-outlet /></main>
        @if (tab()) {
          <nav class="tabbar" aria-label="Main">
            @for (t of tabs(); track t.path) {
              <a [routerLink]="t.path" [class.on]="tab() === t.path" [attr.aria-current]="tab() === t.path ? 'page' : null">
                <span class="tab-icon"><pc-icon [name]="t.icon" [size]="24" />
                  @if (t.path === '/chats' && chats.totalUnread() > 0) { <b>{{ chats.totalUnread() > 99 ? '99+' : chats.totalUnread() }}</b> }
                  @if (t.path === '/status' && status.unseen() > 0) { <i title="New updates"></i> }</span>
                {{ t.label }}
              </a>
            }
          </nav>
        }
        <pc-call-overlay />
      </div>
    } @else {
    <div class="shell" [class.drawer-open]="drawer()" [class.collapsed]="collapsed()">
      <header class="topbar">
        <button type="button" class="icon-btn" (click)="drawer.set(true)" aria-label="Open menu"><pc-icon name="menu" /></button>
        <a routerLink="/" class="brand"><span class="brand-mark" aria-hidden="true"></span>PharmaConnect</a>
        <a routerLink="/chats" class="icon-btn topbar-chats" aria-label="Chats">
          <pc-icon name="chat" />@if (chats.totalUnread() > 0) { <span class="unread">{{ chats.totalUnread() }}</span> }
        </a>
      </header>
      <div class="scrim" (click)="drawer.set(false)" aria-hidden="true"></div>

      <nav class="rail" aria-label="Main">
        <div class="rail-top">
          <a routerLink="/" class="brand" title="PharmaConnect"><span class="brand-mark" aria-hidden="true"></span>PharmaConnect</a>
          <button type="button" class="icon-btn rail-close" (click)="drawer.set(false)" aria-label="Close menu"><pc-icon name="close" /></button>
          <button type="button" class="icon-btn rail-toggle" (click)="toggleRail()"
                  [attr.aria-label]="collapsed() ? 'Expand menu' : 'Collapse menu'" [title]="collapsed() ? 'Expand menu' : 'Collapse menu'"
                  [attr.aria-expanded]="!collapsed()"><pc-icon [name]="collapsed() ? 'chevronRight' : 'chevronLeft'" [size]="18" /></button>
        </div>

        @if (store.activeBusiness(); as b) {
          <div class="biz-switch">
            <span class="avatar sq" [style.--hue]="hue(b.businessName)" aria-hidden="true">{{ initials(b.businessName) }}</span>
            <span class="biz-switch-text">
              <strong>{{ b.businessName }}</strong>
              <span>{{ b.kind === 'distributor' ? 'Distributor' : 'Chemist' }}, {{ roleLabel(b.role) }}
                @if (b.verificationStatus === 'verified') { <span class="verified-dot" title="Licence verified"><pc-icon name="check" [size]="12" /></span> }</span>
            </span>
            @if (store.me()!.memberships.length > 1) {
              <select class="biz-switch-select" aria-label="Switch business"
                      [value]="b.businessId" (change)="store.selectedBusinessId.set($any($event.target).value)">
                @for (m of store.me()!.memberships; track m.businessId) { <option [value]="m.businessId">{{ m.businessName }}</option> }
              </select>
            }
          </div>
        }

        <div class="nav-group">
          <a routerLink="/" routerLinkActive="on" title="Home" [routerLinkActiveOptions]="{ exact: true }"><pc-icon name="home" />Home</a>
          <a routerLink="/chats" routerLinkActive="on" title="Chats"><pc-icon name="chat" />Chats
            @if (chats.totalUnread() > 0) { <span class="unread">{{ chats.totalUnread() }}</span> }</a>
          @if (store.activeBusiness()?.kind === 'retailer') {
            <a routerLink="/catalog" routerLinkActive="on" title="Catalog"><pc-icon name="box" />Catalog</a>
            <a routerLink="/add-distributor" routerLinkActive="on" title="Add a distributor"><pc-icon name="camera" />Add a distributor</a>
          }
          @if (store.activeBusiness()) {
            <a routerLink="/status" routerLinkActive="on" title="Status"><pc-icon name="status" />Status
              @if (status.unseen() > 0) { <span class="unread dot-new" title="New updates from partners">{{ status.unseen() }}</span> }</a>
          }
          @if (store.activeBusiness(); as b) {
            <a routerLink="/outstanding" routerLinkActive="on" title="Payments"><pc-icon name="rupee" />{{ b.kind === 'distributor' ? 'Payments' : 'Payments due' }}</a>
            <a routerLink="/account-book" routerLinkActive="on" title="Ledger and bills"><pc-icon name="book" />Ledger and bills</a>
            <a routerLink="/expiry" routerLinkActive="on" title="Batch expiry"><pc-icon name="calendar" />Batch expiry</a>
            @if (b.role === 'owner' || b.role === 'admin' || b.role === 'salesman') {
              <a routerLink="/broadcasts" routerLinkActive="on" title="Broadcasts"><pc-icon name="megaphone" />Broadcasts</a>
            }
          }
          <a routerLink="/starred" routerLinkActive="on" title="Starred"><pc-icon name="star" />Starred</a>
        </div>

        @if (store.activeBusiness(); as b) {
          <p class="nav-label">Business</p>
          <div class="nav-group">
            <a [routerLink]="['/business', b.businessId]" routerLinkActive="on" title="Business profile" [routerLinkActiveOptions]="{ exact: true }"><pc-icon name="building" />Business profile</a>
            @if (b.role === 'owner' || b.role === 'admin') {
              <a [routerLink]="['/business', b.businessId, 'team']" routerLinkActive="on" title="Team"><pc-icon name="users" />Team</a>
            }
            @if (b.kind === 'distributor') {
              <a routerLink="/bill-qr" routerLinkActive="on" title="Bill QR"><pc-icon name="receipt" />Bill QR</a>
            }
            @if (b.kind === 'distributor' && (b.role === 'owner' || b.role === 'admin')) {
              <a routerLink="/pricing" routerLinkActive="on" title="Retailer prices"><pc-icon name="tag" />Retailer prices</a>
              <a routerLink="/erp" routerLinkActive="on" title="Marg ERP"><pc-icon name="plug" />Marg ERP</a>
            }
          </div>
        }

        @if (store.me()?.platformRole === 'admin') {
          <p class="nav-label">Platform admin</p>
          <div class="nav-group">
            <a routerLink="/admin" routerLinkActive="on" title="Overview" [routerLinkActiveOptions]="{ exact: true }"><pc-icon name="chart" />Overview</a>
            <a routerLink="/admin/verifications" routerLinkActive="on" title="Licence reviews"><pc-icon name="clipboard" />Licence reviews</a>
            <a routerLink="/admin/businesses" routerLinkActive="on" title="Businesses"><pc-icon name="building" />Businesses</a>
            <a routerLink="/admin/reports" routerLinkActive="on" title="Reports"><pc-icon name="flag" />Reports</a>
          </div>
        }

        <p class="nav-label">Account</p>
        <div class="nav-group">
          <a routerLink="/settings/profile" routerLinkActive="on" title="Profile"><pc-icon name="user" />Profile</a>
          <a routerLink="/settings/privacy" routerLinkActive="on" title="Privacy"><pc-icon name="lock" />Privacy</a>
          <a routerLink="/settings/safety" routerLinkActive="on" title="Blocked and reports"><pc-icon name="shield" />Blocked and reports</a>
          <a routerLink="/settings/devices" routerLinkActive="on" title="Linked devices"><pc-icon name="devices" />Linked devices</a>
          <a routerLink="/settings/account" routerLinkActive="on" title="Account"><pc-icon name="settings" />Account</a>
          <a routerLink="/business/new" routerLinkActive="on" title="Register a business"><pc-icon name="plus" />Register a business</a>
        </div>

        @if (store.me(); as me) {
          <div class="me-chip">
            <span class="avatar" [style.--hue]="hue(me.displayName ?? me.phone)" aria-hidden="true">
              @if (me.avatarUrl) { <img [src]="me.avatarUrl" alt="" /> } @else { {{ initials(me.displayName ?? '') }} }
            </span>
            <span class="me-chip-text"><strong>{{ me.displayName ?? 'Your profile' }}</strong><span>{{ me.phone }}</span></span>
            <button type="button" class="icon-btn" (click)="logout()" aria-label="Log out" title="Log out"><pc-icon name="logout" [size]="18" /></button>
          </div>
        }
      </nav>
      <main class="content"><router-outlet /></main>
      <pc-call-overlay />
    </div>
    }
  `,
})
export class ShellComponent implements OnInit {
  protected readonly store = inject(MeStore);
  protected readonly auth = inject(AuthService);
  protected readonly chats = inject(ChatStore);
  protected readonly status = inject(StatusStore);
  private readonly calls = inject(CallStore);
  protected readonly drawer = signal(false);
  /** Icon-only menu. The person's choice is remembered on this device; without one, small laptops start collapsed. */
  protected readonly collapsed = signal(readCollapsed());
  protected readonly roleLabel = roleLabel;
  protected readonly initials = initials;
  protected readonly hue = avatarHue;

  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  // ---------- phone app ----------
  protected readonly isApp = !!native();
  private readonly path = signal(cleanPath(this.router.url));
  protected readonly title = signal('');
  private moves = 0;
  protected readonly tabs = computed(() => {
    const kind = this.store.activeBusiness()?.kind;
    return [
      { path: '/chats', icon: 'chat', label: 'Chats' },
      ...(kind ? [{ path: '/status', icon: 'status', label: 'Updates' }] : []),
      ...(kind === 'retailer' ? [{ path: '/catalog', icon: 'box', label: 'Order' }] : kind ? [{ path: '/', icon: 'clipboard', label: 'Today' }] : []),
      ...(kind ? [{ path: '/outstanding', icon: 'rupee', label: 'Payments' }] : []),
      { path: '/more', icon: 'grid', label: 'More' },
    ];
  });
  /** The tab that is open, or null on a screen opened from one. */
  protected readonly tab = computed(() => this.tabs().find(t => t.path === this.path())?.path ?? null);
  /** Chats and a conversation draw their own top bar. */
  protected readonly bar = computed(() => !this.path().startsWith('/chats'));

  protected back(): void { if (this.moves > 1) this.location.back(); else void this.router.navigateByUrl('/more'); }

  private moved(): void {
    this.path.set(cleanPath(this.router.url));
    let r = this.router.routerState.snapshot.root;
    while (r.firstChild) r = r.firstChild;
    this.title.set(this.path() === '/' && this.store.activeBusiness()?.kind === 'distributor' ? 'Today' : TITLES[this.path()] ?? r.title ?? 'PharmaConnect');
    document.querySelector('.app-shell > .content')?.scrollTo(0, 0);
  }

  constructor() {
    this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => { this.drawer.set(false); this.moves++; this.moved(); });
    // Someone who scanned a bill QR, then signed in and added their store, goes back to finish connecting.
    effect(() => {
      const me = this.store.me();
      const waiting = me && !me.needsProfile && me.memberships.some(m => m.kind === 'retailer') ? pendingConnect() : null;
      if (waiting) untracked(() => setTimeout(() => void this.router.navigate(['/d', waiting.code], { queryParams: waiting.party ? { p: waiting.party } : {} })));
    });
  }

  async ngOnInit(): Promise<void> {
    if (!this.store.me()) await this.store.load();
    if (this.isApp) this.moved();
    this.calls.init();
    void native()?.startPush(token => this.api.savePushToken(token).subscribe({ error: () => { /* sent again next start */ } }));
    void this.chats.start(); // connect once for the whole session so unread counts stay live
  }

  protected toggleRail(): void {
    const next = !this.collapsed();
    this.collapsed.set(next);
    try { localStorage.setItem(RAIL_KEY, next ? '1' : '0'); } catch { /* storage blocked: still works for this visit */ }
  }

  protected async logout(): Promise<void> {
    await this.chats.stop();
    this.auth.logout();
  }
}

/** Shorter names than the website's page titles. */
const TITLES: Record<string, string> = { '/': 'Dashboard', '/status': 'Updates', '/catalog': 'Order medicines', '/business/new': 'Add a business' };
function cleanPath(url: string): string { return url.split(/[?#]/)[0] || '/'; }

const RAIL_KEY = 'pc.rail.collapsed';
function readCollapsed(): boolean {
  try {
    const saved = localStorage.getItem(RAIL_KEY);
    if (saved !== null) return saved === '1';
  } catch { /* storage blocked */ }
  return window.innerWidth <= 1280;
}
