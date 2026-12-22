import { Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, debounceTime, firstValueFrom } from 'rxjs';
import { Api, MeStore } from '../../core/api.service';
import {
  Cart, CartAddResult, CatalogApi, CatalogDistributor, CatalogItem, CatalogSearch, basisLabel, money, stockLevel,
} from '../../core/catalog.api';
import { ShortBookItem, problemMessage } from '../../core/models';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';
import { PayDialogComponent } from '../payments/pay-dialog.component';
import { PhotoOrderComponent } from './photo-order.component';
import { VoiceOrderComponent } from './voice-order.component';

const SLOTS = ['Today, as soon as possible', 'Today evening', 'Tomorrow morning', 'Tomorrow evening'];
type Filter = 'inStock' | 'schemes' | 'special' | 'ordered';

@Component({
  selector: 'pc-catalog',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, VoiceOrderComponent, PhotoOrderComponent, PayDialogComponent],
  template: `
    <div class="shop" [class.cart-open]="cartOpen()">
      <section class="shop-main">
        <!-- distributors -->
        <header class="shop-top">
          <div class="shop-title">
            <h1>Order medicines</h1>
            <div class="shop-actions">
              @if (!compare() && current(); as d) {
                <button class="btn sm" [disabled]="quickBusy()" (click)="repeatLast()" [title]="'Put your last order from ' + d.name + ' back in the cart'">
                  <pc-icon name="undo" [size]="16" /><span class="lbl">Repeat last order</span></button>
                @if (cart()) {
                  <button class="btn sm voice-mini" (click)="openPhoto()" title="Photo of a handwritten list, or a typed list"><pc-icon name="camera" [size]="16" /><span class="lbl">Photo or list</span></button>
                  <button class="btn sm voice-mini" (click)="openVoice()"><pc-icon name="mic" [size]="16" /><span class="lbl">Order by voice</span></button>
                }
              }
              <button type="button" class="btn sm" [class.on]="compare()" (click)="compare() ? closeCompare() : openCompare()">
                <pc-icon name="search" [size]="16" /><span class="lbl">{{ compare() ? 'Back to one distributor' : 'Compare rates' }}</span></button>
            </div>
          </div>
          @if (!compare()) {
            <div class="dist-tabs" role="tablist" aria-label="Distributors">
              @for (d of dists(); track d.distributorId) {
                <button type="button" role="tab" class="dist-tab" [class.on]="current()?.distributorId === d.distributorId"
                        [attr.aria-selected]="current()?.distributorId === d.distributorId" (click)="select(d)">
                  <span class="avatar sq" [style.--hue]="hue(d.name)" aria-hidden="true">{{ initials(d.name) }}</span>
                  <span class="dist-tab-text"><strong>{{ d.name }}</strong>
                    <span>@if (d.items) { {{ d.inStock }} in stock } @else { No list yet }@if (priceTag(d); as t) {<em>{{ t }}</em>}</span></span>
                </button>
              } @empty {
                @if (loaded()) { <p class="muted small">No distributors yet. Start a chat with a distributor to see their items here.</p> }
              }
            </div>
          }
        </header>

        @if (compare()) {
          <!-- compare across distributors -->
          <div class="shop-tools">
            <span class="search-field big"><pc-icon name="search" [size]="18" />
              <input class="chat-filter" [(ngModel)]="q" (ngModelChange)="q$.next($event)" placeholder="Medicine name, e.g. Dolo 650" aria-label="Search medicine" autofocus /></span>
          </div>
          <p class="muted small shop-hint">Your own rate from each distributor, their stock and schemes. Best value counts free goods.</p>
          @if (searching()) { <p class="muted shop-hint">Searching your distributors…</p> }
          @for (p of search()?.products ?? []; track p.key) {
            <article class="compare-card">
              <header><strong>{{ p.name }}</strong><span class="muted small">{{ p.pack }}@if (p.company) {, {{ p.company }}}@if (p.mrp) {. MRP {{ money(p.mrp) }}}</span></header>
              <ul>
                @for (o of p.offers; track o.distributorId) {
                  <li [class.best]="o.best">
                    <span class="offer-dist">{{ o.distributorName }}@if (o.best) { <span class="best-tag">Best value</span> }</span>
                    <span class="offer-rate">{{ money(o.yourRate ?? o.ptr) }}@if (o.priceBasis && o.priceBasis !== 'standard') { <small class="ok">your rate</small> }</span>
                    <span class="stock-chip" [attr.data-tone]="stock(o.stock).tone">{{ stock(o.stock).text }}</span>
                    <span class="offer-scheme">@if (o.schemeText) { <span class="pill scheme">{{ o.schemeText }}</span> }</span>
                    <button class="btn sm" [disabled]="(o.stock ?? 1) <= 0" (click)="addFromCompare(o.chatId, o.itemCode, o.distributorName)">Add</button>
                  </li>
                }
              </ul>
            </article>
          } @empty {
            @if (q.trim().length >= 2 && !searching() && search()) { <p class="muted shop-hint">None of your distributors list “{{ q }}”.</p> }
          }
        } @else if (current()) {
          @let d = current()!;
          <!-- one distributor -->
          @if (dueHere().length) {
            <div class="due-strip">
              <span class="due-strip-label"><pc-icon name="clock" [size]="16" />Due for reorder</span>
              <div class="due-strip-items">
                @for (s of dueHere().slice(0, 6); track s.name) { <span class="due-chip">{{ s.name }} <b>{{ s.suggestedQty }}</b></span> }
              </div>
              <button class="btn sm primary" [disabled]="quickBusy()" (click)="reorderSuggested()">Add all {{ dueHere().length }}</button>
            </div>
          }

          <div class="shop-tools sticky">
            <span class="search-field big"><pc-icon name="search" [size]="18" />
              <input #search class="chat-filter" [(ngModel)]="q" (ngModelChange)="q$.next($event)" (keydown.enter)="enterSearch()"
                     placeholder="Search name, company, salt, or scan a barcode" aria-label="Search items or scan a barcode" /></span>
            @if (canScan) { <button type="button" class="icon-btn scan-btn" (click)="openScanner()" title="Scan a barcode with the camera" aria-label="Scan barcode"><pc-icon name="camera" [size]="18" /></button> }
            <div class="chips">
              <button type="button" class="chip" [class.on]="filters().has('inStock')" (click)="toggle('inStock')">In stock</button>
              <button type="button" class="chip" [class.on]="filters().has('ordered')" (click)="toggle('ordered')">Ordered before</button>
              <button type="button" class="chip" [class.on]="filters().has('special')" (click)="toggle('special')">My special rates</button>
              <button type="button" class="chip" [class.on]="filters().has('schemes')" (click)="toggle('schemes')">Schemes</button>
            </div>
            <span class="muted small shop-count">{{ total() }} item{{ total() === 1 ? '' : 's' }}@if (current()?.updatedAt) {, stock {{ ago(current()!.updatedAt!) }}}</span>
            @if (current(); as d) { <a class="icon-btn" [routerLink]="['/chats', d.chatId]" [title]="'Chat with ' + d.name" aria-label="Chat"><pc-icon name="chat" [size]="18" /></a> }
          </div>

          @if (!d.items) {
            <div class="empty shop-hint">
              <pc-icon name="box" [size]="26" />
              <div><strong>{{ d.name }} hasn't shared an item list yet</strong>
                <p class="muted">Items appear here once they connect Marg ERP. You can still order by voice or in the chat.</p></div>
            </div>
          } @else {
            <div class="item-list" role="list">
              @for (it of items(); track it.itemCode) {
                <div class="item-row" role="listitem" [class.out]="(it.stock ?? 1) <= 0" [class.in-cart]="!!inCart(it.itemCode)">
                  <div class="ir-name">
                    <span class="ir-title"><strong>{{ it.name }}</strong>
                      @if (it.schemeText) { <span class="pill scheme">{{ it.schemeText }}</span> }</span>
                    <span class="ir-meta">{{ it.pack }}@if (it.company) {, {{ it.company }}}@if (it.salt) {<span class="ir-salt">. {{ it.salt }}</span>}
                      @if (it.lastQty) { <span class="usual">Usually {{ it.lastQty }}</span> }</span>
                  </div>
                  <div class="ir-price">
                    <strong>{{ money(it.yourRate ?? it.ptr) }}</strong>
                    <span class="small">
                      @if (it.yourRate != null && it.ptr != null && it.yourRate < it.ptr) { <s class="muted">{{ money(it.ptr) }}</s> }
                      @if (basis(it.priceBasis, it.discountPct); as b) { <span class="basis">{{ b }}</span> } @else { <span class="muted">MRP {{ money(it.mrp) }}</span> }
                    </span>
                  </div>
                  <span class="stock-chip ir-stock" [attr.data-tone]="stock(it.stock).tone">{{ stock(it.stock).text }}</span>
                  <div class="ir-act">
                    @if (inCart(it.itemCode); as line) {
                      <span class="stepper">
                        <button type="button" (click)="setQty(line.id, line.qty - 1)" aria-label="Less">−</button>
                        <input type="number" min="1" [ngModel]="line.qtyMissing ? null : line.qty" placeholder="?" (change)="setQty(line.id, +$any($event.target).value)" [attr.aria-label]="'Quantity of ' + it.name" />
                        <button type="button" (click)="setQty(line.id, line.qtyMissing ? 1 : line.qty + 1)" aria-label="More">+</button>
                      </span>
                    } @else {
                      <span class="add-row">
                        <input type="number" min="1" class="qty-in" [(ngModel)]="qty[it.itemCode]" [placeholder]="it.lastQty ? '' + it.lastQty : 'Qty'" [attr.aria-label]="'Quantity of ' + it.name" />
                        <button class="btn sm primary" [disabled]="(it.stock ?? 1) <= 0 || busyCode() === it.itemCode" (click)="add(it)" [attr.aria-label]="'Add ' + it.name"><pc-icon name="plus" [size]="15" />Add</button>
                      </span>
                    }
                  </div>
                </div>
              } @empty {
                <div class="rt-empty"><span class="muted">No items match. Try another name, or turn off a filter.</span></div>
              }
            </div>
            @if (items().length < total()) { <button class="btn load-more" (click)="more()" [disabled]="loading()">Show {{ Math.min(50, total() - items().length) }} more</button> }
          }
        } @else if (loaded()) {
          <div class="chat-empty"><div class="chat-empty-inner">
            <span class="chat-empty-mark"><pc-icon name="box" [size]="30" /></span>
            <h2>Pick a distributor</h2>
            <p class="muted">See their items with stock and your own rate, then order in one go.</p>
          </div></div>
        }
      </section>

      <!-- cart -->
      <aside class="shop-cart" aria-label="Cart">
        @if (cart(); as c) {
          <header class="cart-head">
            <div><h2>Your order</h2><p class="muted small">to {{ c.distributorName }}</p></div>
            <button type="button" class="icon-btn cart-close" [attr.data-back]="cartOpen() ? '' : null" (click)="cartOpen.set(false)" aria-label="Close cart"><pc-icon name="close" [size]="18" /></button>
          </header>

          @if (c.credit; as cr) {
            @if (cr.overdue > 0) {
              <div class="credit-note warn">
                <pc-icon name="alert" [size]="18" />
                <span><strong>{{ money(cr.overdue) }} overdue</strong> with {{ c.distributorName }}. Pay now so your order isn't held.</span>
                <button class="btn sm" (click)="pay.open(c.chatId, c.distributorName)">Pay now</button>
              </div>
            } @else if (cr.creditLimit && cr.outstanding + c.total > cr.creditLimit) {
              <div class="credit-note warn">
                <pc-icon name="alert" [size]="18" />
                <span>This order takes you to {{ money(cr.outstanding + c.total) }}, over your {{ money(cr.creditLimit) }} credit limit. It may need approval.</span>
              </div>
            } @else if (cr.autoAccept && c.items.length) {
              <div class="credit-note ok">
                <pc-icon name="check" [size]="18" />
                <span>{{ c.distributorName }} accepts in-stock orders automatically@if (cr.autoAcceptUpTo) { up to {{ money(cr.autoAcceptUpTo) }}}. It goes straight to their billing.</span>
              </div>
            }
          }

          <ul class="cart-lines">
            @for (l of c.items; track l.id) {
              <li [attr.data-status]="l.status === 'ok' && l.qtyMissing ? 'check' : l.status">
                <div class="cart-line-top">
                  <strong>{{ l.name }}</strong>
                  <button type="button" class="icon-btn" (click)="remove(l.id)" [attr.aria-label]="'Remove ' + l.name"><pc-icon name="close" [size]="14" /></button>
                </div>
                @if (l.status === 'check') {
                  <p class="small warn-text">Which one did you mean by “{{ l.written ?? l.name }}”?</p>
                  <div class="fix-options">
                    @for (a of (l.alternatives ?? []).slice(0, 3); track a.itemCode + a.source) {
                      <button type="button" class="chip" (click)="fix(l.id, { chooseItemCode: a.itemCode, chooseSource: a.source })">{{ a.name }}@if (a.pack) { <span>{{ a.pack }}</span> }</button>
                    }
                    <button type="button" class="chip" (click)="fix(l.id, { confirm: true })">Keep as written</button>
                  </div>
                }
                @if (l.status === 'out') {
                  <p class="small error">Out of stock with this distributor.</p>
                  @if (l.substitute; as sub) {
                    <div class="fix-options"><button type="button" class="chip" (click)="fix(l.id, { useSubstitute: true })">Use {{ sub.name }} instead (same salt)</button></div>
                  }
                }
                @if (l.qtyMissing) {
                  <form class="ask-qty" (submit)="$event.preventDefault(); setQty(l.id, +ask.value)">
                    <label [for]="'ask' + l.id" class="small warn-text">No quantity in your list. How many?</label>
                    <input #ask [id]="'ask' + l.id" type="number" min="1" inputmode="numeric" placeholder="Qty" (input)="0" />
                    <button class="btn sm primary" [disabled]="!(+ask.value >= 1)">Set</button>
                  </form>
                } @else {
                <div class="cart-line-bottom">
                  <span class="stepper sm">
                    <button type="button" (click)="setQty(l.id, l.qty - 1)" aria-label="Less">−</button>
                    <input type="number" min="1" [ngModel]="l.qty" (change)="setQty(l.id, +$any($event.target).value)" [attr.aria-label]="'Quantity of ' + l.name" />
                    <button type="button" (click)="setQty(l.id, l.qty + 1)" aria-label="More">+</button>
                  </span>
                  <span class="muted small">{{ l.unit ?? '' }}@if (l.ptr) { × {{ money(l.ptr) }}}</span>
                  <strong class="num">{{ money(l.lineTotal) }}</strong>
                </div>
                }
                @if (l.free > 0) { <p class="small ok">+{{ l.free }} free with the scheme</p> }
              </li>
            } @empty {
              <li class="cart-empty">
                <p class="muted">Your cart is empty.</p>
                <div class="cart-empty-actions">
                  <button class="btn sm" (click)="repeatLast()" [disabled]="quickBusy()"><pc-icon name="undo" [size]="16" />Repeat last order</button>
                  <button class="btn sm" (click)="photo.open()"><pc-icon name="camera" [size]="16" />Photo of list</button>
                  <button class="btn sm" (click)="photo.open('list')"><pc-icon name="text" [size]="16" />Type a list</button>
                  <button class="btn sm" (click)="voice.open()"><pc-icon name="mic" [size]="16" />Order by voice</button>
                </div>
              </li>
            }
          </ul>
          @if (c.items.length) {
            <dl class="cart-totals">
              <div><dt>Items ({{ c.items.length }})</dt><dd>{{ money(c.subtotal) }}</dd></div>
              <div><dt>GST (estimated)</dt><dd>{{ money(c.gst) }}</dd></div>
              <div class="grand"><dt>Total</dt><dd>{{ money(c.total) }}</dd></div>
            </dl>
            <div class="two">
              <span><label class="small" for="slot">Delivery</label>
                <select id="slot" [ngModel]="c.deliverySlot ?? ''" (ngModelChange)="update({ deliverySlot: $event || undefined })">
                  <option value="">Any time</option>
                  @for (s of slots; track s) { <option [value]="s">{{ s }}</option> }
                </select></span>
              <span><label class="small" for="notes">Note</label>
                <input id="notes" [ngModel]="c.notes ?? ''" (change)="update({ notes: $any($event.target).value || undefined })" placeholder="e.g. before 5 pm" /></span>
            </div>
            @if (c.flags > 0) { <p class="small warn-text">{{ c.flags }} line{{ c.flags === 1 ? '' : 's' }} need a look before you can order.</p> }
            <button class="btn primary lg" [disabled]="!c.canCheckout || placing()" (click)="checkout()">{{ placing() ? 'Placing…' : 'Place order, ' + money(c.total) }}</button>
            <p class="muted small cart-fine">Rates are your current rates. Stock and billing are confirmed from Marg.</p>
          }
          @if (cartError()) { <p class="status error" role="alert">{{ cartError() }}</p> }
          <pc-voice-order #voice [chatId]="c.chatId" (added)="voiceAdded($event)" />
          <pc-photo-order #photo [chatId]="c.chatId" (added)="voiceAdded($event)" />
        } @else if (current() && !compare()) {
          <p class="muted cart-empty">Loading cart…</p>
        }
      </aside>

      @if (cart(); as c) {
        <button type="button" class="cart-bar" (click)="cartOpen.set(true)">
          <span><pc-icon name="box" [size]="18" />{{ c.items.length }} item{{ c.items.length === 1 ? '' : 's' }}</span><strong>{{ money(c.total) }}</strong>
        </button>
      }
      @if (toast()) { <div class="page-toast" role="status">{{ toast() }}</div> }
    </div>

    <pc-pay-dialog #pay (reported)="reloadCart()" />

    <dialog #scanDlg class="dialog scan-dialog" (close)="stopScanner()">
      <header class="panel-head"><h2>Scan a barcode</h2>
        <button type="button" class="icon-btn" (click)="scanDlg.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button></header>
      <video #video class="scan-video" playsinline muted></video>
      <p class="muted small">Hold the strip's barcode in the box. A USB barcode scanner works too: click the search box and scan.</p>
    </dialog>
  `,
})
export class CatalogComponent implements OnInit, OnDestroy {
  private readonly api = inject(CatalogApi);
  private readonly coreApi = inject(Api);
  private readonly me = inject(MeStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  @ViewChild('voice') private voiceRef?: VoiceOrderComponent;
  @ViewChild('photo') private photoRef?: PhotoOrderComponent;
  @ViewChild('scanDlg') private scanDlg?: ElementRef<HTMLDialogElement>;
  @ViewChild('video') private video?: ElementRef<HTMLVideoElement>;
  @ViewChild('search') private searchBox?: ElementRef<HTMLInputElement>;

  protected readonly Math = Math;
  protected readonly money = money;
  protected readonly stock = stockLevel;
  protected readonly basis = basisLabel;
  protected readonly hue = avatarHue;
  protected readonly initials = initials;
  protected readonly slots = SLOTS;
  protected readonly canScan = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  protected readonly dists = signal<CatalogDistributor[]>([]);
  protected readonly loaded = signal(false);
  protected readonly current = signal<CatalogDistributor | null>(null);
  protected readonly compare = signal(false);
  protected readonly items = signal<CatalogItem[]>([]);
  protected readonly total = signal(0);
  protected readonly page = signal(1);
  protected readonly loading = signal(false);
  protected readonly filters = signal<Set<Filter>>(new Set());
  protected readonly cart = signal<Cart | null>(null);
  protected readonly cartOpen = signal(false);
  protected readonly cartError = signal<string | null>(null);
  protected readonly placing = signal(false);
  protected readonly busyCode = signal<string | null>(null);
  protected readonly quickBusy = signal(false);
  protected readonly search = signal<CatalogSearch | null>(null);
  protected readonly searching = signal(false);
  protected readonly toast = signal<string | null>(null);
  private readonly shortBook = signal<ShortBookItem[]>([]);
  protected readonly dueHere = computed(() => this.shortBook().filter(s => s.chatId === this.current()?.chatId));
  protected q = '';
  protected qty: Record<string, number | null> = {};
  protected readonly q$ = new Subject<string>();
  private readonly cartByCode = computed(() => new Map((this.cart()?.items ?? []).filter(i => i.itemCode).map(i => [i.itemCode!, i])));
  private wantVoice = false;
  private wantPhoto = false;
  private stream?: MediaStream;
  private scanTimer?: ReturnType<typeof setInterval>;

  constructor() {
    this.q$.pipe(debounceTime(300)).subscribe(() => (this.compare() ? void this.runSearch() : void this.reload()));
    effect(() => {
      const b = this.me.activeBusiness();
      untracked(() => { if (b) void this.loadDistributors(); });
    });
  }

  ngOnInit(): void { this.wantVoice = this.route.snapshot.queryParamMap.get('voice') === '1'; this.wantPhoto = this.route.snapshot.queryParamMap.get('photo') === '1'; }
  ngOnDestroy(): void { this.q$.complete(); this.stopScanner(); }

  private get businessId(): string { return this.me.activeBusiness()?.businessId ?? ''; }

  private async loadDistributors(): Promise<void> {
    if (this.me.activeBusiness()?.kind !== 'retailer') { this.loaded.set(true); return; }
    try {
      const list = await this.api.distributors(this.businessId);
      this.dists.set(list);
      const wanted = this.route.snapshot.queryParamMap.get('d');
      const pick = list.find(d => d.distributorId === wanted) ?? (list.length ? list[0] : null);
      if (pick) await this.select(pick, false);
      void firstValueFrom(this.coreApi.home(this.businessId)).then(h => this.shortBook.set(h.retailer?.shortBook ?? [])).catch(() => {});
    } catch (e) { this.flash(problemMessage(e)); } finally { this.loaded.set(true); }
  }

  protected async select(d: CatalogDistributor, updateUrl = true): Promise<void> {
    this.compare.set(false);
    this.current.set(d);
    this.q = '';
    this.qty = {};
    if (updateUrl) void this.router.navigate([], { queryParams: { d: d.distributorId }, replaceUrl: true });
    await Promise.all([this.reload(), this.loadCart(d.chatId)]);
    if (this.wantPhoto) { this.wantPhoto = false; setTimeout(() => this.photoRef?.open('photo'), 50); }
    if (this.wantVoice) { this.wantVoice = false; setTimeout(() => this.voiceRef?.open(), 50); }
  }

  protected openCompare(): void { this.compare.set(true); this.q = ''; this.search.set(null); }
  protected closeCompare(): void { this.compare.set(false); this.q = ''; void this.reload(); }

  protected toggle(f: Filter): void {
    this.filters.update(s => { const n = new Set(s); if (n.has(f)) n.delete(f); else n.add(f); return n; });
    void this.reload();
  }

  private opts(page: number) {
    const f = this.filters();
    return { q: this.q.trim() || undefined, inStock: f.has('inStock'), schemes: f.has('schemes'), ordered: f.has('ordered'), special: f.has('special'), page };
  }

  protected async reload(): Promise<CatalogItem[]> {
    const d = this.current();
    if (!d || !d.items) { this.items.set([]); this.total.set(0); return []; }
    this.loading.set(true);
    try {
      const pg = await this.api.items(this.businessId, d.distributorId, this.opts(1));
      this.items.set(pg.items);
      this.total.set(pg.total);
      this.page.set(1);
      return pg.items;
    } catch (e) { this.flash(problemMessage(e)); return []; } finally { this.loading.set(false); }
  }

  protected async more(): Promise<void> {
    const d = this.current();
    if (!d) return;
    this.loading.set(true);
    try {
      const next = this.page() + 1;
      const pg = await this.api.items(this.businessId, d.distributorId, this.opts(next));
      this.items.update(list => [...list, ...pg.items]);
      this.page.set(next);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.loading.set(false); }
  }

  /** Enter in the search box: a scanned barcode (USB scanners type digits + Enter) adds that item straight to the cart. */
  protected async enterSearch(): Promise<void> {
    const code = this.q.trim();
    if (!/^\d{8,14}$/.test(code)) return;
    await this.addByBarcode(code);
  }

  private async addByBarcode(code: string): Promise<void> {
    this.q = code;
    const found = await this.reload();
    const hit = found.find(i => i.barcode === code) ?? (found.length === 1 ? found[0] : null);
    if (!hit) { this.flash(`No item with barcode ${code} in ${this.current()?.name ?? 'this list'}.`); return; }
    const line = this.inCart(hit.itemCode);
    if (line) await this.setQty(line.id, line.qtyMissing ? 1 : line.qty + 1);
    else { this.qty[hit.itemCode] = hit.lastQty ?? 1; await this.add(hit); }
    this.flash(`Added ${hit.name}.`);
    this.q = '';
    void this.reload();
    this.searchBox?.nativeElement.focus();
  }

  private async runSearch(): Promise<void> {
    const q = this.q.trim();
    if (q.length < 2) { this.search.set(null); return; }
    this.searching.set(true);
    try { this.search.set(await this.api.search(this.businessId, q)); }
    catch (e) { this.flash(problemMessage(e)); } finally { this.searching.set(false); }
  }

  // ---------------- barcode camera ----------------
  protected async openScanner(): Promise<void> {
    this.scanDlg?.nativeElement.showModal();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      const v = this.video!.nativeElement;
      v.srcObject = this.stream;
      await v.play();
      const Detector = (window as unknown as { BarcodeDetector: new (o: object) => { detect(s: HTMLVideoElement): Promise<{ rawValue: string }[]> } }).BarcodeDetector;
      const detector = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'code_128'] });
      this.scanTimer = setInterval(async () => {
        try {
          const codes = await detector.detect(v);
          if (codes.length) {
            const code = codes[0].rawValue;
            this.scanDlg?.nativeElement.close();
            await this.addByBarcode(code);
          }
        } catch { /* keep trying */ }
      }, 350);
    } catch {
      this.scanDlg?.nativeElement.close();
      this.flash('Allow camera access to scan barcodes, or type the barcode in the search box.');
    }
  }

  protected stopScanner(): void {
    clearInterval(this.scanTimer);
    this.stream?.getTracks().forEach(t => t.stop());
    this.stream = undefined;
  }

  // ---------------- cart ----------------
  private async loadCart(chatId: string): Promise<void> {
    this.cartError.set(null);
    try { this.cart.set(await this.api.cart(chatId)); }
    catch (e) { this.cart.set(null); this.cartError.set(problemMessage(e)); }
  }
  protected reloadCart(): void { const c = this.cart(); if (c) void this.loadCart(c.chatId); }

  protected inCart(code: string) { return this.cartByCode().get(code) ?? null; }

  protected async add(it: CatalogItem): Promise<void> {
    const c = this.cart();
    if (!c) return;
    const qty = Math.max(1, Math.round(Number(this.qty[it.itemCode]) || it.lastQty || 1));
    this.busyCode.set(it.itemCode);
    try {
      this.cart.set(await this.api.addToCart(c.chatId, it.itemCode, qty));
      this.qty[it.itemCode] = null;
    } catch (e) { this.flash(problemMessage(e)); } finally { this.busyCode.set(null); }
  }

  protected async repeatLast(): Promise<void> {
    const c = this.cart();
    if (!c) return;
    this.quickBusy.set(true);
    try {
      const next = await this.api.repeatLast(c.chatId);
      this.cart.set(next);
      this.cartOpen.set(true);
      this.flash('Your last order is back in the cart. Change quantities, then place it.');
    } catch (e) { this.flash(problemMessage(e)); } finally { this.quickBusy.set(false); }
  }

  protected async reorderSuggested(): Promise<void> {
    const c = this.cart();
    if (!c) return;
    this.quickBusy.set(true);
    try {
      this.cart.set(await this.api.reorderSuggested(c.chatId));
      this.cartOpen.set(true);
      this.flash(`${this.dueHere().length} usual items added with your usual quantities.`);
    } catch (e) { this.flash(problemMessage(e)); } finally { this.quickBusy.set(false); }
  }

  protected async addFromCompare(chatId: string, itemCode: string, distributorName: string): Promise<void> {
    try {
      this.cart.set(await this.api.addToCart(chatId, itemCode, 1));
      this.flash(`Added to your order for ${distributorName}. Set the quantity in the cart.`);
    } catch (e) { this.flash(problemMessage(e)); }
  }

  protected async setQty(id: string, qty: number): Promise<void> {
    const c = this.cart();
    if (!c) return;
    if (!qty || qty < 1) { await this.remove(id); return; }
    try { this.cart.set(await this.api.setQty(c.chatId, id, Math.round(qty))); }
    catch (e) { this.flash(problemMessage(e)); }
  }

  protected async fix(id: string, body: { chooseItemCode?: string; chooseSource?: string; useSubstitute?: boolean; confirm?: boolean }): Promise<void> {
    const c = this.cart();
    if (!c) return;
    try { this.cart.set(await this.api.fixLine(c.chatId, id, body)); }
    catch (e) { this.flash(problemMessage(e)); }
  }

  protected async remove(id: string): Promise<void> {
    const c = this.cart();
    if (!c) return;
    try { this.cart.set(await this.api.removeFromCart(c.chatId, id)); }
    catch (e) { this.flash(problemMessage(e)); }
  }

  protected async update(body: { deliverySlot?: string; notes?: string }): Promise<void> {
    const c = this.cart();
    if (!c) return;
    try {
      this.cart.set(await this.api.updateCart(c.chatId, {
        deliverySlot: 'deliverySlot' in body ? body.deliverySlot : c.deliverySlot,
        notes: 'notes' in body ? body.notes : c.notes,
      }));
    } catch (e) { this.flash(problemMessage(e)); }
  }

  protected openVoice(): void { this.voiceRef?.open(); }
  protected openPhoto(mode: 'photo' | 'list' = 'photo'): void { this.photoRef?.open(mode); }

  protected voiceAdded(r: CartAddResult): void { this.cart.set(r.cart); this.cartOpen.set(true); }

  protected async checkout(): Promise<void> {
    const c = this.cart();
    if (!c) return;
    this.placing.set(true);
    this.cartError.set(null);
    try {
      const order = await this.api.checkout(c.chatId);
      this.flash(`Order ${order.number} placed.`);
      await this.router.navigate(['/chats', c.chatId]);
    } catch (e) { this.cartError.set(problemMessage(e)); } finally { this.placing.set(false); }
  }

  protected priceTag(d: CatalogDistributor): string {
    const parts: string[] = [];
    if (d.partyDiscountPct > 0) parts.push(`${d.partyDiscountPct}% off`);
    if (d.specialPrices > 0) parts.push(`${d.specialPrices} special`);
    return parts.join(', ');
  }

  protected ago(iso: string): string {
    const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const h = Math.round(mins / 60);
    return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
  }

  private flash(text: string): void {
    this.toast.set(text);
    setTimeout(() => { if (this.toast() === text) this.toast.set(null); }, 3500);
  }
}
