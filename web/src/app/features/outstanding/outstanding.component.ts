import { DatePipe } from '@angular/common';
import { Component, ElementRef, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import QRCode from 'qrcode';
import { MeStore } from '../../core/api.service';
import { OutstandingRow, PaymentRow, PaymentSettings, PaymentsPage, ReceiptReview, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { ALREADY_COUNTED, problemCode, problemMessage } from '../../core/models';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';
import { PayDialogComponent } from '../payments/pay-dialog.component';

type Tab = 'due' | 'confirm' | 'history' | 'setup';
const METHOD_LABEL: Record<string, string> = { upi: 'UPI', neft: 'NEFT', imps: 'IMPS', rtgs: 'RTGS', cheque: 'Cheque', cash: 'Cash', other: 'Other' };

/**
 * Payments, end to end. Distributor: who owes what, payments to confirm (settlement), what was collected, and a guided setup
 * (UPI, bank account, automatic reminders, credit days). Retailer: what is due to each distributor, pay in two steps, and the
 * status of every payment reported.
 */
@Component({
  selector: 'pc-outstanding',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, IconComponent, PayDialogComponent],
  template: `
    <section class="page wide payments-page">
      <header class="home-head">
        <div>
          <h1>{{ distributor() ? 'Payments' : 'Payments due' }}</h1>
          <p class="muted">{{ distributor() ? 'Collect dues, confirm what retailers paid, and let reminders do the chasing.' : 'What you owe each distributor, and the payments you reported.' }}</p>
        </div>
        @if (distributor() && canManage()) {
          <button class="btn primary" (click)="openRecord()"><pc-icon name="plus" [size]="16" />Record a payment</button>
        }
      </header>

      <div class="todo-strip pay-strip">
        <button type="button" class="todo" (click)="go('due')">
          <pc-icon name="rupee" /><span class="todo-n">{{ money(total()) }}</span><span class="todo-l">total outstanding</span>
        </button>
        <button type="button" class="todo" [class.warn]="overdue() > 0" (click)="go('due')">
          <pc-icon name="clock" /><span class="todo-n">{{ money(overdue()) }}</span><span class="todo-l">overdue</span>
        </button>
        <button type="button" class="todo" [class.hot]="(page()?.awaitingCount ?? 0) > 0" (click)="go(distributor() ? 'confirm' : 'history')">
          <pc-icon name="wallet" /><span class="todo-n">{{ money(page()?.awaitingAmount ?? 0) }}</span>
          <span class="todo-l">{{ page()?.awaitingCount ?? 0 }} payment{{ (page()?.awaitingCount ?? 0) === 1 ? '' : 's' }} {{ distributor() ? 'to confirm' : 'waiting for confirmation' }}</span>
        </button>
        <button type="button" class="todo" (click)="go('history')">
          <pc-icon name="check" /><span class="todo-n">{{ money(page()?.collectedThisMonth ?? 0) }}</span>
          <span class="todo-l">{{ distributor() ? 'collected' : 'paid' }} this month</span>
        </button>
      </div>

      @if (distributor() && canManage() && loaded() && setupLeft() > 0 && tab() !== 'setup') {
        <div class="notice-panel setup-nudge">
          <div class="notice-row">
            <pc-icon name="settings" />
            <p><strong>Finish payment setup.</strong> {{ 3 - setupLeft() }} of 3 steps done. {{ setupHint() }}</p>
            <button class="btn" (click)="go('setup')">Continue setup</button>
          </div>
        </div>
      }

      @if (reviews().length) {
        <section class="panel dup-panel" aria-label="Same payment?">
          <header class="panel-head"><h2>Is this the same payment? <span class="unread">{{ reviews().length }}</span></h2></header>
          <p class="muted small">Marg sent these receipts, and a matching payment is already here. Cash has no UTR, so please tell us. Until then the Marg receipt isn't counted.</p>
          @for (r of reviews(); track r.id) {
            <article class="dup-row">
              <div class="dup-who"><strong>{{ r.retailerName }}</strong><strong class="dup-amt">{{ money(r.amount) }}</strong></div>
              <dl><div><dt>In PharmaConnect</dt><dd>{{ r.paymentNumber }}<span class="muted small block">{{ methodLabel(r.paymentMethod) }}, {{ r.paymentDate | date: 'd MMM y' }}@if (r.paymentReference) {, {{ r.paymentReference }}}</span></dd></div>
                <div><dt>In Marg</dt><dd>{{ r.margRef }}<span class="muted small block">{{ methodLabel(r.margMethod) }}, {{ r.margDate | date: 'd MMM y' }}@if (r.margReference) {, {{ r.margReference }}}</span></dd></div></dl>
              <div class="row-actions"><button class="btn sm primary" [disabled]="busyId() === r.id" (click)="decide(r, true)">Same payment</button>
                <button class="btn sm" [disabled]="busyId() === r.id" (click)="decide(r, false)">Two payments</button></div>
            </article>
          }
        </section>
      }

      <nav class="tabs" role="tablist" aria-label="Payments">
        <button type="button" role="tab" [class.on]="tab() === 'due'" [attr.aria-selected]="tab() === 'due'" (click)="go('due')">{{ distributor() ? 'Outstanding' : 'Due' }}</button>
        @if (distributor()) {
          <button type="button" role="tab" [class.on]="tab() === 'confirm'" [attr.aria-selected]="tab() === 'confirm'" (click)="go('confirm')">To confirm
            @if ((page()?.awaitingCount ?? 0) > 0) { <span class="unread">{{ page()!.awaitingCount }}</span> }</button>
        }
        <button type="button" role="tab" [class.on]="tab() === 'history'" [attr.aria-selected]="tab() === 'history'" (click)="go('history')">{{ distributor() ? 'Collections' : 'My payments' }}</button>
        @if (distributor() && canManage()) {
          <button type="button" role="tab" [class.on]="tab() === 'setup'" [attr.aria-selected]="tab() === 'setup'" (click)="go('setup')">Setup
            @if (loaded() && setupLeft() > 0) { <span class="unread muted-badge">{{ setupLeft() }}</span> }</button>
        }
      </nav>

      <!-- ===== outstanding / due ===== -->
      @if (tab() === 'due') {
        @if (distributor()) {
          <div class="list-tools">
            <span class="muted small">{{ dueRows().length }} retailer{{ dueRows().length === 1 ? '' : 's' }} owe you. Most overdue first.</span>
            @if (overdueRows().length && canRemind()) {
              <button class="btn sm" [disabled]="bulkBusy()" (click)="remindAll()"><pc-icon name="bell" [size]="16" />Remind all {{ overdueRows().length }} overdue</button>
            }
          </div>
          <div class="resp-table due-table">
            <div class="rt-head"><span>Retailer</span><span class="num">Outstanding</span><span class="num">Overdue</span><span>Oldest due</span><span>Terms</span><span>Last reminder</span><span></span></div>
            @for (r of dueRows(); track r.partnerId) {
              <div class="rt-row" [class.is-overdue]="r.overdue > 0">
                <span class="rt-name">
                  <span class="avatar sq" [style.--hue]="hue(r.partnerName)" aria-hidden="true">{{ initials(r.partnerName) }}</span>
                  <span><strong>{{ r.partnerName }}</strong>@if (r.creditLimit && r.outstanding > r.creditLimit) { <span class="tag warn-tag">Over credit limit</span> }</span>
                </span>
                <span class="num" data-label="Outstanding"><strong>{{ money(r.outstanding) }}</strong></span>
                <span class="num" data-label="Overdue" [class.error]="r.overdue > 0">{{ r.overdue ? money(r.overdue) : '–' }}</span>
                <span data-label="Oldest due">{{ r.oldestDue ? (r.oldestDue | date: 'd MMM') : '–' }}@if (daysLate(r.oldestDue) > 0) { <span class="muted small block">{{ daysLate(r.oldestDue) }} days late</span> }</span>
                <span data-label="Terms">{{ r.creditDays }} days@if (r.creditLimit) { <span class="muted small block">limit {{ money(r.creditLimit) }}</span> }</span>
                <span data-label="Last reminder" class="muted">{{ r.lastReminderAt ? (r.lastReminderAt | date: 'd MMM, h:mm a') : 'Never' }}</span>
                <span class="rt-actions">
                  @if (r.chatId && canRemind()) { <button class="btn sm" [disabled]="busyId() === r.partnerId" (click)="remind(r)">Remind</button> }
                  @if (r.chatId && canManage()) { <button class="btn sm" (click)="openRecord(r)" title="Record a payment received">Record</button> }
                  @if (r.chatId) { <a class="icon-btn" [routerLink]="['/chats', r.chatId]" title="Open chat" aria-label="Open chat"><pc-icon name="chat" [size]="18" /></a> }
                </span>
              </div>
            } @empty {
              <div class="rt-empty"><pc-icon name="check" [size]="26" /><span>Nothing outstanding. Every bill is paid.</span></div>
            }
          </div>
        } @else {
          <div class="due-cards">
            @for (r of dueRows(); track r.partnerId) {
              <article class="due-card" [class.is-overdue]="r.overdue > 0">
                <header>
                  <span class="avatar sq" [style.--hue]="hue(r.partnerName)" aria-hidden="true">{{ initials(r.partnerName) }}</span>
                  <span><strong>{{ r.partnerName }}</strong><span class="muted small block">{{ r.creditDays }} days credit@if (r.lastPayment) {. Last paid {{ r.lastPayment | date: 'd MMM' }}}</span></span>
                </header>
                <dl>
                  <div><dt>Due</dt><dd>{{ money(r.outstanding) }}</dd></div>
                  <div><dt>Overdue</dt><dd [class.error]="r.overdue > 0">{{ r.overdue ? money(r.overdue) : '–' }}</dd></div>
                  <div><dt>Oldest bill due</dt><dd>{{ r.oldestDue ? (r.oldestDue | date: 'd MMM') : '–' }}</dd></div>
                </dl>
                <footer>
                  @if (r.chatId) {
                    <button class="btn primary" (click)="pay.open(r.chatId, r.partnerName)">Pay {{ money(r.overdue > 0 ? r.overdue : r.outstanding) }}</button>
                    <a class="btn" [routerLink]="['/chats', r.chatId]">Bills and chat</a>
                  }
                </footer>
              </article>
            } @empty {
              <div class="empty"><pc-icon name="check" [size]="26" /><div><strong>You're all paid up</strong><p class="muted">New bills from your distributors will appear here.</p></div></div>
            }
          </div>
        }
      }

      <!-- ===== to confirm (settlement) ===== -->
      @if (tab() === 'confirm' && distributor()) {
        <p class="muted small tab-intro">Retailers paid these into your UPI or bank account and told you the reference. Check your bank or UPI app, then confirm.
          A confirmed payment settles that retailer's oldest bills first, and both ledgers update straight away.</p>
        <div class="pay-list">
          @for (p of awaiting(); track p.id) {
            <article class="pay-item">
              <span class="avatar sq" [style.--hue]="hue(p.partnerName)" aria-hidden="true">{{ initials(p.partnerName) }}</span>
              <div class="pay-item-main">
                <strong>{{ p.partnerName }}</strong>
                <span class="muted small">{{ methodLabel(p.method) }}@if (p.reference) {, ref <span class="mono-ref">{{ p.reference }}</span>}. Paid {{ p.paidOn | date: 'd MMM' }}, reported {{ p.createdAt | date: 'd MMM, h:mm a' }}</span>
              </div>
              <strong class="pay-item-amt">{{ money(p.amount) }}</strong>
              <div class="pay-item-actions">
                @if (dupe()?.id === p.id) {
                  <p class="small warn-text">{{ dupe()!.text }}</p>
                  <button class="btn sm primary" [disabled]="busyId() === p.id" (click)="sameAsMarg(p)">Same payment</button>
                  <button class="btn sm" [disabled]="busyId() === p.id" (click)="confirm(p, true)">Different, confirm it</button>
                } @else if (rejecting() === p.id) {
                  <input [(ngModel)]="rejectReason" placeholder="Why? e.g. not in the bank statement" aria-label="Reason" maxlength="200" />
                  <button class="btn sm danger" [disabled]="busyId() === p.id || !rejectReason.trim()" (click)="reject(p)">Not received</button>
                  <button class="btn sm" (click)="rejecting.set(null)">Cancel</button>
                } @else {
                  <button class="btn sm primary" [disabled]="busyId() === p.id" (click)="confirm(p)">Confirm received</button>
                  <button class="btn sm" (click)="startReject(p)">Not received</button>
                }
              </div>
            </article>
          } @empty {
            <div class="rt-empty"><pc-icon name="check" [size]="26" /><span>No payments waiting. New ones appear here and in the chat.</span></div>
          }
        </div>
      }

      <!-- ===== history ===== -->
      @if (tab() === 'history') {
        <div class="list-tools">
          <div class="chips">
            <button type="button" class="chip" [class.on]="histFilter() === 'all'" (click)="histFilter.set('all')">All</button>
            <button type="button" class="chip" [class.on]="histFilter() === 'confirmed'" (click)="histFilter.set('confirmed')">Confirmed</button>
            <button type="button" class="chip" [class.on]="histFilter() === 'reported'" (click)="histFilter.set('reported')">Waiting</button>
            <button type="button" class="chip" [class.on]="histFilter() === 'rejected'" (click)="histFilter.set('rejected')">Not received</button>
          </div>
          <span class="muted small">Last 60 days</span>
        </div>
        <div class="resp-table hist-table">
          <div class="rt-head"><span>Date</span><span>{{ distributor() ? 'Retailer' : 'Distributor' }}</span><span class="num">Amount</span><span>Method</span><span>Settled bills</span><span>Status</span></div>
          @for (p of history(); track p.id) {
            <div class="rt-row">
              <span data-label="Date">{{ p.paidOn | date: 'd MMM y' }}</span>
              <span class="rt-name"><strong>{{ p.partnerName }}</strong></span>
              <span class="num" data-label="Amount"><strong>{{ money(p.amount) }}</strong></span>
              <span data-label="Method">{{ methodLabel(p.method) }}@if (p.reference) { <span class="muted small block mono-ref">{{ p.reference }}</span> }</span>
              <span data-label="Settled bills">@if (p.invoices.length) { {{ p.invoices.join(', ') }} } @else { <span class="muted">{{ p.status === 'confirmed' ? 'Advance, no open bill' : '–' }}</span> }</span>
              <span data-label="Status">
                <span class="pill" [attr.data-status]="p.status === 'confirmed' ? 'delivered' : p.status === 'reported' ? 'placed' : 'rejected'">{{ statusLabel(p) }}</span>
                @if (distributor() && p.status === 'confirmed') { <span class="small block" [class.ok]="p.inErp" [class.muted]="!p.inErp">{{ p.inErp ? 'In Marg' : 'Not in Marg yet' }}</span> }
                @if (p.rejectionReason) { <span class="small block error">{{ p.rejectionReason }}</span> }
              </span>
            </div>
          } @empty {
            <div class="rt-empty"><span class="muted">No payments in this period.</span></div>
          }
        </div>
        @if (distributor()) {
          <p class="muted small tab-intro">“Not in Marg yet” means the receipt hasn't come back from Marg. Enter it in Marg with the same UTR and the sync
            links the two, so it is never counted twice.</p>
        }
      }

      <!-- ===== setup ===== -->
      @if (tab() === 'setup' && distributor() && canManage()) {
        <ol class="setup-steps">
          <li class="setup-step" [class.done]="!!saved().upiVpa">
            <div class="setup-step-head"><span class="step-no">@if (saved().upiVpa) { <pc-icon name="check" [size]="16" /> } @else { 1 }</span>
              <div><h2>UPI ID for payments</h2><p class="muted small">Retailers tap Pay and their UPI app opens with your UPI ID and the amount filled in. Money comes straight to you.</p></div></div>
            <div class="setup-body two-col">
              <div class="stack">
                <label for="vpa">UPI ID</label>
                <input id="vpa" [(ngModel)]="settings.upiVpa" (ngModelChange)="previewQr()" placeholder="e.g. shreebalaji@okhdfcbank" autocomplete="off" />
                <label for="payee">Name shown in UPI apps</label>
                <input id="payee" [(ngModel)]="settings.upiPayeeName" (ngModelChange)="previewQr()" placeholder="Your firm's name" />
                <p class="muted small">Use your business current account's UPI ID. UPI payments are usually capped at ₹1 lakh; larger ones go by bank transfer.</p>
              </div>
              <div class="qr-preview">
                @if (testQr()) {
                  <img [src]="testQr()" alt="Test QR" width="160" height="160" />
                  <span class="muted small">Scan to send yourself ₹1 and check the name and account are right.</span>
                } @else { <span class="muted small">Enter a UPI ID to see a test QR.</span> }
              </div>
            </div>
          </li>

          <li class="setup-step" [class.done]="!!saved().bankAccountNo">
            <div class="setup-step-head"><span class="step-no">@if (saved().bankAccountNo) { <pc-icon name="check" [size]="16" /> } @else { 2 }</span>
              <div><h2>Bank account for NEFT / RTGS</h2><p class="muted small">Shown with copy buttons when a retailer pays a big amount or prefers a bank transfer. Optional.</p></div></div>
            <div class="setup-body grid-form">
              <fieldset>
                <div class="field"><label for="bname">Account name</label><input id="bname" [(ngModel)]="settings.bankAccountName" placeholder="As printed on the cheque book" /></div>
                <div class="field"><label for="bbank">Bank and branch</label><input id="bbank" [(ngModel)]="settings.bankName" placeholder="e.g. HDFC Bank, Sector 18 Noida" /></div>
                <div class="field"><label for="bacc">Account number</label><input id="bacc" [(ngModel)]="settings.bankAccountNo" inputmode="numeric" autocomplete="off" /></div>
                <div class="field"><label for="bifsc">IFSC</label><input id="bifsc" class="mono-caps" [(ngModel)]="settings.bankIfsc" maxlength="11" placeholder="HDFC0001234" /></div>
              </fieldset>
            </div>
            <div class="setup-foot"><button class="btn primary" [disabled]="savingPay()" (click)="savePay()">{{ savingPay() ? 'Saving…' : 'Save payment details' }}</button>
              <span class="muted small">Saves steps 1 and 2 together.</span></div>
          </li>

          <li class="setup-step" [class.done]="remindersSaved()">
            <div class="setup-step-head"><span class="step-no">@if (remindersSaved()) { <pc-icon name="check" [size]="16" /> } @else { 3 }</span>
              <div><h2>Automatic payment reminders</h2><p class="muted small">A polite card with the amount and a Pay button, sent in the chat on weekdays between 10 am and 7 pm. Disputed bills are skipped.</p></div></div>
            <div class="setup-body two-col">
              <div class="stack">
                <label class="check switch-row"><input type="checkbox" role="switch" [(ngModel)]="remindersOn" />Send reminders automatically</label>
                <label for="before">Start this many days before the due date</label>
                <input id="before" type="number" min="0" max="15" [(ngModel)]="daysBefore" [disabled]="!remindersOn" />
                <label for="every">Then repeat every (days) while unpaid</label>
                <input id="every" type="number" min="1" max="30" [(ngModel)]="repeatEvery" [disabled]="!remindersOn" />
                <p class="muted small">{{ reminderSummary() }}</p>
                <button class="btn primary" [disabled]="savingRem()" (click)="saveReminders()">{{ savingRem() ? 'Saving…' : 'Save reminders' }}</button>
              </div>
              <div class="reminder-preview">
                <span class="muted small">What the retailer sees in the chat</span>
                <div class="card" data-type="reminder">
                  <header><span class="doc-kind">Payment reminder</span><span class="pill">Automatic</span></header>
                  <div class="amount">₹12,400</div>
                  <p class="muted small">3 open invoices, oldest due 2 Nov, ₹6,200 overdue</p>
                  <footer><span class="btn primary sm">Pay now</span></footer>
                </div>
              </div>
            </div>
          </li>

          <li class="setup-step">
            <div class="setup-step-head"><span class="step-no"><pc-icon name="users" [size]="16" /></span>
              <div><h2>Credit terms per retailer</h2><p class="muted small">Days until a bill is due, and an optional credit limit. Bills from Marg keep Marg's due date.</p></div></div>
            <div class="resp-table terms-table">
              <div class="rt-head"><span>Retailer</span><span class="num">Credit days</span><span class="num">Credit limit (₹)</span><span></span></div>
              @for (r of allRows(); track r.partnerId) {
                <div class="rt-row">
                  <span class="rt-name"><strong>{{ r.partnerName }}</strong><span class="muted small block">Owes {{ money(r.outstanding) }}</span></span>
                  <span class="num" data-label="Credit days"><input type="number" min="0" max="365" class="pct-in" [(ngModel)]="terms[r.partnerId].days" [attr.aria-label]="'Credit days for ' + r.partnerName" /></span>
                  <span class="num" data-label="Credit limit"><input type="number" min="0" class="price-in" [(ngModel)]="terms[r.partnerId].limit" placeholder="No limit" [attr.aria-label]="'Credit limit for ' + r.partnerName" /></span>
                  <span class="rt-actions">
                    @if (termsDirty(r)) { <button class="btn sm primary" [disabled]="busyId() === r.partnerId || !r.chatId" (click)="saveTerms(r)">Save</button> }
                  </span>
                </div>
              } @empty { <div class="rt-empty"><span class="muted">Retailers appear here once you trade with them.</span></div> }
            </div>
          </li>
        </ol>
      }

      @if (toast()) { <div class="page-toast" role="status">{{ toast() }}</div> }
    </section>

    <pc-pay-dialog #pay (reported)="reload()" />

    <dialog #rec class="dialog">
      <header class="panel-head"><h2>Record a payment</h2>
        <button type="button" class="icon-btn" (click)="rec.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button></header>
      <p class="muted small">Cash, cheque or a bank transfer a retailer didn't report. It's confirmed at once and settles their oldest bills first.</p>
      <div class="stack wide">
        <label for="rr">Retailer</label>
        <select id="rr" [(ngModel)]="recChat">
          <option value="">Choose a retailer</option>
          @for (r of allRows(); track r.partnerId) { @if (r.chatId) { <option [value]="r.chatId">{{ r.partnerName }} (owes {{ money(r.outstanding) }})</option> } }
        </select>
        <div class="two">
          <span><label for="ra">Amount (₹)</label><input id="ra" type="number" min="1" step="0.01" [(ngModel)]="recAmount" /></span>
          <span><label for="rd">Received on</label><input id="rd" type="date" [(ngModel)]="recDate" [max]="today" /></span>
        </div>
        <div class="two">
          <span><label for="rm">Method</label>
            <select id="rm" [(ngModel)]="recMethod"><option value="cash">Cash</option><option value="cheque">Cheque</option><option value="neft">NEFT</option>
              <option value="imps">IMPS</option><option value="rtgs">RTGS</option><option value="upi">UPI</option></select></span>
          <span><label for="rref">Reference</label><input id="rref" [(ngModel)]="recRef" placeholder="Cheque no. or UTR" /></span>
        </div>
        @if (recError()) { <p class="status error" role="alert">{{ recError() }}</p> }
        @if (recDup()) { <p class="small">If it is the same, cancel; it is already counted. If not: <button class="btn sm" [disabled]="recBusy()" (click)="saveRecord(true)">Different payment, record it</button></p> }
        <div class="form-actions">
          <button class="btn primary" [disabled]="recBusy() || !recChat || !(recAmount > 0)" (click)="saveRecord()">{{ recBusy() ? 'Saving…' : 'Record payment' }}</button>
          <button class="btn" (click)="rec.close()">Cancel</button>
        </div>
      </div>
    </dialog>
  `,
})
export class OutstandingComponent {
  private readonly api = inject(DocsApi);
  private readonly me = inject(MeStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  @ViewChild('rec') private recDlg?: ElementRef<HTMLDialogElement>;

  protected readonly hue = avatarHue;
  protected readonly initials = initials;
  protected readonly today = new Date().toISOString().slice(0, 10);

  protected readonly business = computed(() => this.me.activeBusiness());
  protected readonly distributor = computed(() => this.business()?.kind === 'distributor');
  protected readonly canManage = computed(() => ['owner', 'admin'].includes(this.business()?.role ?? ''));
  protected readonly canRemind = computed(() => ['owner', 'admin', 'accounts'].includes(this.business()?.role ?? ''));

  protected readonly tab = signal<Tab>('due');
  protected readonly loaded = signal(false);
  protected readonly allRows = signal<OutstandingRow[]>([]);
  protected readonly page = signal<PaymentsPage | null>(null);
  protected readonly histFilter = signal<'all' | 'confirmed' | 'reported' | 'rejected'>('all');
  protected readonly busyId = signal<string | null>(null);
  protected readonly bulkBusy = signal(false);
  protected readonly rejecting = signal<string | null>(null);
  protected readonly toast = signal<string | null>(null);
  protected readonly testQr = signal<string | null>(null);
  protected readonly savingPay = signal(false);
  protected readonly savingRem = signal(false);
  protected readonly saved = signal<PaymentSettings>({});
  protected readonly remindersSaved = signal(false);
  protected rejectReason = '';

  protected readonly dueRows = computed(() => this.allRows().filter(r => r.outstanding > 0));
  protected readonly overdueRows = computed(() => this.dueRows().filter(r => r.overdue > 0 && r.chatId));
  protected readonly total = computed(() => this.dueRows().reduce((s, r) => s + r.outstanding, 0));
  protected readonly overdue = computed(() => this.dueRows().reduce((s, r) => s + r.overdue, 0));
  protected readonly awaiting = computed(() => (this.page()?.items ?? []).filter(p => p.status === 'reported'));
  protected readonly history = computed(() => {
    const f = this.histFilter();
    return (this.page()?.items ?? []).filter(p => f === 'all' || p.status === f);
  });
  /** Steps still open: UPI, bank account, automatic reminders. */
  protected readonly setupLeft = computed(() => [!this.saved().upiVpa, !this.saved().bankAccountNo, !this.remindersSaved()].filter(Boolean).length);

  // setup form state
  protected settings: PaymentSettings = {};
  protected remindersOn = false;
  protected daysBefore = 2;
  protected repeatEvery = 7;
  protected terms: Record<string, { days: number; limit: number | null }> = {};

  // record dialog
  protected recChat = '';
  protected recAmount = 0;
  protected recDate = this.today;
  protected recMethod = 'cash';
  protected recRef = '';
  protected readonly recBusy = signal(false);
  protected readonly recError = signal<string | null>(null);
  protected readonly recDup = signal(false);
  protected readonly reviews = signal<ReceiptReview[]>([]);
  /** A reported payment that Marg may already have sent. */
  protected readonly dupe = signal<{ id: string; text: string } | null>(null);

  constructor() {
    const t = this.route.snapshot.queryParamMap.get('tab') as Tab | null;
    if (t && ['due', 'confirm', 'history', 'setup'].includes(t)) this.tab.set(t);
    effect(() => {
      const b = this.business();
      untracked(() => { if (b) void this.reload(); });
    });
  }

  protected go(t: Tab): void {
    this.tab.set(t);
    void this.router.navigate([], { queryParams: { tab: t === 'due' ? null : t }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  async reload(): Promise<void> {
    const b = this.business();
    if (!b) return;
    try {
      const [rows, page] = await Promise.all([this.api.outstanding(b.businessId, true), this.api.payments(b.businessId)]);
      for (const r of rows) this.terms[r.partnerId] ??= { days: r.creditDays, limit: r.creditLimit ?? null };
      this.allRows.set(rows);
      this.page.set(page);
      this.reviews.set(b.kind === 'distributor' ? await this.api.receiptReviews(b.businessId) : []);
      if (b.kind === 'distributor' && ['owner', 'admin'].includes(b.role)) {
        const [ps, rs] = await Promise.all([this.api.paymentSettings(b.businessId), this.api.reminderSettings(b.businessId)]);
        this.settings = { ...ps };
        this.saved.set({ ...ps });
        this.remindersOn = rs.enabled; this.daysBefore = rs.daysBeforeDue; this.repeatEvery = rs.repeatEveryDays;
        this.remindersSaved.set(rs.enabled);
        void this.previewQr();
      }
    } catch (e) { this.flash(problemMessage(e)); } finally { this.loaded.set(true); }
  }

  // ---------------- helpers ----------------
  protected money(n: number | null | undefined): string {
    const v = n ?? 0;
    return Number.isInteger(v) ? '₹' + v.toLocaleString('en-IN') : rupees(v);
  }
  protected methodLabel(m: string): string { return METHOD_LABEL[m] ?? m; }
  protected statusLabel(p: PaymentRow): string {
    if (p.status === 'confirmed') return 'Confirmed';
    if (p.status === 'reported') return this.distributor() ? 'To confirm' : 'Waiting for confirmation';
    return 'Not received';
  }
  protected daysLate(iso?: string): number {
    if (!iso) return 0;
    return Math.floor((Date.now() - new Date(iso + 'T00:00:00').getTime()) / 86400000);
  }
  protected setupHint(): string {
    if (!this.saved().upiVpa) return 'Add your UPI ID so retailers can pay in one tap.';
    if (!this.remindersSaved()) return 'Turn on automatic reminders so overdue bills get chased for you.';
    return 'Add your bank account for NEFT and RTGS payments.';
  }
  protected reminderSummary(): string {
    if (!this.remindersOn) return 'Reminders are off. You can still send one from the Outstanding list or the chat.';
    const before = Math.max(0, Math.min(15, Number(this.daysBefore) || 0));
    const every = Math.max(1, Number(this.repeatEvery) || 7);
    return `A bill due on the 20th gets its first reminder on the ${20 - before}${this.suffix(20 - before)}, then every ${every} day${every === 1 ? '' : 's'} until it is paid.`;
  }
  private suffix(n: number): string { return n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'; }

  // ---------------- actions ----------------
  protected async remind(r: OutstandingRow): Promise<void> {
    if (!r.chatId) return;
    this.busyId.set(r.partnerId);
    try {
      await this.api.sendReminder(r.chatId);
      this.allRows.update(list => list.map(x => (x.partnerId === r.partnerId ? { ...x, lastReminderAt: new Date().toISOString() } : x)));
      this.flash(`Reminder sent to ${r.partnerName}.`);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.busyId.set(null); }
  }

  protected async remindAll(): Promise<void> {
    this.bulkBusy.set(true);
    let sent = 0;
    for (const r of this.overdueRows()) {
      try { await this.api.sendReminder(r.chatId!); sent++; } catch { /* keep going */ }
    }
    this.bulkBusy.set(false);
    this.flash(`Reminders sent to ${sent} retailer${sent === 1 ? '' : 's'}.`);
    void this.reload();
  }

  protected startReject(p: PaymentRow): void { this.rejecting.set(p.id); this.rejectReason = ''; }

  protected async decide(r: ReceiptReview, same: boolean): Promise<void> {
    this.busyId.set(r.id);
    try {
      await this.api.decideReceipt(r.id, same);
      this.flash(same ? `Linked. ${this.money(r.amount)} from ${r.retailerName} is counted once.` : `Both payments from ${r.retailerName} are counted.`);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.busyId.set(null); await this.reload(); }
  }

  protected async sameAsMarg(p: PaymentRow): Promise<void> {
    this.busyId.set(p.id);
    try {
      await this.api.paymentAction(p.id, 'reject', ALREADY_COUNTED);
      this.dupe.set(null);
      this.flash(`Kept the one from Marg. ${this.money(p.amount)} is counted once.`);
      await this.reload();
    } catch (e) { this.flash(problemMessage(e)); } finally { this.busyId.set(null); }
  }

  protected async confirm(p: PaymentRow, notDuplicate = false): Promise<void> {
    this.busyId.set(p.id);
    this.dupe.set(null);
    try {
      await this.api.confirmPayment(p.id, notDuplicate);
      this.flash(`${this.money(p.amount)} from ${p.partnerName} confirmed and settled against their oldest bills.`);
      await this.reload();
    } catch (e) { if (problemCode(e) === 'possible_duplicate') this.dupe.set({ id: p.id, text: problemMessage(e) }); else this.flash(problemMessage(e)); } finally { this.busyId.set(null); }
  }

  protected async reject(p: PaymentRow): Promise<void> {
    this.busyId.set(p.id);
    try {
      await this.api.paymentAction(p.id, 'reject', this.rejectReason.trim());
      this.rejecting.set(null);
      this.flash(`${p.partnerName} has been told the payment wasn't received.`);
      await this.reload();
    } catch (e) { this.flash(problemMessage(e)); } finally { this.busyId.set(null); }
  }

  protected openRecord(r?: OutstandingRow): void {
    this.recChat = r?.chatId ?? '';
    this.recAmount = r ? (r.overdue > 0 ? r.overdue : r.outstanding) : 0;
    this.recDate = this.today; this.recMethod = 'cash'; this.recRef = '';
    this.recError.set(null);
    this.recDup.set(false);
    this.recDlg?.nativeElement.showModal();
  }

  protected async saveRecord(notDuplicate = false): Promise<void> {
    this.recBusy.set(true);
    this.recDup.set(false);
    this.recError.set(null);
    try {
      await this.api.recordPayment({ chatId: this.recChat, amount: this.recAmount, method: this.recMethod, reference: this.recRef.trim() || null, paidOn: this.recDate, notDuplicate });
      this.recDlg?.nativeElement.close();
      this.flash('Payment recorded and settled.');
      await this.reload();
    } catch (e) { this.recDup.set(problemCode(e) === 'possible_duplicate'); this.recError.set(problemMessage(e)); } finally { this.recBusy.set(false); }
  }

  protected async previewQr(): Promise<void> {
    const vpa = (this.settings.upiVpa ?? '').trim();
    if (!/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(vpa)) { this.testQr.set(null); return; }
    const pn = encodeURIComponent(this.settings.upiPayeeName?.trim() || this.business()?.businessName || 'Test');
    const url = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${pn}&am=1.00&cu=INR&tn=${encodeURIComponent('PharmaConnect test')}`;
    try { this.testQr.set(await QRCode.toDataURL(url, { margin: 1, width: 320 })); } catch { this.testQr.set(null); }
  }

  protected async savePay(): Promise<void> {
    const b = this.business();
    if (!b) return;
    this.savingPay.set(true);
    try {
      const clean = (v?: string) => (v ?? '').trim() || undefined;
      const saved = await this.api.savePaymentSettings(b.businessId, {
        upiVpa: clean(this.settings.upiVpa), upiPayeeName: clean(this.settings.upiPayeeName), bankName: clean(this.settings.bankName),
        bankAccountName: clean(this.settings.bankAccountName), bankAccountNo: clean(this.settings.bankAccountNo), bankIfsc: clean(this.settings.bankIfsc),
      });
      this.settings = { ...saved };
      this.saved.set({ ...saved });
      this.flash('Payment details saved. Pay buttons now use them.');
    } catch (e) { this.flash(problemMessage(e)); } finally { this.savingPay.set(false); }
  }

  protected async saveReminders(): Promise<void> {
    const b = this.business();
    if (!b) return;
    this.savingRem.set(true);
    try {
      await this.api.setReminderSettings({
        businessId: b.businessId, enabled: this.remindersOn,
        daysBeforeDue: Math.max(0, Math.min(15, Number(this.daysBefore) || 0)), repeatEveryDays: Math.max(1, Math.min(30, Number(this.repeatEvery) || 7)),
      });
      this.remindersSaved.set(this.remindersOn);
      this.flash(this.remindersOn ? 'Automatic reminders are on.' : 'Automatic reminders are off.');
    } catch (e) { this.flash(problemMessage(e)); } finally { this.savingRem.set(false); }
  }

  protected termsDirty(r: OutstandingRow): boolean {
    const t = this.terms[r.partnerId];
    return !!t && (Number(t.days) !== r.creditDays || (Number(t.limit) || null) !== (r.creditLimit ?? null));
  }

  protected async saveTerms(r: OutstandingRow): Promise<void> {
    const t = this.terms[r.partnerId];
    if (!t || !r.chatId) return;
    this.busyId.set(r.partnerId);
    try {
      const days = Math.max(0, Math.min(365, Number(t.days) || 0));
      const limit = t.limit && Number(t.limit) > 0 ? Number(t.limit) : null;
      await this.api.setTerms(r.chatId, days, limit);
      this.allRows.update(list => list.map(x => (x.partnerId === r.partnerId ? { ...x, creditDays: days, creditLimit: limit ?? undefined } : x)));
      this.flash(`Terms for ${r.partnerName}: ${days} days${limit ? ', limit ' + this.money(limit) : ''}.`);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.busyId.set(null); }
  }

  private flash(text: string): void {
    this.toast.set(text);
    setTimeout(() => { if (this.toast() === text) this.toast.set(null); }, 4000);
  }
}
