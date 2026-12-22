import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MeStore } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ChatStore } from '../../core/chat/chat.store';
import { roleLabel } from '../../core/models';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';

interface Item { icon: string; title: string; text: string; link: string; tone?: string; }

/** Phone app: everything that isn't on a tab, in one list. */
@Component({
  selector: 'pc-more',
  standalone: true,
  imports: [RouterLink, IconComponent],
  template: `
    <section class="more">
      @if (store.me(); as me) {
        <a class="more-me" routerLink="/settings/profile">
          <span class="avatar" [style.--hue]="hue(me.displayName ?? me.phone)" aria-hidden="true">@if (me.avatarUrl) { <img [src]="me.avatarUrl" alt="" /> } @else { {{ initials(me.displayName ?? '') }} }</span>
          <span class="more-text"><strong>{{ me.displayName ?? 'Add your name' }}</strong><span>{{ me.phone }}</span></span>
          <pc-icon name="chevronRight" [size]="20" />
        </a>
      }

      @if (store.activeBusiness(); as b) {
        <div class="more-biz">
          <span class="more-label">Working as</span>
          @for (m of store.me()!.memberships; track m.businessId) {
            <button type="button" class="more-row" [class.on]="m.businessId === b.businessId" (click)="store.selectedBusinessId.set(m.businessId)" [attr.aria-pressed]="m.businessId === b.businessId">
              <span class="avatar sq" [style.--hue]="hue(m.businessName)" aria-hidden="true">{{ initials(m.businessName) }}</span>
              <span class="more-text"><strong>{{ m.businessName }}</strong><span>{{ m.kind === 'distributor' ? 'Distributor' : 'Chemist' }}, {{ role(m.role) }}{{ m.verificationStatus === 'verified' ? ', verified' : ', licence not verified yet' }}</span></span>
              @if (m.businessId === b.businessId) { <span class="more-check"><pc-icon name="check" [size]="16" /></span> }
            </button>
          }
        </div>
      }

      @for (g of groups(); track g.label) {
        <div class="more-group">
          <span class="more-label">{{ g.label }}</span>
          @for (i of g.items; track i.link) {
            <a class="more-row" [routerLink]="i.link">
              <span class="more-icon" [attr.data-tone]="i.tone"><pc-icon [name]="i.icon" [size]="22" /></span>
              <span class="more-text"><strong>{{ i.title }}</strong><span>{{ i.text }}</span></span>
            </a>
          }
        </div>
      }

      @if (asking()) {
        <div class="more-out"><p>Log out of PharmaConnect on this phone?</p>
          <button class="btn danger" (click)="logout()">Log out</button> <button class="btn" (click)="asking.set(false)">Stay</button></div>
      } @else {
        <button type="button" class="more-row danger" (click)="asking.set(true)"><span class="more-icon" data-tone="red"><pc-icon name="logout" [size]="22" /></span><span class="more-text"><strong>Log out</strong></span></button>
      }
    </section>
  `,
})
export class MoreComponent {
  protected readonly store = inject(MeStore);
  private readonly auth = inject(AuthService);
  private readonly chats = inject(ChatStore);
  protected readonly hue = avatarHue;
  protected readonly initials = initials;
  protected readonly role = roleLabel;
  protected readonly asking = signal(false);

  protected readonly groups = computed(() => {
    const b = this.store.activeBusiness();
    const manager = b?.role === 'owner' || b?.role === 'admin';
    const list: { label: string; items: Item[] }[] = [];
    if (b?.kind === 'retailer') list.push({ label: 'Your shop', items: [
      { icon: 'home', title: 'Dashboard', text: 'Dues, orders on the way, what to reorder', link: '/' },
      { icon: 'book', title: 'Ledger and bills', text: 'Statement, bill copies, receipts', link: '/account-book', tone: 'blue' },
      { icon: 'calendar', title: 'Batch expiry', text: 'What is expiring, and returns', link: '/expiry', tone: 'amber' },
      { icon: 'qr', title: 'Add a distributor', text: 'Scan the QR on their bill', link: '/add-distributor', tone: 'plum' },
    ] });
    if (b?.kind === 'distributor') list.push({ label: 'Your business', items: [
      { icon: 'book', title: 'Ledger and bills', text: "Every chemist's account", link: '/account-book', tone: 'blue' },
      { icon: 'calendar', title: 'Batch expiry', text: 'Batches you sold that expire soon', link: '/expiry', tone: 'amber' },
      { icon: 'qr', title: 'Bill QR', text: 'Bring your chemists to the app', link: '/bill-qr', tone: 'plum' },
      ...(manager ? [{ icon: 'tag', title: 'Retailer prices', text: 'Special rates and discounts', link: '/pricing' },
        { icon: 'plug', title: 'Marg ERP', text: 'Connection and sync', link: '/erp', tone: 'blue' }] : []),
    ] });
    if (b) list.push({ label: 'Tools', items: [
      ...(manager || b.role === 'salesman' ? [{ icon: 'megaphone', title: 'Broadcasts', text: 'One message to many partners', link: '/broadcasts' }] : []),
      { icon: 'star', title: 'Starred messages', text: 'Messages you saved', link: '/starred', tone: 'amber' },
      { icon: 'building', title: 'Business profile', text: 'GSTIN, drug licence, address', link: `/business/${b.businessId}`, tone: 'blue' },
      ...(manager ? [{ icon: 'users', title: 'Team', text: 'Staff and what they can do', link: `/business/${b.businessId}/team`, tone: 'plum' }] : []),
    ] });
    if (this.store.me()?.platformRole === 'admin') list.push({ label: 'Platform admin', items: [
      { icon: 'chart', title: 'Overview', text: 'Activity across PharmaConnect', link: '/admin' },
      { icon: 'clipboard', title: 'Licence reviews', text: 'Businesses waiting to be verified', link: '/admin/verifications' },
      { icon: 'building', title: 'Businesses', text: 'All registered businesses', link: '/admin/businesses' },
      { icon: 'flag', title: 'Reports', text: 'Reported chats and businesses', link: '/admin/reports' },
    ] });
    list.push({ label: 'Settings', items: [
      { icon: 'lock', title: 'Privacy', text: 'Last seen, read receipts, groups', link: '/settings/privacy' },
      { icon: 'devices', title: 'Linked devices', text: 'Use PharmaConnect on a computer', link: '/settings/devices', tone: 'blue' },
      { icon: 'shield', title: 'Blocked and reports', text: 'Businesses you blocked', link: '/settings/safety', tone: 'plum' },
      { icon: 'settings', title: 'Account', text: 'Change number, your data, delete', link: '/settings/account', tone: 'slate' },
      { icon: 'plus', title: b ? 'Add another business' : 'Register a business', text: 'A medical store or a distributor', link: '/business/new' },
    ] });
    return list;
  });

  protected async logout(): Promise<void> { await this.chats.stop(); this.auth.logout(); }
}
