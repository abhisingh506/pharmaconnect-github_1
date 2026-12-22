import { Component, OnDestroy, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subject, debounceTime } from 'rxjs';
import { MeStore } from '../../core/api.service';
import { CatalogApi, PricingItem, PricingRetailer, money, stockLevel } from '../../core/catalog.api';
import { problemMessage } from '../../core/models';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';

/** One editable row: what the distributor is typing, before it is saved. */
interface Edit { rate: number | null; discount: number | null; validTo: string | null; }

@Component({
  selector: 'pc-pricing',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, DatePipe],
  template: `
    <div class="catalog-layout pricing-layout">
      <aside class="catalog-dists" aria-label="Retailers">
        <header class="chat-list-head"><h1>Retailer prices</h1></header>
        <span class="search-field list-search"><pc-icon name="search" [size]="16" />
          <input class="chat-filter" [(ngModel)]="who" placeholder="Find a chemist" aria-label="Find a chemist" /></span>
        @for (r of visibleRetailers(); track r.retailerId) {
          <button type="button" class="dist-row" [class.on]="current()?.retailerId === r.retailerId" (click)="select(r)">
            <span class="avatar sq" [style.--hue]="hue(r.name)" aria-hidden="true">{{ initials(r.name) }}</span>
            <span class="dist-text">
              <strong>{{ r.name }}</strong>
              <span>{{ summary(r) }}</span>
            </span>
          </button>
        } @empty {
          @if (loaded()) { <p class="empty-list muted small">No chemists yet. Retailers appear here once you trade with them.</p> }
        }
      </aside>

      <section class="catalog-main">
        @if (current(); as r) {
          <header class="catalog-head">
            <div>
              <h2>{{ r.name }}</h2>
              <p class="muted small">Prices only {{ r.name }} sees. Other chemists keep their own rates.</p>
            </div>
            @if (r.chatId) { <a class="btn sm" [routerLink]="['/chats', r.chatId]"><pc-icon name="chat" [size]="16" />Chat</a> }
          </header>

          <div class="rule-card">
            <div class="rule-text">
              <strong>Discount on everything</strong>
              <span class="muted small">Applies to every item unless you set a special rate below. 0 means your standard PTR.</span>
            </div>
            <span class="pct-field"><input type="number" min="0" max="90" step="0.5" [(ngModel)]="ruleDiscount" aria-label="Discount percent" /><span>%</span></span>
            <input class="rule-note" [(ngModel)]="ruleNote" placeholder="Note for your team (optional)" aria-label="Note" maxlength="200" />
            <button class="btn primary sm" [disabled]="savingRule()" (click)="saveRule()">{{ savingRule() ? 'Saving…' : 'Save' }}</button>
          </div>

          <div class="catalog-tools">
            <span class="search-field"><pc-icon name="search" [size]="16" />
              <input class="chat-filter" [(ngModel)]="q" (ngModelChange)="q$.next($event)" placeholder="Search your items" aria-label="Search items" /></span>
            <button type="button" class="chip" [class.on]="specialOnly()" (click)="specialOnly.set(!specialOnly()); reload()">Only special prices</button>
          </div>

          <div class="resp-table price-table">
            <div class="rt-head"><span>Item</span><span class="num">PTR</span><span class="num">They pay</span><span></span></div>
            @for (it of items(); track it.itemCode) {
              @let e = edit(it);
              <div class="rt-row" [class.has-special]="it.specialRate != null || it.itemDiscountPct != null" [class.editing]="open() === it.itemCode">
                <span class="item-cell">
                  <strong>{{ it.name }}</strong>
                  <span class="muted small">{{ it.pack }}@if (it.company) {, {{ it.company }}}. MRP {{ money(it.mrp) }}. {{ stock(it.stock).text }}</span>
                  @if (it.source === 'marg') { <span class="tag">From Marg</span> }
                </span>
                <span class="num" data-label="PTR">{{ money(it.ptr) }}</span>
                <span class="num they-pay" data-label="They pay">
                  <strong>{{ money(theyPay(it)) }}</strong>
                  <span class="small muted">{{ payBasis(it) }}@if (e.validTo) {, till {{ e.validTo | date: 'd MMM y' }}}</span>
                </span>
                <span class="rt-actions">
                  @if (open() !== it.itemCode) {
                    <button class="btn sm" (click)="open.set(it.itemCode)">{{ it.specialRate != null || it.itemDiscountPct != null ? 'Change' : 'Set price' }}</button>
                  }
                </span>
                @if (open() === it.itemCode) {
                  <div class="price-editor">
                    <label><span>Special rate (₹)</span>
                      <input type="number" min="0" step="0.01" class="price-in" [ngModel]="e.rate" (ngModelChange)="setEdit(it, { rate: $event === '' ? null : $event, discount: null })" /></label>
                    <span class="or">or</span>
                    <label><span>% off PTR</span>
                      <input type="number" min="0" max="90" step="0.5" class="pct-in" [ngModel]="e.discount" (ngModelChange)="setEdit(it, { discount: $event === '' ? null : $event, rate: null })" /></label>
                    <label><span>Valid till (optional)</span>
                      <input type="date" class="date-in" [ngModel]="e.validTo" (ngModelChange)="setEdit(it, { validTo: $event || null })" /></label>
                    <span class="editor-actions">
                      <button class="btn primary sm" [disabled]="savingCode() === it.itemCode || !dirty(it)" (click)="saveItem(it)">Save</button>
                      @if (it.specialRate != null || it.itemDiscountPct != null) {
                        <button class="btn sm" [disabled]="savingCode() === it.itemCode" (click)="clearItem(it)">Remove special price</button>
                      }
                      <button class="btn sm" (click)="cancelEdit(it)">Cancel</button>
                    </span>
                  </div>
                }
              </div>
            } @empty {
              <div class="rt-empty"><span class="muted">@if (specialOnly()) { No special prices for {{ r.name }} yet. } @else { No items match. Items come from your Marg sync. }</span></div>
            }
          </div>
          @if (items().length < total()) { <button class="btn load-more" (click)="more()" [disabled]="loading()">Show more</button> }
        } @else if (loaded()) {
          <div class="chat-empty"><div class="chat-empty-inner">
            <span class="chat-empty-mark"><pc-icon name="tag" [size]="30" /></span>
            <h2>Set prices per chemist</h2>
            <p class="muted">Give a regular buyer a discount on everything, or a special rate on chosen items. Marg's party-wise rates sync here too.</p>
          </div></div>
        }
      </section>
      @if (toast()) { <div class="page-toast" role="status">{{ toast() }}</div> }
    </div>
  `,
})
export class PricingComponent implements OnDestroy {
  private readonly api = inject(CatalogApi);
  private readonly me = inject(MeStore);
  protected readonly money = money;
  protected readonly stock = stockLevel;
  protected readonly hue = avatarHue;
  protected readonly initials = initials;

  protected readonly retailers = signal<PricingRetailer[]>([]);
  protected readonly loaded = signal(false);
  protected readonly current = signal<PricingRetailer | null>(null);
  protected readonly items = signal<PricingItem[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly loading = signal(false);
  protected readonly specialOnly = signal(false);
  protected readonly savingRule = signal(false);
  protected readonly savingCode = signal<string | null>(null);
  protected readonly toast = signal<string | null>(null);
  protected readonly edits = signal<Record<string, Edit>>({});
  /** The one row being edited, so the table stays readable at any width. */
  protected readonly open = signal<string | null>(null);
  protected who = '';
  protected q = '';
  protected ruleDiscount = 0;
  protected ruleNote = '';
  protected readonly q$ = new Subject<string>();
  protected visibleRetailers(): PricingRetailer[] {
    const w = this.who.trim().toLowerCase();
    return w ? this.retailers().filter(r => r.name.toLowerCase().includes(w)) : this.retailers();
  }

  constructor() {
    this.q$.pipe(debounceTime(300)).subscribe(() => void this.reload());
    effect(() => {
      const b = this.me.activeBusiness();
      untracked(() => { if (b) void this.loadRetailers(); });
    });
  }
  ngOnDestroy(): void { this.q$.complete(); }

  private get businessId(): string { return this.me.activeBusiness()?.businessId ?? ''; }

  private async loadRetailers(keep?: string): Promise<void> {
    try {
      const list = await this.api.pricingRetailers(this.businessId);
      this.retailers.set(list);
      const pick = list.find(r => r.retailerId === (keep ?? this.current()?.retailerId)) ?? (keep ? null : list[0] ?? null);
      if (pick && pick.retailerId !== this.current()?.retailerId) await this.select(pick);
      else if (pick) this.current.set(pick);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.loaded.set(true); }
  }

  protected summary(r: PricingRetailer): string {
    const parts: string[] = [];
    if (r.discountPct > 0) parts.push(`${r.discountPct}% off everything`);
    if (r.specialItems > 0) parts.push(`${r.specialItems} special price${r.specialItems === 1 ? '' : 's'}`);
    return parts.length ? parts.join(', ') : 'Standard rates';
  }

  protected async select(r: PricingRetailer): Promise<void> {
    this.current.set(r);
    this.ruleDiscount = r.discountPct;
    this.ruleNote = r.note ?? '';
    this.edits.set({});
    await this.reload();
  }

  protected async reload(): Promise<void> {
    const r = this.current();
    if (!r) return;
    this.loading.set(true);
    try {
      const pg = await this.api.pricingItems(this.businessId, r.retailerId, { q: this.q.trim() || undefined, special: this.specialOnly(), page: 1 });
      this.items.set(pg.items);
      this.total.set(pg.total);
      this.page.set(1);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.loading.set(false); }
  }

  protected async more(): Promise<void> {
    const r = this.current();
    if (!r) return;
    this.loading.set(true);
    try {
      const next = this.page() + 1;
      const pg = await this.api.pricingItems(this.businessId, r.retailerId, { q: this.q.trim() || undefined, special: this.specialOnly(), page: next });
      this.items.update(list => [...list, ...pg.items]);
      this.page.set(next);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.loading.set(false); }
  }

  // ---------------- editing ----------------
  protected edit(it: PricingItem): Edit {
    return this.edits()[it.itemCode] ?? { rate: it.specialRate ?? null, discount: it.itemDiscountPct ?? null, validTo: it.validTo ?? null };
  }
  protected setEdit(it: PricingItem, change: Partial<Edit>): void {
    const cur = this.edit(it);
    const next: Edit = { ...cur, ...change };
    if (next.rate != null) next.rate = Number(next.rate);
    if (next.discount != null) next.discount = Number(next.discount);
    this.edits.update(m => ({ ...m, [it.itemCode]: next }));
  }
  protected dirty(it: PricingItem): boolean {
    const e = this.edits()[it.itemCode];
    if (!e) return false;
    return (e.rate ?? null) !== (it.specialRate ?? null) || (e.discount ?? null) !== (it.itemDiscountPct ?? null) || (e.validTo ?? null) !== (it.validTo ?? null);
  }

  /** Live preview of what the chemist pays, using the same order of rules as the server. */
  protected theyPay(it: PricingItem): number | null {
    const e = this.edit(it);
    if (e.rate && e.rate > 0) return e.rate;
    if (it.ptr == null) return null;
    if (e.discount && e.discount > 0) return round(it.ptr * (100 - e.discount) / 100);
    if (this.ruleDiscount > 0) return round(it.ptr * (100 - this.ruleDiscount) / 100);
    return it.ptr;
  }
  protected payBasis(it: PricingItem): string {
    const e = this.edit(it);
    if (e.rate && e.rate > 0) return 'special rate';
    if (e.discount && e.discount > 0) return `${e.discount}% off this item`;
    if (this.ruleDiscount > 0) return `${this.ruleDiscount}% off everything`;
    return 'standard PTR';
  }

  protected cancelEdit(it: PricingItem): void {
    this.edits.update(m => { const n = { ...m }; delete n[it.itemCode]; return n; });
    this.open.set(null);
  }

  protected async saveItem(it: PricingItem): Promise<void> {
    const r = this.current();
    if (!r) return;
    const e = this.edit(it);
    this.savingCode.set(it.itemCode);
    try {
      await this.api.setItemPrice(this.businessId, {
        retailerId: r.retailerId, itemCode: it.itemCode,
        rate: e.rate && e.rate > 0 ? e.rate : null, discountPct: e.discount && e.discount > 0 ? e.discount : null, validTo: e.validTo,
      });
      this.items.update(list => list.map(x => x.itemCode !== it.itemCode ? x : {
        ...x, specialRate: e.rate && e.rate > 0 ? e.rate : undefined, itemDiscountPct: e.discount && e.discount > 0 ? e.discount : undefined,
        validTo: e.validTo ?? undefined, source: 'manual',
      }));
      this.edits.update(m => { const n = { ...m }; delete n[it.itemCode]; return n; });
      this.open.set(null);
      this.flash(`Saved. ${r.name} now pays ${money(this.theyPay(it))} for ${it.name}.`);
      void this.loadRetailers(r.retailerId);
    } catch (err) { this.flash(problemMessage(err)); } finally { this.savingCode.set(null); }
  }

  protected async clearItem(it: PricingItem): Promise<void> {
    const r = this.current();
    if (!r) return;
    this.savingCode.set(it.itemCode);
    try {
      await this.api.clearItemPrice(this.businessId, r.retailerId, it.itemCode);
      this.items.update(list => list.map(x => x.itemCode !== it.itemCode ? x : { ...x, specialRate: undefined, itemDiscountPct: undefined, validTo: undefined, source: undefined }));
      this.edits.update(m => { const n = { ...m }; delete n[it.itemCode]; return n; });
      this.open.set(null);
      this.flash(`${it.name} is back to ${this.ruleDiscount > 0 ? 'the general discount' : 'your standard rate'} for ${r.name}.`);
      void this.loadRetailers(r.retailerId);
    } catch (err) { this.flash(problemMessage(err)); } finally { this.savingCode.set(null); }
  }

  protected async saveRule(): Promise<void> {
    const r = this.current();
    if (!r) return;
    const pct = Math.max(0, Math.min(90, Number(this.ruleDiscount) || 0));
    this.savingRule.set(true);
    try {
      await this.api.setPartyDiscount(this.businessId, r.retailerId, pct, this.ruleNote.trim() || undefined);
      this.ruleDiscount = pct;
      this.flash(pct > 0 ? `${r.name} now gets ${pct}% off every item without a special rate.` : `${r.name} is back on your standard rates.`);
      await this.loadRetailers(r.retailerId);
    } catch (err) { this.flash(problemMessage(err)); } finally { this.savingRule.set(false); }
  }

  private flash(text: string): void {
    this.toast.set(text);
    setTimeout(() => { if (this.toast() === text) this.toast.set(null); }, 4000);
  }
}

function round(n: number): number { return Math.round(n * 100) / 100; }
