import { Component, ElementRef, ViewChild, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { MeStore } from '../../core/api.service';
import { Chat, ChatMessage, PayInfo, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { ErpApi, MatchCandidate } from '../../core/chat/erp.api';
import { problemCode, problemMessage } from '../../core/models';

type Mode = 'order' | 'invoice' | 'payment' | 'claim' | 'scheme' | 'pay';
interface Line { name: string; qty: number | null; unit: string; batch: string; amount: number | null; }

/** One dialog for every trade form. Each form only collects what the card needs; the server validates everything. */
@Component({
  selector: 'pc-trade-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <dialog #dlg class="dialog trade-dialog">
      <form class="stack" (ngSubmit)="submit()">
        @switch (mode()) {
          @case ('order') {
            <h2>Place order with {{ chat().title }}</h2>
            @for (l of lines; track $index; let i = $index) {
              <div class="line-row">
                <input [name]="'n' + i" [(ngModel)]="l.name" placeholder="Medicine name" aria-label="Medicine name" />
                <input [name]="'q' + i" type="number" min="1" [(ngModel)]="l.qty" placeholder="Qty" aria-label="Quantity" />
                <input [name]="'u' + i" [(ngModel)]="l.unit" placeholder="strip / box" aria-label="Unit" />
              </div>
            }
            <button type="button" class="link" (click)="addLine()">Add another item</button>
            <label for="onotes">Note for the distributor <span class="muted">(optional)</span></label>
            <input id="onotes" name="onotes" [(ngModel)]="notes" placeholder="e.g. Deliver before 6 pm" />
          }
          @case ('invoice') {
            <h2>Send invoice to {{ chat().title }}</h2>
            @if (orderNumber()) { <p class="muted small">For order {{ orderNumber() }}</p> }
            <label for="inum">Invoice number</label><input id="inum" name="inum" [(ngModel)]="invNumber" required />
            <div class="two">
              <span><label for="idate">Invoice date</label><input id="idate" name="idate" type="date" [(ngModel)]="invDate" required /></span>
              <span><label for="idue">Due date <span class="muted">(optional)</span></label><input id="idue" name="idue" type="date" [(ngModel)]="dueDate" /></span>
            </div>
            <div class="two">
              <span><label for="itax">Taxable value (₹)</label><input id="itax" name="itax" type="number" step="0.01" [(ngModel)]="taxable" /></span>
              <span><label for="igst">GST (₹)</label><input id="igst" name="igst" type="number" step="0.01" [(ngModel)]="tax" /></span>
            </div>
            <p class="small">Total {{ rupees((taxable ?? 0) + (tax ?? 0)) }}</p>
            <label class="btn file-btn">{{ file?.name ?? 'Attach invoice PDF' }}
              <input type="file" class="sr-only" accept="application/pdf" (change)="file = $any($event.target).files?.[0] ?? null" /></label>
          }
          @case ('payment') {
            <h2>{{ distributor() ? 'Record payment received' : 'Report a payment' }}</h2>
            <label for="pamt">Amount (₹)</label><input id="pamt" name="pamt" type="number" step="0.01" [(ngModel)]="amount" required />
            <label for="pmeth">Paid by</label>
            <select id="pmeth" name="pmeth" [(ngModel)]="method">
              <option value="upi">UPI</option><option value="neft">NEFT</option><option value="rtgs">RTGS</option><option value="imps">IMPS</option>
              <option value="cheque">Cheque</option><option value="cash">Cash</option><option value="other">Other</option>
            </select>
            @if (method !== 'cash') {
              <label for="pref">{{ method === 'upi' ? 'UPI transaction ID (12 digits)' : method === 'cheque' ? 'Cheque number' : 'Bank reference (UTR)' }}</label>
              <input id="pref" name="pref" [(ngModel)]="reference" [attr.inputmode]="method === 'upi' ? 'numeric' : null" />
            }
            <label for="pdate">Paid on</label><input id="pdate" name="pdate" type="date" [(ngModel)]="paidOn" />
            @if (!distributor()) { <p class="muted small">{{ chat().title }} confirms it once the money reaches their account.</p> }
          }
          @case ('claim') {
            <h2>Raise a claim with {{ chat().title }}</h2>
            <label for="ctype">What happened?</label>
            <select id="ctype" name="ctype" [(ngModel)]="claimType">
              <option value="breakage">Breakage</option><option value="expiry">Expired / near expiry</option><option value="short_supply">Short supply</option>
              <option value="wrong_item">Wrong item</option><option value="damaged">Damaged packaging</option><option value="rate_difference">Rate difference</option>
              <option value="other">Other</option>
            </select>
            @if (!invoiceIds.length) {
              <label for="cinv">Invoice number <span class="muted">(optional; or use "Raise claim" on the invoice card)</span></label>
              <input id="cinv" name="cinv" [(ngModel)]="claimInvoiceNumber" placeholder="Helps the distributor find it" />
            }
            @for (l of lines; track $index; let i = $index) {
              <div class="line-row">
                <input [name]="'cn' + i" [(ngModel)]="l.name" placeholder="Medicine" aria-label="Medicine" />
                <input [name]="'cb' + i" [(ngModel)]="l.batch" placeholder="Batch" aria-label="Batch" />
                <input [name]="'cq' + i" type="number" min="1" [(ngModel)]="l.qty" placeholder="Qty" aria-label="Quantity" />
              </div>
            }
            <button type="button" class="link" (click)="addLine()">Add another item</button>
            <label class="btn file-btn">{{ photos.length ? photos.length + ' photo(s) selected' : 'Add photos' }}
              <input type="file" class="sr-only" accept="image/*" multiple (change)="photos = toArray($any($event.target).files)" /></label>
            <input name="cnotes" [(ngModel)]="notes" placeholder="Details (optional)" aria-label="Details" />
          }
          @case ('scheme') {
            <h2>Send a scheme to {{ chat().title }}</h2>
            <label for="sprod">Product</label><input id="sprod" name="sprod" [(ngModel)]="product" placeholder="e.g. Dolo 650" />
            <label for="sitem">Item in your stock list <span class="muted">(needed to show it in the catalog)</span></label>
            <div class="line-find">
              <input id="sitem" name="sitem" [(ngModel)]="itemQuery" placeholder="Search your items" (keydown.enter)="$event.preventDefault(); findItem()" />
              <button type="button" class="btn" [disabled]="itemQuery.trim().length < 2" (click)="findItem()">Find</button>
            </div>
            @if (schemeItem; as it) { <p class="small">Selected: <strong>{{ it.name }}</strong>&ngsp;<button type="button" class="link" (click)="schemeItem = null">Remove</button></p> }
            @else if (itemHits.length) {
              <div class="chips">@for (h of itemHits; track h.itemCode) { <button type="button" class="chip" (click)="pickItem(h)">{{ h.name }}@if (h.pack) { <span>{{ h.pack }}</span> }</button> }</div>
            } @else if (itemSearched) { <p class="muted small">No match in your Marg item list.</p> }
            @if (schemeItem) {
              <div class="two">
                <span><label for="sbuy">Buy</label><input id="sbuy" name="sbuy" type="number" min="1" [(ngModel)]="buyQty" (ngModelChange)="fillScheme()" /></span>
                <span><label for="sfree">Get free</label><input id="sfree" name="sfree" type="number" min="1" [(ngModel)]="freeQty" (ngModelChange)="fillScheme()" /></span>
              </div>
              <p class="muted small">All your chemists will see this scheme in the catalog, and free goods are added in their cart.</p>
            }
            <label for="stext">Scheme</label><input id="stext" name="stext" [(ngModel)]="schemeText" placeholder="e.g. 10+1, or 5% extra" />
            <div class="two">
              <span><label for="sptr">PTR (₹)</label><input id="sptr" name="sptr" type="number" step="0.01" [(ngModel)]="ptr" /></span>
              <span><label for="smin">Min quantity</label><input id="smin" name="smin" type="number" [(ngModel)]="minQty" /></span>
            </div>
            <label for="sto">Valid till</label><input id="sto" name="sto" type="date" [(ngModel)]="validTo" />
          }
          @case ('pay') {
            <h2>Pay {{ payInfo()?.payeeName }}</h2>
            @if (payInfo(); as pi) {
              <div class="amount">{{ rupees(pi.amount) }}</div>
              @if (pi.upiAvailable) {
                <p class="small">Scan with any UPI app on your phone (PhonePe, Google Pay, Paytm, BHIM).</p>
                @if (qr()) { <img class="qr" [src]="qr()" alt="UPI payment QR code" /> }
                <a class="btn" [href]="pi.upiUrl">Open UPI app</a>
                <p class="muted small">After paying, report the 12-digit UPI transaction ID so the distributor can confirm it.</p>
              } @else { <p>{{ pi.note }}</p> }
            }
          }
        }
        @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
        @if (maybeDuplicate()) { <p class="small">If it is the same, close this; it is already counted. If not: <button type="button" class="btn sm" [disabled]="busy()" (click)="submit(true)">Different payment, record it</button></p> }
        <div class="row-actions">
          <button type="button" class="btn" (click)="dlg.close()">{{ mode() === 'pay' ? 'Close' : 'Cancel' }}</button>
          @if (mode() === 'pay') { <button type="button" class="btn primary" (click)="reportAfterPay()">I've paid</button> }
          @else { <button class="btn primary" [disabled]="busy()">{{ submitLabel() }}</button> }
        </div>
      </form>
    </dialog>
  `,
})
export class TradeDialogComponent {
  private readonly api = inject(DocsApi);
  private readonly erp = inject(ErpApi);
  private readonly me = inject(MeStore);
  readonly chat = input.required<Chat>();
  @ViewChild('dlg', { static: true }) private dlg!: ElementRef<HTMLDialogElement>;
  protected readonly mode = signal<Mode>('order');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly payInfo = signal<PayInfo | null>(null);
  protected readonly qr = signal<string | null>(null);
  protected readonly orderNumber = signal<string | null>(null);
  protected readonly rupees = rupees;
  protected readonly distributor = computed(() =>
    this.me.me()?.memberships.find(x => x.businessId === this.chat().myBusinessId)?.kind === 'distributor');
  protected readonly submitLabel = computed(() => ({
    order: 'Place order', invoice: 'Send invoice', payment: this.distributor() ? 'Record payment' : 'Report payment',
    claim: 'Raise claim', scheme: 'Send scheme', pay: '',
  })[this.mode()]);

  protected lines: Line[] = [];
  protected notes = ''; protected invNumber = ''; protected invDate = today(); protected dueDate = '';
  protected taxable: number | null = null; protected tax: number | null = null; protected file: File | null = null;
  protected amount: number | null = null; protected method = 'upi'; protected reference = ''; protected paidOn = today();
  protected claimType = 'breakage'; protected claimInvoiceNumber = ''; protected photos: File[] = [];
  protected product = ''; protected schemeText = ''; protected ptr: number | null = null; protected minQty: number | null = null; protected validTo = '';
  protected itemQuery = ''; protected itemHits: MatchCandidate[] = []; protected itemSearched = false; protected schemeItem: MatchCandidate | null = null;
  protected buyQty: number | null = null; protected freeQty: number | null = null;
  private orderId: string | null = null;
  protected invoiceIds: string[] = [];

  open(mode: Mode, opts: { order?: ChatMessage; scheme?: ChatMessage; invoiceId?: string; amount?: number } = {}): void {
    this.mode.set(mode);
    this.error.set(null);
    this.busy.set(false);
    this.maybeDuplicate.set(false);
    this.lines = [blank()];
    this.notes = this.reference = this.invNumber = this.dueDate = this.claimInvoiceNumber = '';
    this.file = null; this.photos = []; this.taxable = this.tax = null;
    this.amount = opts.amount ?? null;
    this.invoiceIds = opts.invoiceId ? [opts.invoiceId] : [];
    this.orderId = opts.order?.payload?.docId ?? null;
    this.orderNumber.set(opts.order?.payload?.number ?? null);
    if (opts.scheme?.payload) {
      const s = opts.scheme.payload;
      this.lines = [{ ...blank(), name: s.product ?? '', qty: s.minQty ?? null }];
      this.notes = `Scheme: ${s.schemeText}`;
    }
    this.product = this.schemeText = this.validTo = this.itemQuery = '';
    this.ptr = this.minQty = this.buyQty = this.freeQty = null;
    this.itemHits = []; this.itemSearched = false; this.schemeItem = null;
    if (mode === 'pay') void this.loadPay(opts.invoiceId);
    this.dlg.nativeElement.showModal();
  }

  protected async findItem(): Promise<void> {
    const q = this.itemQuery.trim();
    if (q.length < 2) return;
    this.error.set(null);
    try {
      this.itemHits = (await this.erp.searchItems(this.chat().id, q)).filter(h => h.source === 'distributor').slice(0, 5);
      this.itemSearched = true;
      this.schemeItem = null;
    } catch (e) { this.error.set(problemMessage(e)); }
  }
  protected pickItem(h: MatchCandidate): void {
    this.schemeItem = h;
    if (!this.product.trim()) this.product = h.name;
    this.ptr ??= h.ptr ?? null;
  }
  /** Buy 10, get 1 writes "10+1" for them, unless they typed their own wording. */
  protected fillScheme(): void {
    if (this.buyQty && this.freeQty && (!this.schemeText.trim() || /^\d+\+\d+$/.test(this.schemeText.trim()))) this.schemeText = `${this.buyQty}+${this.freeQty}`;
  }

  protected addLine(): void { this.lines.push(blank()); }
  protected toArray(list: FileList | null): File[] { return list ? Array.from(list).slice(0, 6) : []; }

  private async loadPay(invoiceId?: string): Promise<void> {
    this.payInfo.set(null);
    this.qr.set(null);
    try {
      const info = invoiceId ? await this.api.invoicePay(invoiceId) : await this.api.ledgerPay(this.chat().id);
      this.payInfo.set(info);
      this.amount = info.amount;
      if (info.upiUrl) this.qr.set(await QRCode.toDataURL(info.upiUrl, { margin: 1, width: 220 }));
    } catch (e) { this.error.set(problemMessage(e)); }
  }

  protected reportAfterPay(): void {
    const amount = this.amount;
    const ids = this.invoiceIds;
    this.open('payment', { amount: amount ?? undefined, invoiceId: ids[0] });
    this.method = 'upi';
  }

  protected readonly maybeDuplicate = signal(false);

  protected async submit(notDuplicate = false): Promise<void> {
    const chatId = this.chat().id;
    this.busy.set(true);
    this.error.set(null);
    this.maybeDuplicate.set(false);
    try {
      switch (this.mode()) {
        case 'order': {
          const lines = this.lines.filter(l => l.name.trim() && l.qty).map(l => ({ name: l.name.trim(), qty: Number(l.qty), unit: l.unit.trim() || undefined }));
          await this.api.placeOrder(chatId, lines, this.notes.trim() || undefined);
          break;
        }
        case 'invoice': {
          const up = this.file ? await this.api.upload(chatId, this.file) : null;
          const taxable = Number(this.taxable ?? 0), tax = Number(this.tax ?? 0);
          await this.api.createInvoice({
            chatId, number: this.invNumber, invoiceDate: this.invDate, dueDate: this.dueDate || null, taxable, tax,
            total: Math.round((taxable + tax) * 100) / 100, mediaPath: up?.mediaPath, fileName: this.file?.name, orderId: this.orderId,
          });
          break;
        }
        case 'payment': {
          const body = { chatId, amount: Number(this.amount), method: this.method, reference: this.reference.trim() || null, paidOn: this.paidOn, invoiceIds: this.invoiceIds, notDuplicate };
          await (this.distributor() ? this.api.recordPayment(body) : this.api.reportPayment(body));
          break;
        }
        case 'claim': {
          const photoPaths: string[] = [];
          for (const f of this.photos) photoPaths.push((await this.api.upload(chatId, f)).mediaPath);
          const lines = this.lines.filter(l => l.name.trim() && l.qty).map(l => ({ name: l.name.trim(), batch: l.batch.trim() || null, qty: Number(l.qty) }));
          await this.api.raiseClaim({
            chatId, type: this.claimType, lines, photos: photoPaths, invoiceId: this.invoiceIds[0] ?? null,
            notes: [this.claimInvoiceNumber && `Invoice ${this.claimInvoiceNumber}`, this.notes].filter(Boolean).join('. ') || null,
          });
          break;
        }
        case 'scheme':
          await this.api.createScheme({
            businessId: this.chat().myBusinessId, chatId, product: this.product, schemeText: this.schemeText,
            ptr: this.ptr, minQty: this.minQty, validTo: this.validTo || null,
            itemCode: this.schemeItem?.itemCode ?? null, buyQty: this.schemeItem ? this.buyQty || null : null, freeQty: this.schemeItem ? this.freeQty || null : null,
          });
          break;
      }
      this.dlg.nativeElement.close();
    } catch (e) {
      this.maybeDuplicate.set(problemCode(e) === 'possible_duplicate');
      this.error.set(problemMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}

function blank(): Line { return { name: '', qty: null, unit: '', batch: '', amount: null }; }
function today(): string { return new Date().toLocaleDateString('en-CA'); } // yyyy-mm-dd in local time
