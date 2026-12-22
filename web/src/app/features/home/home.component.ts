import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CatalogApi, OrderRules } from '../../core/catalog.api';
import { Component, ElementRef, OnInit, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { Api, MeStore } from '../../core/api.service';
import { rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { Feedback } from '../../core/feedback';
import { HomeData, MyInvite, QueueItem, WorkQueue, problemMessage, roleLabel } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';
import { StatusBadgeComponent } from '../business/status-badge.component';

const ORDER_STEPS = ['placed', 'accepted', 'billed', 'dispatched', 'delivered'];
const QUEUE_ICON: Record<string, string> = {
  order: 'box', payment: 'wallet', photo: 'camera', dispatch: 'truck', claim: 'undo', overdue: 'clock',
};
const QUEUE_ACTION: Record<string, string> = {
  accept: 'Review order', confirm: 'Check payment', convert: 'Make order', dispatch: 'Dispatch', review: 'Review claim', remind: 'Send reminder',
};
const QUEUE_FILTERS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'order', label: 'New orders' }, { key: 'payment', label: 'Payments' },
  { key: 'photo', label: 'Photos and voice' }, { key: 'dispatch', label: 'To dispatch' }, { key: 'claim', label: 'Returns' },
  { key: 'overdue', label: 'Overdue' },
];

@Component({
  selector: 'pc-home',
  standalone: true,
  imports: [RouterLink, DatePipe, FormsModule, StatusBadgeComponent, IconComponent],
  template: `
    <section class="page wide">
      <header class="home-head">
        <div>
          <h1>Namaste{{ firstName() ? ', ' + firstName() : '' }}</h1>
          <p class="muted">{{ today | date: 'EEEE, d MMMM' }}@if (biz(); as b) {. You're working as {{ b.businessName }}.}</p>
        </div>
        @if (biz()) { <a class="btn" routerLink="/chats"><pc-icon name="chat" [size]="18" />Open chats</a> }
      </header>

      @if (invites().length) {
        <div class="notice-panel">
          @for (i of invites(); track i.id) {
            <div class="notice-row">
              <pc-icon name="users" />
              <p>{{ i.invitedByName ?? 'The owner' }} invited you to <strong>{{ i.businessName }}</strong> as {{ roleLabel(i.role) }}.</p>
              <span class="row-actions">
                <button class="btn" [disabled]="fb.busy()" (click)="decline(i)">Decline</button>
                <button class="btn primary" [disabled]="fb.busy()" (click)="accept(i)">Join team</button>
              </span>
            </div>
          }
        </div>
      }

      @if (!biz()) {
        @if (store.me()?.platformRole === 'admin') {
          <div class="empty">
            <pc-icon name="chart" [size]="28" />
            <div><strong>You're signed in as a platform admin</strong>
              <p class="muted">Review licences, businesses and reports from the admin panel.</p></div>
            <a class="btn primary" routerLink="/admin">Open admin panel</a>
          </div>
        } @else {
          <div class="empty">
            <pc-icon name="building" [size]="28" />
            <div><strong>Register your business to start trading</strong>
              <p class="muted">Add your medical store or distribution firm with its GSTIN and drug licence. If your employer already uses
                PharmaConnect, ask them to invite your mobile number instead.</p></div>
            <a class="btn primary" routerLink="/business/new">Register a business</a>
          </div>
        }
      }

      @if (loading()) {
        <div class="skeleton-grid" aria-label="Loading"><span></span><span></span><span></span><span></span></div>
      }
      @if (loadError()) { <p class="status error" role="alert">{{ loadError() }} <button class="link" (click)="reload()">Try again</button></p> }

      <!-- ===== Distributor ===== -->
      @if (home()?.distributor; as d) {
        <div class="todo-strip">
          <button type="button" class="todo" [class.hot]="d.ordersToAccept > 0" (click)="queueFilter.set('order')">
            <pc-icon name="box" /><span class="todo-n">{{ d.ordersToAccept }}</span><span class="todo-l">orders to accept</span>
          </button>
          <button type="button" class="todo" [class.hot]="d.paymentsToConfirm > 0" (click)="queueFilter.set('payment')">
            <pc-icon name="wallet" /><span class="todo-n">{{ d.paymentsToConfirm }}</span><span class="todo-l">payments to confirm</span>
          </button>
          <button type="button" class="todo" [class.hot]="d.returnsToReview > 0" (click)="queueFilter.set('claim')">
            <pc-icon name="undo" /><span class="todo-n">{{ d.returnsToReview }}</span><span class="todo-l">returns to review</span>
          </button>
          <a class="todo" routerLink="/outstanding" [class.warn]="d.overdue > 0">
            <pc-icon name="rupee" /><span class="todo-n">{{ rupees(d.overdue) }}</span>
            <span class="todo-l">overdue from {{ d.overdueRetailers }} chemist{{ d.overdueRetailers === 1 ? '' : 's' }}</span>
          </a>
        </div>
        <p class="muted small home-meta">
          {{ rupees(d.dueToday) }} falls due today.
          @if (biz()?.role === 'owner' || biz()?.role === 'admin') {
            <a routerLink="/erp">Marg ERP: {{ d.margConnectorsOnline > 0 ? d.margConnectorsOnline + ' connector online' : 'not connected' }}</a>
          }
        </p>

        @if (queue(); as q) {
          <section class="panel">
            <header class="panel-head">
              <h2>Work queue</h2>
              <div class="chips" role="tablist" aria-label="Filter the work queue">
                @for (f of filters; track f.key) {
                  @if (f.key === 'all' || (q.counts[f.key] ?? 0) > 0) {
                    <button type="button" role="tab" class="chip" [class.on]="queueFilter() === f.key" [attr.aria-selected]="queueFilter() === f.key"
                            (click)="queueFilter.set(f.key)">{{ f.label }}@if (f.key !== 'all') { <span>{{ q.counts[f.key] }}</span> }</button>
                  }
                }
              </div>
            </header>
            <ul class="queue">
              @for (it of queueItems(); track it.key) {
                <li class="queue-row" [attr.data-kind]="it.kind">
                  <span class="queue-icon"><pc-icon [name]="icon(it.kind)" /></span>
                  <a class="queue-main" [routerLink]="['/chats', it.chatId]">
                    <strong>{{ it.retailerName }}</strong>
                    <span>{{ it.title }}@if (it.subtitle) { <span class="muted">. {{ it.subtitle }}</span> }</span>
                  </a>
                  <span class="queue-amt">@if (it.amount != null) { {{ rupees(it.amount) }} }</span>
                  <time class="muted small" [title]="it.at | date: 'd MMM y, h:mm a'">{{ ago(it.at) }}</time>
                  <span class="row-actions">
                    @if (it.action === 'remind') {
                      <button class="btn" [disabled]="busyKey() === it.key" (click)="remind(it)">{{ actionLabel(it.action) }}</button>
                    } @else {
                      <a class="btn primary" [routerLink]="['/chats', it.chatId]">{{ actionLabel(it.action) }}</a>
                    }
                    @if (it.key.startsWith('msg:')) {
                      <button class="icon-btn" title="Not an order, remove from queue" aria-label="Remove from queue" (click)="dismiss(it)"><pc-icon name="close" [size]="16" /></button>
                    }
                  </span>
                </li>
              } @empty {
                <li class="queue-empty"><pc-icon name="check" [size]="28" /><span>Nothing waiting. New orders, payments and returns will show up here.</span></li>
              }
            </ul>
          </section>
        }

        @if (rules(); as ru) {
          <div class="rules-card" [class.on]="ru.autoAccept">
            <pc-icon name="check" />
            <p>@if (ru.autoAccept) { <strong>Zero-touch orders are on.</strong> In-stock orders from chemists with nothing overdue@if (ru.maxOrderValue) { , up to {{ rupees(ru.maxOrderValue) }},} are accepted the moment they're placed and go straight to Marg. }
              @else { <strong>Zero-touch orders are off.</strong> Turn them on and routine in-stock orders skip the queue and go straight to Marg. }</p>
            @if (canRules()) { <button class="btn sm" (click)="openRules()">{{ ru.autoAccept ? 'Change rules' : 'Set up' }}</button> }
          </div>
        }
      }

      <!-- ===== Retailer ===== -->
      @if (home()?.retailer; as r) {
        <div class="money-band" [class.warn]="r.totalOverdue > 0">
          <div><span class="muted small">Total due to distributors</span><strong>{{ rupees(r.totalDue) }}</strong></div>
          <div><span class="muted small">Overdue</span><strong [class.error]="r.totalOverdue > 0">{{ rupees(r.totalOverdue) }}</strong></div>
          @if (r.oldestOverdue; as o) {
            <div class="money-callout">
              <span class="small">Bill {{ o.number }} from {{ o.distributorName }} is {{ o.daysOverdue }} days overdue ({{ rupees(o.amount) }}).</span>
              <a class="btn primary" [routerLink]="['/chats', o.chatId]">Pay now</a>
            </div>
          } @else {
            <a class="btn" routerLink="/outstanding">See all bills</a>
          }
        </div>

        @if (r.expiry.items > 0) {
          <a class="ex-home" routerLink="/expiry"><pc-icon name="calendar" />
            <span><strong>{{ r.expiry.items }} batch{{ r.expiry.items === 1 ? '' : 'es' }} expired or expiring within 60 days</strong><span class="small">{{ r.expiry.examples.join(', ') }}</span></span>
            <span class="btn sm">Check and return</span></a>
        }

        <div class="home-cols">
          <section class="panel">
            <header class="panel-head"><h2>Orders on the way</h2></header>
            <ul class="plain-list">
              @for (o of r.activeOrders; track o.id) {
                <li>
                  <a [routerLink]="['/chats', o.chatId]" class="order-line">
                    <span><strong>{{ o.number }}</strong>&ngsp;<span class="muted">from {{ o.distributorName }}, {{ o.items }} item{{ o.items === 1 ? '' : 's' }}</span></span>
                    <span class="mini-track" [attr.aria-label]="'Status: ' + o.status">
                      @for (s of steps; track s; let i = $index) { <i [class.done]="stepIndex(o.status) >= i"></i> }
                    </span>
                    <span class="pill" [attr.data-status]="o.status">{{ statusLabel(o.status) }}</span>
                  </a>
                </li>
              } @empty { <li class="muted">No open orders. Place one from any distributor's chat.</li> }
            </ul>
          </section>

          <section class="panel">
            <header class="panel-head"><h2>Running low? Reorder</h2></header>
            <ul class="plain-list">
              @for (s of r.shortBook; track s.chatId + s.name) {
                <li class="reorder">
                  <span><strong>{{ s.name }}</strong>
                    <span class="muted small block">Usually every {{ s.usualGapDays }} days from {{ s.distributorName }}. Last ordered {{ s.daysSinceLast }} days ago.</span></span>
                  <span class="reorder-qty">{{ s.suggestedQty }} {{ s.unit ?? '' }}</span>
                  <a class="btn" [routerLink]="['/chats', s.chatId]">Order</a>
                </li>
              } @empty { <li class="muted">Your regular items will appear here once you've ordered a few times.</li> }
            </ul>
          </section>
        </div>

        @if (r.schemes.length) {
          <section class="panel">
            <header class="panel-head"><h2>Schemes from your distributors</h2></header>
            <ul class="scheme-list">
              @for (s of r.schemes; track s.id) {
                <li>
                  <span class="pill scheme">{{ s.schemeText }}</span>
                  <span><strong>{{ s.product }}</strong>&ngsp;<span class="muted">from {{ s.distributorName }}</span>
                    @if (s.validTo) { <span class="muted small block">Valid till {{ s.validTo | date: 'd MMM' }}</span> }</span>
                  @if (s.chatId) { <a class="btn" [routerLink]="['/chats', s.chatId]">View</a> }
                </li>
              }
            </ul>
          </section>
        }

        @if (r.dues.length) {
          <section class="panel">
            <header class="panel-head"><h2>Due by distributor</h2><a class="link small" routerLink="/outstanding">All bills</a></header>
            <ul class="plain-list">
              @for (d of r.dues; track d.distributorId) {
                <li class="due-line">
                  <span>{{ d.name }}</span>
                  <span class="due-bar"><i [style.width.%]="r.totalDue ? (d.outstanding / r.totalDue) * 100 : 0"></i></span>
                  <span class="num">{{ rupees(d.outstanding) }}@if (d.overdue > 0) { <span class="error small block">{{ rupees(d.overdue) }} overdue</span> }</span>
                  @if (d.chatId) { <a class="link small" [routerLink]="['/chats', d.chatId]">Chat</a> }
                </li>
              }
            </ul>
          </section>
        }
      }

      @if ((store.me()?.memberships?.length ?? 0) > 1) {
        <section class="panel">
          <header class="panel-head"><h2>Your businesses</h2></header>
          <ul class="plain-list">
            @for (m of store.me()!.memberships; track m.businessId) {
              <li class="biz-line">
                <a [routerLink]="['/business', m.businessId]"><strong>{{ m.businessName }}</strong>
                  <span class="muted"> {{ m.kind === 'distributor' ? 'Distributor' : 'Chemist' }}, {{ roleLabel(m.role) }}</span></a>
                <pc-status-badge [status]="m.verificationStatus" />
                @if (m.businessId !== biz()?.businessId) { <button class="btn" (click)="store.selectedBusinessId.set(m.businessId)">Switch</button> }
              </li>
            }
          </ul>
        </section>
      } @else if (biz()) {
        @let b = biz()!;
        @if (b.verificationStatus !== 'verified') {
          <div class="notice-panel warn">
            <div class="notice-row">
              <pc-icon name="alert" />
              <p>{{ b.verificationStatus === 'pending' ? 'Your licence is being reviewed. Some features stay limited until it is verified.' : 'Your licence is not verified yet. Upload your drug licence to unlock all features.' }}</p>
              <a class="btn" [routerLink]="['/business', b.businessId]">Business profile</a>
            </div>
          </div>
        }
      }

      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
    </section>

    <dialog #rulesDlg class="dialog">
      <header class="panel-head"><h2>Zero-touch orders</h2>
        <button type="button" class="icon-btn" (click)="rulesDlg.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button></header>
      <p class="muted small">Orders that pass every rule are accepted the moment the chemist places them, and the Marg agent picks them up
        as sales orders. Anything else waits in your work queue as usual.</p>
      <div class="rules-list">
        <label class="check switch-row"><input type="checkbox" role="switch" [(ngModel)]="draft.autoAccept" />Accept qualifying orders automatically</label>
        <label class="check"><input type="checkbox" [(ngModel)]="draft.requireInStock" [disabled]="!draft.autoAccept" />Only when every item is in stock</label>
        <label class="check"><input type="checkbox" [(ngModel)]="draft.skipIfOverdue" [disabled]="!draft.autoAccept" />Not when the chemist has an overdue bill</label>
        <label class="check"><input type="checkbox" [(ngModel)]="draft.respectCreditLimit" [disabled]="!draft.autoAccept" />Not when the order takes them over their credit limit</label>
        <label for="cap" class="small">Order value cap (₹, empty for no cap)</label>
        <input id="cap" type="number" min="1" [(ngModel)]="draft.maxOrderValue" [disabled]="!draft.autoAccept" placeholder="e.g. 25000" />
      </div>
      <p class="muted small">Items must be matched to your Marg item list: typed or photo lines that need a check always wait for you.</p>
      <div class="form-actions">
        <button class="btn primary" [disabled]="rulesBusy()" (click)="saveRules()">{{ rulesBusy() ? 'Saving…' : 'Save rules' }}</button>
        <button class="btn" (click)="rulesDlg.close()">Cancel</button>
      </div>
    </dialog>
  `,
})
export class HomeComponent implements OnInit {
  private readonly api = inject(Api);
  private readonly docs = inject(DocsApi);
  protected readonly store = inject(MeStore);
  protected readonly invites = signal<MyInvite[]>([]);
  protected readonly home = signal<HomeData | null>(null);
  protected readonly queue = signal<WorkQueue | null>(null);
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly queueFilter = signal('all');
  protected readonly busyKey = signal<string | null>(null);
  protected readonly fb = new Feedback();
  protected readonly roleLabel = roleLabel;
  /** Whole rupees on the dashboard: ₹42,650 reads faster than ₹42,650.00. */
  protected rupees(n: number | null | undefined): string {
    const v = n ?? 0;
    return Number.isInteger(v) ? '₹' + v.toLocaleString('en-IN') : rupees(v);
  }
  protected readonly filters = QUEUE_FILTERS;
  protected readonly steps = ORDER_STEPS;
  protected readonly today = new Date();

  protected readonly biz = this.store.activeBusiness;
  private readonly catalog = inject(CatalogApi);
  @ViewChild('rulesDlg') private rulesDlg?: ElementRef<HTMLDialogElement>;
  protected readonly rules = signal<OrderRules | null>(null);
  protected readonly rulesBusy = signal(false);
  protected readonly canRules = computed(() => ['owner', 'admin'].includes(this.biz()?.role ?? ''));
  protected draft: OrderRules = { autoAccept: false, maxOrderValue: null, requireInStock: true, skipIfOverdue: true, respectCreditLimit: true };
  protected readonly firstName = computed(() => (this.store.me()?.displayName ?? '').split(' ')[0]);
  protected readonly queueItems = computed(() => {
    const items = this.queue()?.items ?? [];
    const f = this.queueFilter();
    return f === 'all' ? items : items.filter(i => i.kind === f);
  });

  constructor() {
    // Reload whenever the person switches business.
    effect(() => {
      const id = this.biz()?.businessId;
      untracked(() => { if (id) void this.reload(); else { this.home.set(null); this.queue.set(null); } });
    });
  }

  ngOnInit(): void {
    this.api.myInvites().subscribe({ next: i => this.invites.set(i), error: () => this.invites.set([]) });
  }

  protected async reload(): Promise<void> {
    const b = this.biz();
    if (!b) return;
    this.loading.set(!this.home());
    this.loadError.set(null);
    try {
      const home = await firstValueFrom(this.api.home(b.businessId));
      this.home.set(home);
      this.queue.set(b.kind === 'distributor' ? await firstValueFrom(this.api.workQueue(b.businessId)).catch(() => null) : null);
      this.rules.set(b.kind === 'distributor' ? await this.catalog.orderRules(b.businessId).catch(() => null) : null);
    } catch (e) {
      this.loadError.set(problemMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  protected openRules(): void {
    const r = this.rules();
    if (r) this.draft = { ...r };
    this.rulesDlg?.nativeElement.showModal();
  }

  protected async saveRules(): Promise<void> {
    const b = this.biz();
    if (!b) return;
    this.rulesBusy.set(true);
    try {
      const cap = Number(this.draft.maxOrderValue) > 0 ? Number(this.draft.maxOrderValue) : null;
      this.rules.set(await this.catalog.saveOrderRules(b.businessId, { ...this.draft, maxOrderValue: cap }));
      this.rulesDlg?.nativeElement.close();
      this.fb.ok(this.draft.autoAccept ? 'Zero-touch orders are on.' : 'Zero-touch orders are off.');
    } catch (e) { this.fb.fail(e); } finally { this.rulesBusy.set(false); }
  }

  protected icon(kind: string): string { return QUEUE_ICON[kind] ?? 'bell'; }
  protected actionLabel(a: string): string { return QUEUE_ACTION[a] ?? 'Open chat'; }
  protected stepIndex(s: string): number { return ORDER_STEPS.indexOf(s); }
  protected statusLabel(s: string): string { return s.charAt(0).toUpperCase() + s.slice(1); }

  protected ago(iso: string): string {
    const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const h = Math.round(mins / 60);
    if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : `${d} days ago`;
  }

  protected async remind(it: QueueItem): Promise<void> {
    this.busyKey.set(it.key);
    try {
      await this.docs.sendReminder(it.chatId);
      this.fb.ok(`Reminder sent to ${it.retailerName}.`);
      await this.reload();
    } catch (e) { this.fb.fail(e); } finally { this.busyKey.set(null); }
  }

  protected dismiss(it: QueueItem): void {
    const b = this.biz();
    if (!b) return;
    this.api.dismissQueueItem(b.businessId, it.key).subscribe({
      next: () => this.queue.update(q => q && { ...q, items: q.items.filter(x => x.key !== it.key), counts: { ...q.counts, [it.kind]: Math.max(0, (q.counts[it.kind] ?? 1) - 1) } }),
      error: e => this.fb.fail(e),
    });
  }

  protected accept(i: MyInvite): void {
    this.fb.start();
    this.api.acceptInvite(i.id).subscribe({
      next: async () => {
        this.invites.update(list => list.filter(x => x.id !== i.id));
        await this.store.load();
        this.store.selectedBusinessId.set(i.businessId);
        this.fb.ok(`You joined ${i.businessName}.`);
      },
      error: e => this.fb.fail(e),
    });
  }

  protected decline(i: MyInvite): void {
    this.fb.start();
    this.api.declineInvite(i.id).subscribe({
      next: () => { this.invites.update(list => list.filter(x => x.id !== i.id)); this.fb.ok('Invite declined.'); },
      error: e => this.fb.fail(e),
    });
  }
}
