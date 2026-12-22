import { DatePipe } from '@angular/common';
import { Component, ElementRef, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MeStore } from '../../core/api.service';
import { rupees } from '../../core/chat/chat.models';
import { BatchExpiry, BatchRow, ExpiryApi, ReturnResult, ReturnSummary } from '../../core/expiry.api';
import { problemMessage } from '../../core/models';
import { csvText, day, downloadText, esc, printDoc } from '../../core/print-doc';
import { IconComponent } from '../../shared/icon.component';

type Zone = 'expired' | 'd30' | 'd90' | 'd180';
type View = 'todo' | 'returned' | 'cleared';
const ZONES: { key: Zone; label: string; hint: string }[] = [
  { key: 'expired', label: 'Expired', hint: 'Take off the shelf now' },
  { key: 'd30', label: 'Within 30 days', hint: 'Return or sell first' },
  { key: 'd90', label: '31 to 90 days', hint: 'Plan the return' },
  { key: 'd180', label: '91 to 180 days', hint: 'Keep in front' },
];
const RETURN_STATUS: Record<string, string | undefined> = { raised: 'Waiting for distributor', accepted: 'Accepted', settled: 'Settled', rejected: 'Rejected' };

/**
 * Batch expiry. Four value tiles answer "how much money is at risk, and when"; the list below runs month by month. A chemist counts
 * the shelf, ticks batches and raises returns in one go. A distributor sees the same view of batches sold to chemists.
 */
@Component({
  selector: 'pc-expiry',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, IconComponent],
  template: `
    <section class="page wide expiry-page">
      <header class="home-head">
        <div><h1>Batch expiry</h1>
          <p class="muted">{{ distributor() ? 'Batches you sold that are close to expiry, so returns never surprise you.' : 'What is expiring on your shelf, read from your bills. Count it, then return it in one go.' }}</p></div>
        @if (rows().length) {
          <span class="row-actions"><button class="btn sm" (click)="print()">Print {{ distributor() ? 'list' : 'shelf list' }}</button><button class="btn sm" (click)="excel()">Download for Excel</button></span>
        }
      </header>
      @if (error()) { <p class="status error" role="alert">{{ error() }} <button class="link" (click)="reload()">Try again</button></p> }

      @if (data(); as d) {
        <div class="ex-zones" role="group" aria-label="Filter by expiry">
          @for (z of zones(); track z.key) {
            <button type="button" class="ex-zone" [attr.data-zone]="z.key" [class.on]="zone() === z.key" [attr.aria-pressed]="zone() === z.key" (click)="pickZone(z.key)">
              <span class="ex-zone-label">{{ z.label }}</span>
              <strong>{{ money(z.value) }}</strong>
              <span class="small">{{ z.count }} batch{{ z.count === 1 ? '' : 'es' }}@if (z.count && !distributor()) {. {{ z.hint }}}</span>
            </button>
          }
        </div>

        <nav class="tabs" role="tablist" aria-label="Batch expiry">
          <button type="button" role="tab" [class.on]="tab() === 'batches'" [attr.aria-selected]="tab() === 'batches'" (click)="go('batches')">Batches</button>
          <button type="button" role="tab" [class.on]="tab() === 'returns'" [attr.aria-selected]="tab() === 'returns'" (click)="go('returns')">Returns and claims
            @if (openReturns(); as n) { <span class="unread muted-badge">{{ n }}</span> }</button>
        </nav>

        @if (tab() === 'batches') {
          <div class="shop-tools">
            <span class="search-field big"><pc-icon name="search" [size]="18" />
              <input class="chat-filter" [ngModel]="q()" (ngModelChange)="q.set($event)" placeholder="Search medicine, batch or bill" aria-label="Search batches" /></span>
            @if (partners().length > 1) {
              <select [ngModel]="partner()" (ngModelChange)="partner.set($event)" [attr.aria-label]="distributor() ? 'Chemist' : 'Distributor'">
                <option value="">All {{ distributor() ? 'chemists' : 'distributors' }}</option>
                @for (p of partners(); track p.id) { <option [value]="p.id">{{ p.name }}</option> }
              </select>
            }
            <div class="chips">
              @for (v of views(); track v.key) {
                <button type="button" class="chip" [class.on]="view() === v.key" (click)="setView(v.key)">{{ v.label }} <span>{{ v.count }}</span></button>
              }
            </div>
          </div>
          @if (zone(); as z) { <p class="small ex-filter">Showing {{ zoneLabel(z) }} only. <button class="link" (click)="zone.set(null)">Show all dates</button></p> }

          @for (g of groups(); track g.month) {
            <section class="ex-month" [attr.aria-label]="g.label">
              <header>
                @if (canSelect()) { <input type="checkbox" [checked]="allPicked(g.rows)" [indeterminate]="somePicked(g.rows)" (change)="pickAll(g.rows, $any($event.target).checked)" [attr.aria-label]="'Select all in ' + g.label" /> }
                <h2>{{ g.label }}</h2><span class="muted small">{{ g.rows.length }} batch{{ g.rows.length === 1 ? '' : 'es' }}</span><strong>{{ money(g.value) }}</strong>
              </header>
              <ul>
                @for (r of g.rows; track r.key) {
                  <li class="ex-row" [class.pick]="canSelect()" [class.picked]="picked().has(r.key)" [attr.data-zone]="zoneOf(r)">
                    @if (canSelect()) { <input type="checkbox" [checked]="picked().has(r.key)" (change)="toggle(r)" [attr.aria-label]="'Select ' + r.name + ' batch ' + (r.batch ?? '')" /> }
                    <span class="ex-days"><strong>{{ r.daysLeft < 0 ? -r.daysLeft : r.daysLeft }}</strong><span>{{ r.daysLeft < 0 ? 'days ago' : r.daysLeft === 1 ? 'day left' : 'days left' }}</span></span>
                    <span class="ex-item"><strong>{{ r.name }}</strong>
                      <span class="small">@if (r.batch) { Batch <b class="mono-ref">{{ r.batch }}</b>, } expiry {{ r.expiresOn | date: 'MM/yyyy' }}</span>
                      <span class="muted small">{{ r.partnerName }}, bill {{ r.invoiceNumber }}, {{ r.invoiceDate | date: 'd MMM y' }}</span></span>
                    @if (distributor()) {
                      <span class="ex-qty"><strong>{{ num(r.qty) }}</strong><span class="muted small">sold</span></span>
                    } @else if (view() === 'returned') {
                      <span class="ex-qty"><strong>{{ num(r.returned) }} of {{ num(r.qty) }}</strong><span class="muted small">returned</span></span>
                    } @else {
                      <span class="ex-count">
                        <label [for]="'c' + $index + g.month">Left on shelf</label>
                        <input [id]="'c' + $index + g.month" type="number" min="0" [max]="r.qty - r.returned" [ngModel]="r.qtyLeft" [placeholder]="'of ' + num(r.qty - r.returned)" [disabled]="busyKey() === r.key"
                               (change)="count(r, $any($event.target))" (keydown.enter)="$any($event.target).blur()" />
                        @if (view() === 'todo') { <button type="button" class="link small" [disabled]="busyKey() === r.key" (click)="soldOut(r)">Sold out</button> }
                      </span>
                    }
                    <span class="ex-value"><strong>{{ money(valueOf(r)) }}</strong>
                      @if (r.claimNumber) { <a class="small" [routerLink]="['/chats', r.chatId]">{{ r.claimNumber }}: {{ claimLabel(r.claimStatus) }}</a> }</span>
                  </li>
                }
              </ul>
            </section>
          } @empty {
            <div class="empty"><pc-icon name="check" [size]="26" /><div><strong>{{ emptyTitle() }}</strong><p class="muted">{{ emptyText() }}</p></div></div>
          }

          <p class="muted small tab-intro">Values are estimates at your bill rate. {{ distributor() ? 'Quantities are what you sold; the chemist may have sold some already.' : 'A batch counts as fully in stock until you enter what is left.' }}
            Shows stock that expired in the last 90 days or expires in the next 180.
            @if (d.unreadable) { <strong>{{ d.unreadable }} bill line{{ d.unreadable === 1 ? ' has' : 's have' }} an expiry we couldn't read and {{ d.unreadable === 1 ? "isn't" : "aren't" }} listed.</strong> }
            @if (d.truncated) { <strong>Only the first {{ d.rows.length }} batches are shown.</strong> }</p>
        } @else {
          <div class="resp-table hist-table claim-table">
            <div class="rt-head"><span>Claim</span><span>{{ distributor() ? 'Chemist' : 'Distributor' }}</span><span>Raised</span><span>Items</span><span class="num">Value</span><span class="num">Credit</span><span>Status</span></div>
            @for (c of returns(); track c.id) {
              <div class="rt-row">
                <span class="rt-name"><span><a [routerLink]="['/chats', c.chatId]"><strong>{{ c.number }}</strong></a><span class="muted small block">{{ typeLabel(c.type) }}</span></span></span>
                <span [attr.data-label]="distributor() ? 'Chemist' : 'Distributor'">{{ c.otherName }}</span>
                <span data-label="Raised">{{ c.createdAt | date: 'd MMM y' }}</span><span data-label="Items">{{ c.items }}</span>
                <span class="num" data-label="Value">{{ c.value ? money(c.value) : '–' }}</span><span class="num" data-label="Credit">{{ c.credit ? money(c.credit) : '–' }}</span>
                <span data-label="Status">{{ claimLabel(c.status) }}@if (c.resolutionNote) { <span class="muted small block">{{ c.resolutionNote }}</span> }</span>
              </div>
            } @empty { <div class="rt-empty"><span class="muted">No returns or claims yet.</span></div> }
          </div>
        }
      } @else if (!error()) { <div class="skeleton-grid" aria-label="Loading"><span></span><span></span><span></span><span></span></div> }

      @if (pickedRows().length && canSelect() && tab() === 'batches') {
        <div class="ex-bar" role="region" aria-label="Selected batches">
          <span><strong>{{ pickedRows().length }} batch{{ pickedRows().length === 1 ? '' : 'es' }}, {{ money(pickedValue()) }}</strong><button class="link small" (click)="picked.set(emptySet())">Clear</button></span>
          <button class="btn primary" (click)="review()">Review return</button>
        </div>
      }
      @if (toast()) { <div class="page-toast" role="status">{{ toast() }}</div> }
    </section>

    <dialog #dlg class="dialog ex-dialog">
      <header class="panel-head"><h2>{{ results() ? (allFailed() ? 'Return not sent' : 'Return raised') : 'Return near-expiry stock' }}</h2>
        <button type="button" class="icon-btn" (click)="dlg.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button></header>
      @if (results(); as rs) {
        <ul class="ex-results">
          @for (x of rs; track $index) {
            <li [class.error]="!!x.error"><strong>{{ x.partnerName }}</strong>
              @if (x.error) { <span>Not sent. {{ x.error }}</span> } @else { <span>{{ x.claimNumber }}, {{ x.items }} item{{ x.items === 1 ? '' : 's' }}, {{ money(x.value) }}. <a [routerLink]="['/chats', x.chatId]" (click)="dlg.close()">Open chat</a></span> }</li>
          }
        </ul>
        @if (!allFailed()) { <p class="muted small">The distributor reviews it and gives the credit. You'll see the result here and in the chat.</p> }
        <div class="form-actions"><button class="btn primary" (click)="dlg.close()">Done</button></div>
      } @else {
        <p class="muted small">One claim goes to each distributor's chat. Check the quantities against your shelf.</p>
        @for (p of reviewGroups(); track p.chatId) {
          <section class="ex-review"><header><strong>{{ p.name }}</strong><span class="num">{{ money(reviewValue(p.rows)) }}</span></header>
            @for (r of p.rows; track r.key) {
              <div><span><span class="block">{{ r.name }}</span><span class="muted small">{{ r.batch ?? 'No batch' }}, {{ r.expiresOn | date: 'MM/yyyy' }}@if (r.qtyLeft == null) {. <span class="warn-text">Not counted</span>}</span></span>
                <span class="ex-review-qty"><input type="number" min="1" [max]="r.qty - r.returned" [(ngModel)]="qty[r.key]" [attr.aria-label]="'Quantity of ' + r.name" /><span class="muted small">of {{ num(r.qty - r.returned) }}</span></span></div>
            }</section>
        }
        <label for="exnote">Note for the distributor <span class="muted">(optional)</span></label>
        <input id="exnote" [(ngModel)]="notes" maxlength="500" placeholder="e.g. Packed and ready for pickup" />
        @if (dlgError()) { <p class="status error" role="alert">{{ dlgError() }}</p> }
        <div class="form-actions"><button class="btn primary" [disabled]="sending() || !reviewOk()" (click)="send()">{{ sending() ? 'Sending…' : 'Raise return' }}</button>
          <button class="btn" (click)="dlg.close()">Cancel</button></div>
      }
    </dialog>
  `,
})
export class ExpiryComponent {
  private readonly api = inject(ExpiryApi);
  private readonly me = inject(MeStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  @ViewChild('dlg', { static: true }) private dlg!: ElementRef<HTMLDialogElement>;

  protected readonly data = signal<BatchExpiry | null>(null);
  protected readonly returns = signal<ReturnSummary[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly toast = signal<string | null>(null);
  protected readonly tab = signal<'batches' | 'returns'>('batches');
  protected readonly view = signal<View>('todo');
  protected readonly zone = signal<Zone | null>(null);
  protected readonly q = signal('');
  protected readonly partner = signal('');
  protected readonly picked = signal<Set<string>>(new Set());
  protected readonly busyKey = signal<string | null>(null);

  // return dialog
  protected readonly reviewRows = signal<BatchRow[]>([]);
  protected readonly results = signal<ReturnResult[] | null>(null);
  protected readonly allFailed = computed(() => !!this.results()?.every(x => x.error));
  protected readonly sending = signal(false);
  protected readonly dlgError = signal<string | null>(null);
  protected qty: Record<string, number | null> = {};
  protected notes = '';

  protected readonly distributor = computed(() => this.me.activeBusiness()?.kind === 'distributor');
  protected readonly rows = computed(() => this.data()?.rows ?? []);
  /** To do: something can still be returned. Returned: in a claim. Sold out: counted as zero. */
  private inView(r: BatchRow, v: View): boolean {
    if (v === 'returned') return r.returned > 0;
    if (v === 'cleared') return r.qtyLeft === 0 && r.returned < r.qty;
    return this.distributor() ? r.returned < r.qty : r.returnable > 0;
  }
  protected readonly views = computed(() => {
    const n = (v: View) => this.rows().filter(r => this.inView(r, v)).length;
    const list: { key: View; label: string; count: number }[] = [{ key: 'todo', label: this.distributor() ? 'Not returned' : 'To check', count: n('todo') }, { key: 'returned', label: 'Returned', count: n('returned') }];
    if (!this.distributor()) list.push({ key: 'cleared', label: 'Sold out', count: n('cleared') });
    return list;
  });
  protected readonly zones = computed(() => ZONES.map(z => {
    const rows = this.rows().filter(r => this.inView(r, 'todo') && this.zoneOf(r) === z.key);
    return { ...z, count: rows.length, value: rows.reduce((s, r) => s + this.openValue(r), 0) };
  }));
  protected readonly partners = computed(() => [...new Map(this.rows().map(r => [r.partnerId, r.partnerName])).entries()]
    .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
  protected readonly shown = computed(() => {
    const q = this.q().trim().toLowerCase(), z = this.zone(), p = this.partner(), v = this.view();
    return this.rows().filter(r => this.inView(r, v) && (!z || this.zoneOf(r) === z) && (!p || r.partnerId === p)
      && (!q || `${r.name} ${r.batch ?? ''} ${r.invoiceNumber}`.toLowerCase().includes(q)));
  });
  protected readonly groups = computed(() => {
    const map = new Map<string, BatchRow[]>();
    for (const r of this.shown()) { const m = r.expiresOn.slice(0, 7); map.set(m, [...(map.get(m) ?? []), r]); }
    return [...map.entries()].map(([month, rows]) => ({
      month, rows, value: rows.reduce((s, r) => s + this.valueOf(r), 0),
      label: (rows[0].daysLeft < 0 ? 'Expired ' : 'Expiring ') + new Date(month + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    }));
  });
  protected readonly canSelect = computed(() => !this.distributor() && this.view() === 'todo');
  protected readonly pickedRows = computed(() => this.rows().filter(r => this.picked().has(r.key) && r.returnable > 0));
  protected readonly pickedValue = computed(() => this.pickedRows().reduce((s, r) => s + this.openValue(r), 0));
  protected readonly openReturns = computed(() => this.returns().filter(r => r.status === 'raised').length);
  protected readonly reviewGroups = computed(() => {
    const map = new Map<string, { chatId: string; name: string; rows: BatchRow[] }>();
    for (const r of this.reviewRows()) { const g = map.get(r.chatId) ?? { chatId: r.chatId, name: r.partnerName, rows: [] }; g.rows.push(r); map.set(r.chatId, g); }
    return [...map.values()];
  });

  constructor() {
    const p = this.route.snapshot.queryParamMap;
    if (p.get('tab') === 'returns') this.tab.set('returns');
    effect(() => {
      const b = this.me.activeBusiness();
      untracked(() => { if (b) { this.data.set(null); this.returns.set([]); this.picked.set(new Set()); this.view.set('todo'); this.zone.set(null); this.partner.set(''); void this.reload(); } });
    });
  }

  protected async reload(): Promise<void> {
    const id = this.me.activeBusiness()?.businessId;
    if (!id) return;
    this.error.set(null);
    try {
      const [d, r] = await Promise.all([this.api.list(id), this.api.returns(id)]);
      if (this.me.activeBusiness()?.businessId !== id) return;
      this.data.set(d);
      this.returns.set(r);
    } catch (e) { this.error.set(problemMessage(e)); }
  }

  // ---------------- display ----------------
  protected zoneOf(r: BatchRow): Zone { return r.daysLeft < 0 ? 'expired' : r.daysLeft <= 30 ? 'd30' : r.daysLeft <= 90 ? 'd90' : 'd180'; }
  protected zoneLabel(z: Zone): string { return ZONES.find(x => x.key === z)!.label.toLowerCase(); }
  private openValue(r: BatchRow): number { return (this.distributor() ? r.qty - r.returned : r.returnable) * r.unitCost; }
  protected valueOf(r: BatchRow): number { return this.view() === 'returned' ? r.returned * r.unitCost : this.view() === 'cleared' ? 0 : this.openValue(r); }
  protected money(n: number): string { return rupees(Math.round(n)).replace(/\.00$/, ''); }
  protected num(n: number): string { return n.toLocaleString('en-IN', { maximumFractionDigits: 2 }); }
  protected claimLabel(s?: string): string { return s === 'raised' && this.distributor() ? 'Needs your review' : RETURN_STATUS[s ?? ''] ?? s ?? ''; }
  protected typeLabel(t: string): string { const s = t.replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1); }
  protected emptySet(): Set<string> { return new Set(); }
  private filtered(): boolean { return !!(this.q().trim() || this.zone() || this.partner()); }
  protected emptyTitle(): string {
    return this.filtered() ? 'No batches match' : this.view() === 'returned' ? 'Nothing returned yet' : this.view() === 'cleared' ? 'Nothing marked sold out' : 'Nothing close to expiry';
  }
  protected emptyText(): string {
    return this.filtered() ? 'Try another name, or remove a filter.' : this.view() !== 'todo' ? 'Batches appear here as you work through the list.'
      : 'Batches appear here when bills carry a batch and expiry date, as bills from Marg do.';
  }

  protected go(t: 'batches' | 'returns'): void {
    this.tab.set(t);
    void this.router.navigate([], { queryParams: { tab: t === 'returns' ? t : null }, queryParamsHandling: 'merge', replaceUrl: true });
  }
  protected pickZone(z: Zone): void { this.go('batches'); this.view.set('todo'); this.zone.set(this.zone() === z ? null : z); }
  protected setView(v: View): void { this.view.set(v); }

  // ---------------- selection and counts ----------------
  protected toggle(r: BatchRow): void { this.picked.update(s => { const n = new Set(s); if (!n.delete(r.key)) n.add(r.key); return n; }); }
  protected allPicked(rows: BatchRow[]): boolean { return rows.every(r => this.picked().has(r.key)); }
  protected somePicked(rows: BatchRow[]): boolean { return !this.allPicked(rows) && rows.some(r => this.picked().has(r.key)); }
  protected pickAll(rows: BatchRow[], on: boolean): void { this.picked.update(s => { const n = new Set(s); rows.forEach(r => on ? n.add(r.key) : n.delete(r.key)); return n; }); }

  protected count(r: BatchRow, input: HTMLInputElement): void {
    const max = r.qty - r.returned, raw = input.value.trim(), v = raw === '' ? null : Number(raw);
    if (v !== null && (!Number.isFinite(v) || v < 0 || v > max)) {
      this.flash(`Enter 0 to ${this.num(max)} for ${r.name}.`);
      input.value = r.qtyLeft == null ? '' : String(r.qtyLeft);
      return;
    }
    void this.saveCount(r, v);
  }
  protected soldOut(r: BatchRow): void { void this.saveCount(r, 0); }

  private async saveCount(r: BatchRow, left: number | null): Promise<void> {
    this.busyKey.set(r.key);
    try {
      await this.api.count(this.me.activeBusiness()!.businessId, r, left);
      this.data.update(d => d && { ...d, rows: d.rows.map(x => x.key === r.key ? { ...x, qtyLeft: left, returnable: Math.max(0, Math.min(left ?? x.qty, x.qty - x.returned)) } : x) });
      if (left === 0) { this.picked.update(s => { const n = new Set(s); n.delete(r.key); return n; }); this.flash(`${r.name} moved to Sold out.`); }
    } catch (e) { this.flash(problemMessage(e)); await this.reload(); } finally { this.busyKey.set(null); }
  }

  // ---------------- return ----------------
  protected review(): void {
    const rows = this.pickedRows();
    this.reviewRows.set(rows);
    this.qty = Object.fromEntries(rows.map(r => [r.key, r.returnable]));
    this.notes = '';
    this.results.set(null);
    this.dlgError.set(null);
    this.dlg.nativeElement.showModal();
  }
  protected reviewValue(rows: BatchRow[]): number { return rows.reduce((s, r) => s + (Number(this.qty[r.key]) || 0) * r.unitCost, 0); }
  protected reviewOk(): boolean { return this.reviewRows().every(r => Number(this.qty[r.key]) > 0 && Number(this.qty[r.key]) <= r.qty - r.returned); }

  protected async send(): Promise<void> {
    this.sending.set(true);
    this.dlgError.set(null);
    try {
      const items = this.reviewRows().map(r => ({ key: r.key, qty: Number(this.qty[r.key]) }));
      this.results.set(await this.api.returnBatches(this.me.activeBusiness()!.businessId, items, this.notes.trim() || undefined));
      this.picked.set(new Set());
      await this.reload();
    } catch (e) { this.dlgError.set(problemMessage(e)); } finally { this.sending.set(false); }
  }

  // ---------------- print and Excel ----------------
  protected print(): void {
    const dist = this.distributor();
    printDoc(`Batch expiry ${day(new Date().toISOString())}`, `<header><div><h1>${dist ? 'Batches close to expiry' : 'Expiry shelf list'}</h1><p>${esc(this.me.activeBusiness()?.businessName)}</p></div>
      <div class="right"><p>${esc(day(new Date().toISOString()))}</p><p class="muted">${this.shown().length} batch${this.shown().length === 1 ? '' : 'es'}</p></div></header>
      <table><thead><tr><th>Medicine</th><th>Batch</th><th>Expiry</th><th>${dist ? 'Chemist' : 'Distributor'}</th><th>Bill</th><th class="n">${dist ? 'Sold' : 'Bought'}</th>${dist ? '' : '<th class="n">Left on shelf</th>'}</tr></thead><tbody>
      ${this.shown().map(r => `<tr><td>${esc(r.name)}</td><td class="d">${esc(r.batch)}</td><td class="d">${esc(mmYyyy(r))}</td><td>${esc(r.partnerName)}</td><td class="d">${esc(r.invoiceNumber)}</td><td class="n">${this.num(r.qty)}</td>${dist ? '' : `<td class="n">${r.qtyLeft == null ? '________' : this.num(r.qtyLeft)}</td>`}</tr>`).join('')}</tbody></table>`);
  }
  protected excel(): void {
    const dist = this.distributor();
    downloadText(`Batch expiry ${new Date().toLocaleDateString('en-CA')}.csv`, csvText([
      ['Medicine', 'Batch', 'Expiry', 'Days left', dist ? 'Chemist' : 'Distributor', 'Bill', 'Bill date', dist ? 'Sold' : 'Bought', ...(dist ? [] : ['Left on shelf']), 'Returned', 'Estimated value'],
      ...this.shown().map(r => [r.name, r.batch ?? '', mmYyyy(r), r.daysLeft < 0 ? `Expired ${-r.daysLeft} days ago` : String(r.daysLeft), r.partnerName, r.invoiceNumber, r.invoiceDate, r.qty, ...(dist ? [] : [r.qtyLeft ?? '']), r.returned, this.valueOf(r)])]));
  }

  private flash(text: string): void {
    this.toast.set(text);
    setTimeout(() => { if (this.toast() === text) this.toast.set(null); }, 4000);
  }
}

function mmYyyy(r: BatchRow): string { return `${r.expiresOn.slice(5, 7)}/${r.expiresOn.slice(0, 4)}`; }
