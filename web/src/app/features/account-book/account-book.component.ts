import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MeStore } from '../../core/api.service';
import { AccountBill, AccountBook, AccountPayment, Ledger, OutstandingRow, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { native } from '../../core/native';
import { problemMessage } from '../../core/models';
import { billHtml, downloadText, printDoc, receiptHtml, statementCsv, statementHtml, statementOf } from '../../core/print-doc';
import { IconComponent } from '../../shared/icon.component';
import { PayDialogComponent } from '../payments/pay-dialog.component';
import { OrderTrackDialogComponent } from './order-track-dialog.component';

type Tab = 'bills' | 'ledger' | 'payments' | 'orders';
const TABS: { key: Tab; label: string }[] = [
  { key: 'bills', label: 'Bills' }, { key: 'ledger', label: 'Ledger' }, { key: 'payments', label: 'Payments' }, { key: 'orders', label: 'Orders' },
];
const BILL_STATUS: Record<string, string> = { unpaid: 'Unpaid', partially_paid: 'Part paid', paid: 'Paid', cancelled: 'Cancelled' };
const PAY_STATUS: Record<string, string> = { reported: 'Waiting for confirmation', confirmed: 'Confirmed', rejected: 'Not received' };

/**
 * The account with one trade partner in one place: statement, last bill, pending bills, payment receipts and order status.
 * Chemists see each distributor; distributors see each chemist. Both see the same figures.
 */
@Component({
  selector: 'pc-account-book',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, IconComponent, PayDialogComponent, OrderTrackDialogComponent],
  template: `
    <section class="page wide">
      <header class="home-head">
        <div><h1>Ledger and bills</h1>
          <p class="muted">Statement, bills, receipts and order status with each {{ distributor() ? 'chemist' : 'distributor' }}.</p></div>
        @if (partners().length) {
          <span class="book-pick"><label for="partner" class="sr-only">{{ distributor() ? 'Chemist' : 'Distributor' }}</label>
            <select id="partner" [ngModel]="chatId()" (ngModelChange)="pick($event)">
              @for (p of partners(); track p.partnerId) { <option [value]="p.chatId">{{ p.partnerName }}</option> }
            </select></span>
        }
      </header>
      @if (error()) { <p class="status error" role="alert">{{ error() }} <button class="link" (click)="reload()">Try again</button></p> }

      @if (book() && ledger(); as l) {
        @let b = book()!;
        <div class="book-tiles">
          <div class="book-tile" [class.warn]="l.overdue > 0">
            <span class="muted small">Outstanding</span><strong>{{ l.outstanding < 0 ? rupees(-l.outstanding) + ' advance' : rupees(l.outstanding) }}</strong>
            <span class="small">{{ l.overdue > 0 ? rupees(l.overdue) + ' overdue' : 'Nothing overdue' }}</span>
            @if (!distributor() && l.outstanding > 0) { <button class="btn sm primary" (click)="payDlg.open(l.chatId, l.distributorName)">Pay now</button> }
          </div>
          <div class="book-tile">
            <span class="muted small">Pending bills</span><strong>{{ b.pendingBills.length }}</strong>
            <span class="small">{{ pendingNote(b) }}</span>
            @if (b.pendingBills.length) { <button class="btn sm" (click)="billView.set('pending'); go('bills')">See pending bills</button> }
          </div>
          <div class="book-tile">
            <span class="muted small">Last bill</span>
            @if (b.lastBill; as lb) {
              <strong>{{ rupees(lb.total) }}</strong><span class="small">{{ lb.number }}, {{ lb.invoiceDate | date: 'd MMM y' }}</span>
              <button class="btn sm" [disabled]="busyId() === lb.id" (click)="billCopy(lb)">Get bill copy</button>
            } @else { <span class="small">No bills yet</span> }
          </div>
          <div class="book-tile">
            <span class="muted small">Last payment</span>
            @if (b.lastPayment; as lp) {
              <strong>{{ rupees(lp.amount) }}</strong><span class="small">{{ lp.method.toUpperCase() }}, {{ lp.paidOn | date: 'd MMM y' }}</span>
              <button class="btn sm" (click)="receipt(lp)">Get receipt</button>
            } @else { <span class="small">No confirmed payment yet</span> }
          </div>
        </div>

        <nav class="tabs" role="tablist" aria-label="Account">
          @for (t of tabs; track t.key) {
            <button type="button" role="tab" [class.on]="tab() === t.key" [attr.aria-selected]="tab() === t.key" (click)="go(t.key)">{{ t.label }}</button>
          }
        </nav>

        @switch (tab()) {
          @case ('bills') {
            <div class="list-tools"><div class="chips">
              <button type="button" class="chip" [class.on]="billView() === 'pending'" (click)="billView.set('pending')">Pending <span>{{ b.pendingBills.length }}</span></button>
              <button type="button" class="chip" [class.on]="billView() === 'all'" (click)="billView.set('all')">Recent bills</button>
            </div></div>
            <div class="resp-table hist-table bill-table">
              <div class="rt-head"><span>Bill</span><span>Dated</span><span>Due</span><span class="num">Total</span><span class="num">Balance</span><span>Status</span><span></span></div>
              @for (i of shownBills(); track i.id) {
                <div class="rt-row" [class.is-overdue]="i.daysLate > 0">
                  <span class="rt-name"><span><strong>{{ i.number }}</strong>@if (i.orderNumber) { <span class="muted small block">Order {{ i.orderNumber }}</span> }</span></span>
                  <span data-label="Dated">{{ i.invoiceDate | date: 'd MMM y' }}</span>
                  <span data-label="Due">{{ i.dueDate | date: 'd MMM y' }}@if (i.daysLate > 0) { <span class="error small block">{{ i.daysLate }} day{{ i.daysLate === 1 ? '' : 's' }} late</span> }</span>
                  <span class="num" data-label="Total">{{ rupees(i.total) }}</span>
                  <span class="num" data-label="Balance"><strong>{{ i.outstanding ? rupees(i.outstanding) : '–' }}</strong></span>
                  <span data-label="Status">{{ i.disputed ? 'Disputed' : billStatus[i.status] }}</span>
                  <span class="rt-actions"><button class="btn sm" [disabled]="busyId() === i.id" (click)="billCopy(i)">Bill copy</button></span>
                </div>
              } @empty { <div class="rt-empty"><pc-icon name="check" /><span>{{ billView() === 'pending' ? 'No pending bills.' : 'No bills yet.' }}</span></div> }
            </div>
          }
          @case ('ledger') {
            @let s = statement()!;
            <div class="list-tools book-range">
              <span><label for="from">From</label><input id="from" type="date" [ngModel]="from()" (ngModelChange)="from.set($event)" [max]="to()" /></span>
              <span><label for="to">To</label><input id="to" type="date" [ngModel]="to()" (ngModelChange)="to.set($event)" [min]="from()" /></span>
              <span class="row-actions"><button class="btn sm primary" (click)="printStatement()">Print or save PDF</button>
                <button class="btn sm" (click)="csv()">Download for Excel</button></span>
            </div>
            <div class="table-wrap"><table class="data passbook">
              <thead><tr><th>Date</th><th>Number</th><th>Details</th><th class="num">Bill</th><th class="num">Paid / credit</th><th class="num">Balance</th></tr></thead>
              <tbody>
                <tr><td colspan="5"><strong>Opening balance</strong></td><td class="num">{{ rupees(s.opening) }}</td></tr>
                @for (e of s.rows; track e.docId) {
                  <tr><td>{{ e.date | date: 'd MMM y' }}</td><td>{{ e.number }}</td><td>{{ e.description }}</td>
                    <td class="num">{{ e.debit ? rupees(e.debit) : '' }}</td><td class="num">{{ e.credit ? rupees(e.credit) : '' }}</td><td class="num">{{ rupees(e.balance) }}</td></tr>
                }
                <tr><td colspan="3"><strong>Closing balance</strong></td><td class="num">{{ rupees(s.debit) }}</td><td class="num">{{ rupees(s.credit) }}</td><td class="num"><strong>{{ rupees(s.closing) }}</strong></td></tr>
              </tbody></table></div>
            @if (l.pendingConfirmation > 0) { <p class="muted small">{{ rupees(l.pendingConfirmation) }} is waiting for confirmation and isn't in this statement yet.</p> }
          }
          @case ('payments') {
            <div class="resp-table hist-table paid-table">
              <div class="rt-head"><span>Payment</span><span>Paid on</span><span class="num">Amount</span><span>Method</span><span>Bills settled</span><span>Status</span><span></span></div>
              @for (p of b.payments; track p.id) {
                <div class="rt-row">
                  <span class="rt-name"><strong>{{ p.number }}</strong></span>
                  <span data-label="Paid on">{{ p.paidOn | date: 'd MMM y' }}</span>
                  <span class="num" data-label="Amount"><strong>{{ rupees(p.amount) }}</strong></span>
                  <span data-label="Method">{{ p.method.toUpperCase() }}@if (p.reference) { <span class="muted small block mono-ref">{{ p.reference }}</span> }</span>
                  <span data-label="Bills settled">{{ p.invoices.length ? p.invoices.join(', ') : p.status === 'confirmed' ? 'Advance' : '–' }}</span>
                  <span data-label="Status">{{ payStatus[p.status] }}@if (p.rejectionReason) { <span class="error small block">{{ p.rejectionReason }}</span> }</span>
                  <span class="rt-actions">@if (p.status === 'confirmed') { <button class="btn sm" (click)="receipt(p)">Receipt</button> }</span>
                </div>
              } @empty { <div class="rt-empty"><span class="muted">No payments yet.</span></div> }
            </div>
          }
          @case ('orders') {
            <div class="resp-table hist-table order-table">
              <div class="rt-head"><span>Order</span><span>Placed</span><span>Items</span><span>Bill</span><span>Status</span><span></span></div>
              @for (o of b.orders; track o.id) {
                <div class="rt-row">
                  <span class="rt-name"><strong>{{ o.number }}</strong></span>
                  <span data-label="Placed">{{ o.createdAt | date: 'd MMM, h:mm a' }}</span>
                  <span data-label="Items">{{ o.items }}</span>
                  <span data-label="Bill">{{ o.invoiceNumber ?? 'Not billed yet' }}</span>
                  <span data-label="Status"><span class="pill" [attr.data-status]="o.status">{{ orderStatus(o.status) }}</span></span>
                  <span class="rt-actions"><button class="btn sm" (click)="track.open(o.id)">Order status</button></span>
                </div>
              } @empty { <div class="rt-empty"><span class="muted">No orders yet.</span></div> }
            </div>
          }
        }
        <p class="muted small tab-intro">
          <a [routerLink]="['/chats', b.chatId]">Open chat</a>@if (!distributor() && partnerId()) {. <a routerLink="/catalog" [queryParams]="{ d: partnerId() }">Stock, rates and schemes</a>}
        </p>
      } @else if (loaded() && !partners().length && !error()) {
        <div class="empty"><pc-icon name="book" [size]="28" /><div><strong>No accounts yet</strong>
          <p class="muted">Start a chat with a {{ distributor() ? 'chemist' : 'distributor' }} and your account with them appears here.</p></div></div>
      } @else if (!error()) { <p class="muted">Loading…</p> }
    </section>
    <pc-pay-dialog #payDlg (reported)="reload()" />
    <pc-order-track-dialog #track (changed)="reload()" />
  `,
})
export class AccountBookComponent {
  private readonly api = inject(DocsApi);
  private readonly me = inject(MeStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly rupees = rupees;
  protected readonly tabs = TABS;
  protected readonly billStatus = BILL_STATUS;
  protected readonly payStatus = PAY_STATUS;

  protected readonly distributor = computed(() => this.me.activeBusiness()?.kind === 'distributor');
  protected readonly partners = signal<OutstandingRow[]>([]);
  protected readonly chatId = signal<string | null>(null);
  protected readonly partnerId = computed(() => this.partners().find(p => p.chatId === this.chatId())?.partnerId ?? null);
  protected readonly book = signal<AccountBook | null>(null);
  protected readonly ledger = signal<Ledger | null>(null);
  protected readonly tab = signal<Tab>('bills');
  protected readonly billView = signal<'pending' | 'all'>('pending');
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly from = signal(yearStart());
  protected readonly to = signal(new Date().toLocaleDateString('en-CA'));
  protected readonly statement = computed(() => { const l = this.ledger(); return l && statementOf(l, this.from(), this.to()); });
  protected readonly shownBills = computed(() => (this.billView() === 'pending' ? this.book()?.pendingBills : this.book()?.bills) ?? []);

  constructor() {
    const t = this.route.snapshot.queryParamMap.get('tab') as Tab | null;
    if (t && TABS.some(x => x.key === t)) this.tab.set(t);
    effect(() => { const b = this.me.activeBusiness(); untracked(() => { if (b) void this.loadPartners(b.businessId); }); });
  }

  private async loadPartners(businessId: string): Promise<void> {
    this.loaded.set(false);
    this.error.set(null);
    this.book.set(null);
    this.ledger.set(null);
    try {
      const rows = (await this.api.outstanding(businessId, true)).filter(r => r.chatId);
      if (this.me.activeBusiness()?.businessId !== businessId) return;
      this.partners.set(rows);
      const wanted = this.route.snapshot.queryParamMap.get('chat');
      const first = rows.find(r => r.chatId === wanted) ?? rows[0];
      this.chatId.set(first?.chatId ?? null);
      if (first) await this.load();
    } catch (e) { this.partners.set([]); this.error.set(problemMessage(e)); } finally { this.loaded.set(true); }
  }

  private async load(): Promise<void> {
    const id = this.chatId();
    if (!id) return;
    this.error.set(null);
    try {
      const [book, ledger] = await Promise.all([this.api.account(id), this.api.ledger(id)]);
      if (this.chatId() !== id) return; // another partner was picked meanwhile
      this.book.set(book);
      this.ledger.set(ledger);
    } catch (e) { if (this.chatId() === id) this.error.set(problemMessage(e)); }
  }

  protected reload(): void {
    const b = this.me.activeBusiness();
    if (this.chatId()) void this.load(); else if (b) void this.loadPartners(b.businessId);
  }

  protected pick(chatId: string): void {
    this.chatId.set(chatId);
    this.book.set(null);
    this.ledger.set(null);
    this.url({ chat: chatId });
    void this.load();
  }
  protected go(t: Tab): void { this.tab.set(t); this.url({ tab: t }); }
  private url(queryParams: Record<string, string>): void {
    void this.router.navigate([], { queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected pendingNote(b: AccountBook): string {
    const late = b.pendingBills.filter(x => x.daysLate > 0).length;
    return !b.pendingBills.length ? 'All bills are paid' : late ? `${late} past the due date` : 'None past the due date';
  }
  protected orderStatus(s: string): string {
    return ({ placed: 'Received', accepted: 'Accepted', billed: 'Billed', dispatched: 'Dispatched', delivered: 'Delivered', rejected: 'Rejected', cancelled: 'Cancelled' } as Record<string, string>)[s] ?? s;
  }

  /** The distributor's own PDF when there is one, otherwise a printable copy built from the bill's details. */
  protected async billCopy(i: AccountBill): Promise<void> {
    // Open the tab during the click; browsers block it after a network wait.
    const tab = i.hasPdf && !native() ? window.open('', '_blank') : null;
    this.busyId.set(i.id);
    this.error.set(null);
    try {
      const doc = await this.api.invoice(i.id);
      if (doc.pdfUrl && tab) { tab.opener = null; tab.location.href = doc.pdfUrl; return; }
      if (doc.pdfUrl && native()) { window.open(doc.pdfUrl, '_blank'); return; } // the app hands it to the phone's browser
      tab?.close();
      const l = this.ledger()!;
      printDoc(`Bill ${doc.number}`, billHtml(doc, l.distributorName, l.retailerName));
    } catch (e) { tab?.close(); this.error.set(problemMessage(e)); } finally { this.busyId.set(null); }
  }

  protected receipt(p: AccountPayment): void {
    const l = this.ledger()!;
    printDoc(`Receipt ${p.number}`, receiptHtml(p, l.distributorName, l.retailerName));
  }
  protected printStatement(): void { const l = this.ledger()!; printDoc(this.statementName(), statementHtml(l, this.statement()!)); }
  protected csv(): void { downloadText(`${this.statementName()}.csv`, statementCsv(this.statement()!)); }
  private statementName(): string {
    const l = this.ledger()!, s = this.statement()!;
    const other = (this.distributor() ? l.retailerName : l.distributorName).replace(/[^\p{L}\p{N} ]/gu, '').trim();
    return `Statement ${other} ${s.from} to ${s.to}`.trim();
  }
}

/** Indian financial year: 1 April. */
function yearStart(): string {
  const d = new Date();
  return `${d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1}-04-01`;
}
