import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { MeStore } from '../../core/api.service';
import { Chat, ChatMessage, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { ALREADY_COUNTED, problemCode, problemMessage } from '../../core/models';

const STATUS: Record<string, string> = {
  placed: 'Placed', accepted: 'Accepted', rejected: 'Rejected', cancelled: 'Cancelled', billed: 'Billed', dispatched: 'Dispatched',
  delivered: 'Delivered', unpaid: 'Unpaid', partially_paid: 'Part paid', paid: 'Paid', reported: 'Awaiting confirmation',
  confirmed: 'Confirmed', raised: 'Raised', settled: 'Settled',
};

/** Renders a trade card and the actions the viewer's side can take. The server checks permissions on every action. */
@Component({
  selector: 'pc-trade-card',
  standalone: true,
  imports: [DatePipe],
  template: `
    @let p = m().payload ?? {};
    <div class="card" [attr.data-type]="p.cardType" [attr.data-status]="p.status">
      @if (stamp(); as st) { <span class="stamp" [attr.data-tone]="st.tone">{{ st.text }}</span> }
      @switch (p.cardType) {
        @case ('order') {
          <header><span class="doc-kind">Order</span><strong class="doc-no">{{ p.number }}</strong>@if (!stamp() && trackIndex() < 0) { <span class="pill">{{ label(p.status) }}</span> }</header>
          @if (trackIndex() >= 0) {
            <ol class="track" [attr.aria-label]="'Order status: ' + label(p.status)">
              @for (s of steps; track s; let i = $index) {
                <li [class.done]="i <= trackIndex()" [class.now]="i === trackIndex()"><span>{{ label(s) }}</span></li>
              }
            </ol>
          }
          <ul class="lines">@for (l of p.lines ?? []; track $index) { <li><span>{{ l.name }}</span><span>{{ l.qty }} {{ l.unit ?? '' }}</span></li> }</ul>
          @if ((p.itemsCount ?? 0) > (p.lines?.length ?? 0)) { <p class="muted small">and {{ (p.itemsCount ?? 0) - (p.lines?.length ?? 0) }} more items</p> }
          @if (p.notes) { <p class="small">{{ p.notes }}</p> }
          @if (p.autoAccepted) { <p class="small auto-line">Accepted automatically, no waiting</p> }
          @if (p.inErpAt) { <p class="small erp-line">✓ In Marg@if (p.erpRef) { as {{ p.erpRef }}}, {{ p.inErpAt | date: 'd MMM, h:mm a' }}</p> }
          @if (p.invoiceNumber) { <p class="small">Billed on invoice {{ p.invoiceNumber }}</p> }
          @if (p.rejectionReason) { <p class="small error">{{ p.rejectionReason }}</p> }
          <footer>
            @if (distributor()) {
              @if (p.status === 'placed') { <button class="btn primary" (click)="act(api.orderAction(p.docId!, 'accept'))">Accept</button> }
              @if (p.status === 'placed' || p.status === 'accepted') { <button class="btn" (click)="ask('rejectOrder')">Reject</button> }
              @if (p.status === 'accepted') { <button class="btn" (click)="makeInvoice.emit(m())">Create invoice</button> }
              @if (p.status === 'accepted' || p.status === 'billed') { <button class="btn" (click)="act(api.orderAction(p.docId!, 'dispatch'))">Dispatched</button> }
              @if (p.status === 'dispatched') { <button class="btn" (click)="track.emit(p.docId!)">Mark delivered</button> }
            } @else {
              @if (p.status === 'placed') { <button class="btn" (click)="act(api.orderAction(p.docId!, 'cancel'))">Cancel order</button> }
              @if (p.status === 'dispatched') { <button class="btn primary" (click)="act(api.deliver(p.docId!))">Received</button> }
            }
            <button class="btn" (click)="track.emit(p.docId!)">Order status</button>
          </footer>
        }
        @case ('invoice') {
          <header><span class="doc-kind">Invoice</span><strong class="doc-no">{{ p.number }}</strong>@if (!stamp()) { <span class="pill" [class.warn]="p.disputed || overdue()">{{ p.disputed ? 'Disputed' : overdue() ? 'Overdue' : label(p.status) }}</span> }</header>
          <div class="amount">{{ rupees(p.total) }}</div>
          <p class="muted small">Dated {{ p.invoiceDate | date: 'd MMM y' }}, due {{ p.dueDate | date: 'd MMM y' }}@if (p.itemsCount) {, {{ p.itemsCount }} items}</p>
          @if ((p.outstanding ?? 0) > 0 && p.status !== 'unpaid') { <p class="small">Still due {{ rupees(p.outstanding) }}</p> }
          @if (p.disputeReason) { <p class="small error">Dispute: {{ p.disputeReason }}</p> }
          <footer>
            @if (m().mediaUrl) { <a class="btn" [href]="m().mediaUrl" target="_blank" rel="noopener">View PDF</a> }
            @if (!distributor() && (p.outstanding ?? 0) > 0 && p.status !== 'cancelled') {
              <button class="btn primary" (click)="pay.emit({ invoiceId: p.docId!, amount: p.outstanding! })">Pay {{ rupees(p.outstanding) }}</button>
              @if (!p.disputed) { <button class="btn" (click)="ask('disputeInvoice')">Dispute</button> }
              <button class="btn" (click)="claim.emit(p.docId!)">Raise claim</button>
            }
            @if (distributor() && p.disputed) { <button class="btn" (click)="act(api.invoiceAction(p.docId!, 'resolve-dispute'))">Mark dispute resolved</button> }
            @if (distributor() && p.status === 'unpaid') { <button class="btn" (click)="ask('cancelInvoice')">Cancel</button> }
          </footer>
        }
        @case ('payment') {
          <header><span class="doc-kind">Payment</span><strong class="doc-no">{{ p.number }}</strong>@if (!stamp()) { <span class="pill">{{ label(p.status) }}</span> }</header>
          <div class="amount">{{ rupees(p.amount) }}</div>
          <p class="muted small">{{ (p.method ?? '').toUpperCase() }}@if (p.reference) {, ref {{ p.reference }}}, paid {{ p.paidOn | date: 'd MMM y' }}</p>
          @for (a of p.allocations ?? []; track a.invoiceNumber) { <p class="small">{{ rupees(a.amount) }} against {{ a.invoiceNumber }}</p> }
          @if (p.rejectionReason) { <p class="small error">{{ p.rejectionReason }}</p> }
          @if (duplicate(); as text) {
            <div class="dup-ask" role="alert"><p class="small">{{ text }}</p>
              <button class="btn sm primary" (click)="sameAsMarg()">Same payment</button> <button class="btn sm" (click)="confirmPayment(true)">Different, confirm it</button></div>
          } @else if (distributor() && p.status === 'reported') {
            <footer>
              <button class="btn primary" (click)="confirmPayment()">Confirm received</button>
              <button class="btn" (click)="ask('rejectPayment')">Not received</button>
            </footer>
          }
        }
        @case ('scheme') {
          <header><span class="doc-kind">Scheme</span><span class="pill scheme">{{ p.schemeText }}</span></header>
          <strong class="scheme-product">{{ p.product }}</strong>
          @if (m().mediaUrl) { <img class="msg-img" [src]="m().mediaUrl" alt="" /> }
          <p class="small">@if (p.ptr) { PTR {{ rupees(p.ptr) }} } @if (p.mrp) { MRP {{ rupees(p.mrp) }} } @if (p.minQty) { Min {{ p.minQty }} }</p>
          @if (p.validTo) { <p class="muted small">Valid till {{ p.validTo | date: 'd MMM y' }}</p> }
          @if (p.notes) { <p class="small">{{ p.notes }}</p> }
          @if (!distributor()) { <footer><button class="btn primary" (click)="orderScheme.emit(m())">Order now</button></footer> }
        }
        @case ('claim') {
          <header><span class="doc-kind">Claim</span><strong class="doc-no">{{ p.number }}</strong>@if (!stamp()) { <span class="pill">{{ label(p.status) }}</span> }</header>
          <p class="small">{{ (p.type ?? '').replace('_', ' ') }}@if (p.invoiceNumber) { on invoice {{ p.invoiceNumber }} }</p>
          <ul class="lines">@for (l of p.lines ?? []; track $index) { <li><span>{{ l.name }} @if (l.batch) {<span class="muted">({{ l.batch }})</span>}</span><span>{{ l.qty }}</span></li> }</ul>
          @if (m().mediaUrl) { <a [href]="m().mediaUrl" target="_blank" rel="noopener"><img class="msg-img" [src]="m().mediaUrl" alt="Claim photo" /></a> }
          @if (p.creditAmount) { <p class="small">Credit {{ rupees(p.creditAmount) }}</p> }
          @if (p.resolutionNote) { <p class="small">{{ p.resolutionNote }}</p> }
          @if (distributor()) {
            <footer>
              @if (p.status === 'raised') {
                <button class="btn primary" (click)="acceptClaim()">Accept with credit</button>
                <button class="btn" (click)="ask('rejectClaim')">Reject</button>
              }
              @if (p.status === 'accepted') { <button class="btn" (click)="act(api.claimAction(p.docId!, 'settle'))">Mark settled</button> }
            </footer>
          }
        }
        @case ('reminder') {
          <header><span class="doc-kind">Payment reminder</span>@if (p.automatic) { <span class="pill">Automatic</span> }</header>
          <div class="amount">{{ rupees(p.outstanding) }}</div>
          <p class="muted small">{{ p.invoicesCount }} open invoice(s), oldest due {{ p.oldestDueDate | date: 'd MMM y' }}
            @if ((p.overdue ?? 0) > 0) {, {{ rupees(p.overdue) }} overdue}</p>
          @if (!distributor()) { <footer><button class="btn primary" (click)="pay.emit({ amount: p.overdue || p.outstanding! })">Pay now</button></footer> }
        }
      }
      @if (error()) { <p class="small error" role="alert">{{ error() }}</p> }
    </div>
  `,
})
export class TradeCardComponent {
  protected readonly api = inject(DocsApi);
  private readonly me = inject(MeStore);
  readonly m = input.required<ChatMessage>();
  readonly chat = input.required<Chat>();
  readonly pay = output<{ invoiceId?: string; amount: number }>();
  readonly makeInvoice = output<ChatMessage>();
  readonly orderScheme = output<ChatMessage>();
  readonly claim = output<string>();
  /** Order id: opens the order status dialog. */
  readonly track = output<string>();
  protected readonly error = signal<string | null>(null);
  protected readonly rupees = rupees;

  /** Which side the viewer is on in this chat. */
  protected readonly distributor = computed(() =>
    this.me.me()?.memberships.find(x => x.businessId === this.chat().myBusinessId)?.kind === 'distributor');
  protected readonly overdue = computed(() => {
    const p = this.m().payload;
    return !!p?.dueDate && (p.outstanding ?? 0) > 0 && p.status !== 'cancelled' && new Date(p.dueDate) < new Date(new Date().toDateString());
  });

  protected readonly steps = ['placed', 'accepted', 'billed', 'dispatched', 'delivered'];
  /** Position on the order track; -1 hides the track (rejected or cancelled orders). */
  protected readonly trackIndex = computed(() => {
    const p = this.m().payload;
    return p?.cardType === 'order' ? this.steps.indexOf(p.status ?? '') : -1;
  });
  /** Final states get a rubber stamp, like the PAID stamp on a paper bill. */
  protected readonly stamp = computed<{ text: string; tone: 'ok' | 'bad' } | null>(() => {
    const p = this.m().payload ?? {};
    const key = `${p.cardType}:${p.status}`;
    const map: Record<string, { text: string; tone: 'ok' | 'bad' }> = {
      'order:delivered': { text: 'Delivered', tone: 'ok' }, 'order:rejected': { text: 'Rejected', tone: 'bad' },
      'order:cancelled': { text: 'Cancelled', tone: 'bad' }, 'invoice:paid': { text: 'Paid', tone: 'ok' },
      'invoice:cancelled': { text: 'Cancelled', tone: 'bad' }, 'payment:confirmed': { text: 'Received', tone: 'ok' },
      'payment:rejected': { text: 'Not received', tone: 'bad' }, 'claim:settled': { text: 'Settled', tone: 'ok' },
      'claim:rejected': { text: 'Rejected', tone: 'bad' },
    };
    return map[key] ?? null;
  });

  /** Set when Marg may already have this money: the person decides before it is counted. */
  protected readonly duplicate = signal<string | null>(null);

  protected async confirmPayment(notDuplicate = false): Promise<void> {
    this.error.set(null);
    this.duplicate.set(null);
    try { await this.api.confirmPayment(this.m().payload!.docId!, notDuplicate); }
    catch (e) { if (problemCode(e) === 'possible_duplicate') this.duplicate.set(problemMessage(e)); else this.error.set(problemMessage(e)); }
  }
  protected sameAsMarg(): void { this.duplicate.set(null); void this.act(this.api.paymentAction(this.m().payload!.docId!, 'reject', ALREADY_COUNTED)); }

  protected label(s?: string): string { return STATUS[s ?? ''] ?? s ?? ''; }

  protected async act(p: Promise<unknown>): Promise<void> {
    this.error.set(null);
    try { await p; } catch (e) { this.error.set(problemMessage(e)); }
  }

  /** Actions that need a reason (the other side sees it on the card). */
  protected ask(action: 'rejectOrder' | 'disputeInvoice' | 'cancelInvoice' | 'rejectPayment' | 'rejectClaim'): void {
    const id = this.m().payload!.docId!;
    const question = {
      rejectOrder: 'Why are you rejecting this order?',
      disputeInvoice: 'What is wrong with this invoice?',
      cancelInvoice: 'Why cancel this invoice?',
      rejectPayment: 'Why are you rejecting this payment?',
      rejectClaim: 'Why are you rejecting this claim?',
    }[action];
    const r = prompt(question)?.trim();
    if (!r) return;
    void this.act({
      rejectOrder: () => this.api.orderAction(id, 'reject', r),
      disputeInvoice: () => this.api.invoiceAction(id, 'dispute', r),
      cancelInvoice: () => this.api.invoiceAction(id, 'cancel', r),
      rejectPayment: () => this.api.paymentAction(id, 'reject', r),
      rejectClaim: () => this.api.claimAction(id, 'reject', r),
    }[action]());
  }

  protected acceptClaim(): void {
    const v = prompt('Credit amount for this claim (₹). Enter 0 to accept without credit (e.g. replacement).');
    if (v === null) return;
    const n = Number(v);
    if (Number.isNaN(n) || n < 0) { this.error.set('Enter a valid amount.'); return; }
    void this.act(this.api.acceptClaim(this.m().payload!.docId!, n));
  }
}
