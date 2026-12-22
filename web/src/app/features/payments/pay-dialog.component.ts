import { Component, ElementRef, ViewChild, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import QRCode from 'qrcode';
import { PayInfo, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { problemMessage } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

const METHODS = [
  { value: 'upi', label: 'UPI' }, { value: 'neft', label: 'NEFT' }, { value: 'imps', label: 'IMPS' },
  { value: 'rtgs', label: 'RTGS' }, { value: 'cheque', label: 'Cheque' }, { value: 'cash', label: 'Cash' },
];

/**
 * Two steps, in the order a chemist actually does them: pay in their own UPI or bank app, then tell the distributor.
 * Money goes straight to the distributor's account; PharmaConnect never holds it. The distributor confirms, and the
 * payment then settles the oldest bills first.
 */
@Component({
  selector: 'pc-pay-dialog',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    <dialog #dlg class="dialog pay-dialog">
      <header class="panel-head">
        <h2>Pay {{ name() }}</h2>
        <button type="button" class="icon-btn" (click)="dlg.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button>
      </header>

      @if (done()) {
        <div class="pay-done">
          <span class="pay-done-mark"><pc-icon name="check" [size]="28" /></span>
          <h3>Payment reported</h3>
          <p class="muted">{{ name() }} will check their account and confirm. Your bills update as soon as they do.</p>
          <button class="btn primary" (click)="dlg.close()">Done</button>
        </div>
      } @else {
        <ol class="pay-steps" aria-label="Steps">
          <li [class.on]="step() === 1" [class.done]="step() > 1"><span>1</span>Pay</li>
          <li [class.on]="step() === 2"><span>2</span>Tell {{ short() }}</li>
        </ol>

        @if (loading()) { <p class="muted">Getting payment details…</p> }
        @if (info(); as pi) {
          @if (step() === 1) {
            <label class="pay-amount-label" for="pamt">Amount</label>
            <div class="pay-amount"><span>₹</span><input id="pamt" type="number" min="1" step="0.01" [(ngModel)]="amount" (ngModelChange)="amountChanged()" /></div>
            <p class="muted small">{{ pi.amount > 0 ? 'Filled in with what is due now (' + rupees(pi.amount) + '). Change it to pay part.' : 'Nothing is due right now.' }}</p>

            @if (upiUrl()) {
              <div class="pay-methods">
                <div class="pay-upi">
                  <a class="btn primary lg upi-btn" [href]="upiUrl()">Pay {{ rupees(amount) }} with a UPI app</a>
                  <p class="muted small">On your phone this opens PhonePe, Google Pay, Paytm or BHIM with the amount filled in.</p>
                </div>
                @if (qr()) {
                  <div class="pay-qr">
                    <img [src]="qr()" alt="UPI QR code" width="180" height="180" />
                    <span class="muted small">On a computer? Scan with your phone's UPI app.</span>
                  </div>
                }
              </div>
            } @else if (pi.note) {
              <p class="notice-inline">{{ pi.note }}</p>
            }

            @if (pi.bank; as b) {
              <div class="bank-box">
                <strong>Bank transfer (NEFT / IMPS / RTGS)</strong>
                <dl>
                  <div><dt>Account name</dt><dd>{{ b.accountName }}</dd></div>
                  <div><dt>Account number</dt><dd>{{ b.accountNo }} <button type="button" class="link small" (click)="copy(b.accountNo)">Copy</button></dd></div>
                  <div><dt>IFSC</dt><dd>{{ b.ifsc }} <button type="button" class="link small" (click)="copy(b.ifsc)">Copy</button></dd></div>
                  @if (b.bankName) { <div><dt>Bank</dt><dd>{{ b.bankName }}</dd></div> }
                </dl>
              </div>
            }
            <div class="form-actions">
              <button class="btn primary" (click)="step.set(2)" [disabled]="!(amount > 0)">I've paid, next</button>
              <span class="muted small">You can also pay in cash or by cheque and report it.</span>
            </div>
          } @else {
            <div class="two">
              <span><label for="pmethod">How you paid</label>
                <select id="pmethod" [(ngModel)]="method">@for (m of methods; track m.value) { <option [value]="m.value">{{ m.label }}</option> }</select></span>
              <span><label for="pdate">Paid on</label><input id="pdate" type="date" [(ngModel)]="paidOn" [max]="today" /></span>
            </div>
            <label for="pref">{{ refLabel() }}</label>
            <input id="pref" [(ngModel)]="reference" [placeholder]="refHint()" autocomplete="off" maxlength="40" />
            <p class="muted small">{{ method === 'upi' ? 'Find the 12-digit UTR or UPI reference in your UPI app’s payment history.' : method === 'cash' ? 'Add who you handed it to, if you like.' : 'This helps them find the payment in their bank statement.' }}</p>
            <div class="pay-summary"><span>Reporting</span><strong>{{ rupees(amount) }}</strong><span>to {{ name() }}</span></div>
            <div class="form-actions">
              <button class="btn" (click)="step.set(1)">Back</button>
              <button class="btn primary" (click)="report()" [disabled]="busy() || !canReport()">{{ busy() ? 'Sending…' : 'Report payment' }}</button>
            </div>
          }
        }
        @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
      }
    </dialog>
  `,
})
export class PayDialogComponent {
  private readonly api = inject(DocsApi);
  readonly reported = output<void>();
  @ViewChild('dlg') private dlg?: ElementRef<HTMLDialogElement>;

  protected readonly rupees = rupees;
  protected readonly methods = METHODS;
  protected readonly name = signal('');
  protected readonly info = signal<PayInfo | null>(null);
  protected readonly qr = signal<string | null>(null);
  protected readonly upiUrl = signal<string | null>(null);
  protected readonly step = signal(1);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly done = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly today = new Date().toISOString().slice(0, 10);
  protected amount = 0;
  protected method = 'upi';
  protected reference = '';
  protected paidOn = this.today;
  private chatId = '';

  protected short(): string { return this.name().split(' ')[0] || 'them'; }

  async open(chatId: string, distributorName: string, amount?: number): Promise<void> {
    this.chatId = chatId;
    this.name.set(distributorName);
    this.step.set(1);
    this.done.set(false);
    this.error.set(null);
    this.info.set(null);
    this.qr.set(null);
    this.upiUrl.set(null);
    this.reference = '';
    this.paidOn = this.today;
    this.dlg?.nativeElement.showModal();
    this.loading.set(true);
    try {
      const pi = await this.api.ledgerPay(chatId);
      this.info.set(pi);
      this.amount = Math.round((amount ?? pi.amount) * 100) / 100;
      this.method = pi.upiUrl ? 'upi' : pi.bank ? 'neft' : 'upi';
      await this.amountChanged();
    } catch (e) { this.error.set(problemMessage(e)); } finally { this.loading.set(false); }
  }

  /** The server's UPI link is for the full due amount; for part payments only the "am" value changes. */
  protected async amountChanged(): Promise<void> {
    const base = this.info()?.upiUrl;
    if (!base || !(this.amount > 0) || this.amount > 100000) { this.upiUrl.set(null); this.qr.set(null); return; }
    const url = base.replace(/([?&]am=)[^&]*/, `$1${this.amount.toFixed(2)}`);
    this.upiUrl.set(url);
    try { this.qr.set(await QRCode.toDataURL(url, { margin: 1, width: 360 })); } catch { this.qr.set(null); }
  }

  protected refLabel(): string {
    return ({ upi: 'UTR / UPI reference', neft: 'NEFT UTR', imps: 'IMPS reference', rtgs: 'RTGS UTR', cheque: 'Cheque number', cash: 'Note (optional)' } as Record<string, string>)[this.method] ?? 'Reference';
  }
  protected refHint(): string { return this.method === 'upi' ? 'e.g. 431298765012' : this.method === 'cheque' ? 'e.g. 004512' : ''; }
  protected canReport(): boolean {
    if (!(this.amount > 0) || !this.paidOn) return false;
    return this.method === 'cash' || this.reference.trim().length >= 4;
  }

  protected async report(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.api.reportPayment({
        chatId: this.chatId, amount: this.amount, method: this.method, reference: this.reference.trim() || null, paidOn: this.paidOn,
      });
      this.done.set(true);
      this.reported.emit();
    } catch (e) { this.error.set(problemMessage(e)); } finally { this.busy.set(false); }
  }

  protected copy(text: string): void { void navigator.clipboard?.writeText(text).catch(() => {}); }
}
