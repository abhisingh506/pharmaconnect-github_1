import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { MeStore } from '../../core/api.service';
import { Partner } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { problemMessage } from '../../core/models';
import { STATUS_BGS, STATUS_TAGS, StatusBg, StatusGroup, StatusItem, StatusStore, StatusTag, StatusViewer, tagLabel } from '../../core/status.store';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';

const TEXT_MS = 6000;
const IMAGE_MS = 7000;

@Component({
  selector: 'pc-status',
  standalone: true,
  imports: [FormsModule, DatePipe, NgTemplateOutlet, RouterLink, IconComponent],
  template: `
    <div class="status-layout" [class.viewing]="!!current()">
      <!-- ===== list ===== -->
      <aside class="status-list" aria-label="Status updates">
        <header class="chat-list-head">
          <h1>Status</h1>
          @if (feed()?.canPost) {
            <button class="btn sm primary" (click)="openComposer()"><pc-icon name="plus" [size]="16" />Add status</button>
          }
        </header>

        @if (store.feed(); as f) {
          @if (f.mine; as mine) {
            <button type="button" class="status-row mine" (click)="mine.items.length ? open(mine, true) : (f.canPost && openComposer())"
                    [disabled]="!mine.items.length && !f.canPost">
              <span class="ring-wrap">
                <span class="ring" [style.background]="ring(mine, true)"></span>
                <span class="avatar sq" [style.--hue]="hue(mine.businessName)">{{ initials(mine.businessName) }}</span>
                @if (f.canPost) { <span class="ring-add" aria-hidden="true"><pc-icon name="plus" [size]="12" /></span> }
              </span>
              <span class="status-row-text">
                <strong>My status</strong>
                @if (mine.items.length) {
                  <span>{{ mine.items.length }} update{{ mine.items.length === 1 ? '' : 's' }}, {{ totalViews(mine) }} view{{ totalViews(mine) === 1 ? '' : 's' }}. Last {{ ago(mine.latestAt) }}</span>
                } @else if (f.canPost) {
                  <span>Share today's schemes, new stock or a notice with your partners for 24 hours</span>
                } @else {
                  <span>{{ f.cannotPostReason }}</span>
                }
              </span>
            </button>
          }

          @if (recent().length) {
            <p class="nav-label">Recent updates</p>
            @for (g of recent(); track g.businessId) { <ng-container *ngTemplateOutlet="row; context: { $implicit: g }" /> }
          }
          @if (viewed().length) {
            <p class="nav-label">Viewed</p>
            @for (g of viewed(); track g.businessId) { <ng-container *ngTemplateOutlet="row; context: { $implicit: g }" /> }
          }
          @if (muted().length) {
            <details class="muted-block">
              <summary class="nav-label">Muted ({{ muted().length }})</summary>
              @for (g of muted(); track g.businessId) { <ng-container *ngTemplateOutlet="row; context: { $implicit: g }" /> }
            </details>
          }
          @if (!f.updates.length) {
            <div class="empty-list">
              <pc-icon name="status" [size]="28" />
              <p><strong>No updates from your partners yet</strong></p>
              <p class="muted small">When a {{ isDistributor() ? 'chemist' : 'distributor' }} you trade with posts a status, it shows here for 24 hours.</p>
            </div>
          }
        } @else if (!store.loaded()) {
          <div class="empty-list"><p class="muted">Loading updates…</p></div>
        } @else if (!me.activeBusiness()) {
          <div class="empty-list"><p class="muted">Register or join a business to see status updates from trade partners.</p></div>
        }

        <ng-template #row let-g>
          <button type="button" class="status-row" [class.on]="current()?.group?.businessId === g.businessId" (click)="open(g)">
            <span class="ring-wrap">
              <span class="ring" [style.background]="ring(g)"></span>
              <span class="avatar sq" [style.--hue]="hue(g.businessName)">@if (g.logoUrl) { <img [src]="g.logoUrl" alt="" /> } @else { {{ initials(g.businessName) }} }</span>
            </span>
            <span class="status-row-text">
              <strong>{{ g.businessName }}@if (g.verified) { <span class="verified-dot" title="Licence verified"><pc-icon name="check" [size]="11" /></span> }</strong>
              <span>{{ ago(g.latestAt) }}@if (latestTag(g); as t) {<span class="status-tag-inline">{{ t }}</span>}</span>
            </span>
          </button>
        </ng-template>
      </aside>

      <!-- ===== viewer ===== -->
      <section class="status-stage-wrap">
        @if (current(); as cur) {
          @let item = cur.group.items[cur.index];
          <div class="status-stage" (pointerdown)="hold(true)" (pointerup)="hold(false)" (pointerleave)="hold(false)">
            <div class="status-bars" aria-hidden="true">
              @for (it of cur.group.items; track it.id; let i = $index) {
                <span><i [style.width.%]="i < cur.index ? 100 : i === cur.index ? progress() : 0"></i></span>
              }
            </div>
            <header class="status-head">
              <span class="avatar sq" [style.--hue]="hue(cur.group.businessName)">{{ initials(cur.group.businessName) }}</span>
              <span class="status-head-text">
                <strong>{{ cur.mine ? 'My status' : cur.group.businessName }}</strong>
                <span>{{ ago(item.createdAt) }}@if (cur.mine && item.authorName) {, posted by {{ item.authorName }}}
                  @if (item.audience === 'selected') {, selected partners}</span>
              </span>
              <button type="button" class="icon-btn on-dark" (click)="togglePause(); $event.stopPropagation()" [attr.aria-label]="paused() ? 'Play' : 'Pause'">
                <pc-icon [name]="paused() ? 'play' : 'pause'" [size]="18" />
              </button>
              @if (!cur.mine) {
                <button type="button" class="icon-btn on-dark" (click)="toggleMute(cur.group); $event.stopPropagation()"
                        [title]="cur.group.muted ? 'Unmute updates' : 'Mute updates'" [attr.aria-label]="cur.group.muted ? 'Unmute updates' : 'Mute updates'">
                  <pc-icon [name]="cur.group.muted ? 'bell' : 'mute'" [size]="18" />
                </button>
              }
              <button type="button" class="icon-btn on-dark" data-back (click)="close(); $event.stopPropagation()" aria-label="Close"><pc-icon name="close" /></button>
            </header>

            <button type="button" class="status-nav prev" (click)="tap('prev'); $event.stopPropagation()" aria-label="Previous"><pc-icon name="chevronLeft" [size]="28" /></button>
            <div class="status-content">
              @if (item.kind === 'image') {
                <figure class="status-photo">
                  <img [src]="item.mediaUrl" alt="" (load)="imageReady()" draggable="false" />
                  @if (tag(item); as t) { <span class="status-tag">{{ t }}</span> }
                  @if (item.body) { <figcaption>{{ item.body }}</figcaption> }
                </figure>
              } @else {
                <div class="status-text-card" [attr.data-bg]="item.bg ?? 'green'">
                  @if (tag(item); as t) { <span class="status-tag">{{ t }}</span> }
                  <p [class.long]="(item.body?.length ?? 0) > 160">{{ item.body }}</p>
                  <span class="status-text-sign">{{ cur.group.businessName }}</span>
                </div>
              }
            </div>
            <button type="button" class="status-nav next" (click)="tap('next'); $event.stopPropagation()" aria-label="Next"><pc-icon name="chevronRight" [size]="28" /></button>

            <footer class="status-foot" (pointerdown)="$event.stopPropagation()">
              @if (cur.mine) {
                <button type="button" class="seen-btn" (click)="openViewers(item)">
                  <pc-icon name="eye" [size]="18" />{{ item.viewCount ?? 0 }} {{ (item.viewCount ?? 0) === 1 ? 'view' : 'views' }}
                </button>
                <button type="button" class="icon-btn on-dark" title="Delete status" aria-label="Delete status" (click)="askDelete.set(item.id)"><pc-icon name="trash" [size]="18" /></button>
              } @else {
                <form class="status-reply" (ngSubmit)="sendReply(item)">
                  <input name="reply" [(ngModel)]="replyText" (focus)="replyFocus(true)" (blur)="replyFocus(false)" autocomplete="off"
                         [placeholder]="'Reply to ' + cur.group.businessName" aria-label="Reply" maxlength="1000" />
                  <button class="send-btn" [disabled]="!replyText.trim() || replying()" aria-label="Send reply"><pc-icon name="send" [size]="18" /></button>
                </form>
              }
            </footer>

            @if (askDelete(); as delId) {
              <div class="status-sheet" (pointerdown)="$event.stopPropagation()">
                <p><strong>Delete this status?</strong></p>
                <p class="muted small">Partners won't see it any more. Views so far are deleted too.</p>
                <div class="row-actions start">
                  <button class="btn" (click)="askDelete.set(null)">Keep it</button>
                  <button class="btn danger" (click)="remove(delId)">Delete</button>
                </div>
              </div>
            }

            @if (viewersOf(); as v) {
              <div class="status-sheet viewers" (pointerdown)="$event.stopPropagation()">
                <header class="panel-head">
                  <h2>Viewed by {{ v.count }}</h2>
                  <button class="icon-btn" (click)="closeViewers()" aria-label="Close"><pc-icon name="close" [size]="18" /></button>
                </header>
                <ul class="viewer-list">
                  @for (p of v.viewers; track p.userId) {
                    <li>
                      <span class="avatar" [style.--hue]="hue(p.name)">@if (p.avatarUrl) { <img [src]="p.avatarUrl" alt="" /> } @else { {{ initials(p.name) }} }</span>
                      <span class="viewer-text"><strong>{{ p.name }}</strong>@if (p.businessName) {<span>{{ p.businessName }}</span>}</span>
                      <time class="muted small">{{ p.viewedAt | date: 'h:mm a' }}</time>
                    </li>
                  } @empty {
                    <li class="muted">No views yet. Partners who have read receipts turned off aren't listed or counted.</li>
                  }
                </ul>
              </div>
            }

            @if (toast(); as t) {
              <div class="status-toast" role="status">{{ t.text }}
                @if (t.chatId) { <a [routerLink]="['/chats', t.chatId]">Open chat</a> }
              </div>
            }
          </div>
        } @else {
          <div class="chat-empty">
            <div class="chat-empty-inner">
              <span class="chat-empty-mark"><pc-icon name="status" [size]="30" /></span>
              <h2>Status updates</h2>
              <p class="muted">Updates from your trade partners disappear after 24 hours. Use them for today's schemes, fresh stock,
                short supply and holiday notices.</p>
              @if (feed()?.canPost) { <button class="btn primary" (click)="openComposer()"><pc-icon name="plus" [size]="16" />Add status</button> }
            </div>
          </div>
        }
      </section>
    </div>

    <!-- ===== composer ===== -->
    <dialog #composer class="dialog status-compose" (close)="composerOpen.set(false)">
      <header class="panel-head">
        <h2>New status</h2>
        <button type="button" class="icon-btn" (click)="composer.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button>
      </header>
      <div class="segmented compose-kind" role="tablist">
        <label><input type="radio" name="ck" [checked]="cKind() === 'text'" (change)="cKind.set('text')" /><pc-icon name="text" [size]="16" />Text</label>
        <label><input type="radio" name="ck" [checked]="cKind() === 'image'" (change)="cKind.set('image')" /><pc-icon name="image" [size]="16" />Photo</label>
      </div>

      @if (cKind() === 'text') {
        <div class="status-text-card compose-preview" [attr.data-bg]="cBg()">
          @if (tagText(cTag()); as t) { <span class="status-tag">{{ t }}</span> }
          <textarea [(ngModel)]="cBody" name="body" maxlength="700" rows="4" aria-label="Status text"
                    placeholder="e.g. Dolo 650: 10+1 free till Saturday. Fresh stock of Azithral 500 arrived."></textarea>
        </div>
        <div class="swatches" role="radiogroup" aria-label="Background colour">
          @for (b of bgs; track b) {
            <button type="button" class="swatch" [attr.data-bg]="b" [class.on]="cBg() === b" (click)="cBg.set(b)" [attr.aria-label]="b + ' background'"></button>
          }
          <span class="muted small">{{ cBody.length }}/700</span>
        </div>
      } @else {
        <label class="photo-drop" [class.has]="!!cPreview()">
          @if (cPreview()) { <img [src]="cPreview()" alt="Selected photo" /> } @else {
            <pc-icon name="camera" [size]="28" /><span>Choose a photo: a scheme poster, new stock on the shelf, a price list</span>
          }
          <input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" (change)="pick($event)" />
        </label>
        <input [(ngModel)]="cBody" name="caption" maxlength="700" placeholder="Add a caption (optional)" aria-label="Caption" />
      }

      <p class="compose-label">What is it about?</p>
      <div class="chips">
        @for (t of tags; track t.value) {
          <button type="button" class="chip" [class.on]="cTag() === t.value" (click)="cTag.set(t.value)">{{ t.label }}</button>
        }
      </div>

      <p class="compose-label">Who can see it</p>
      <div class="audience">
        <label class="check"><input type="radio" name="aud" [checked]="!cSelected()" (change)="cSelected.set(false)" />All trade partners@if (partners().length) { ({{ partners().length }})}</label>
        <label class="check"><input type="radio" name="aud" [checked]="cSelected()" (change)="selectAudience()" />Only partners I pick</label>
      </div>
      @if (cSelected()) {
        <ul class="picker">
          @for (p of partners(); track p.businessId) {
            <li><label><input type="checkbox" [checked]="cPicked().has(p.businessId)" (change)="togglePick(p.businessId)" />{{ p.name }}
              @if (p.city) {<span class="muted small">&ngsp;{{ p.city }}</span>}</label></li>
          } @empty { <li class="muted">No partners yet.</li> }
        </ul>
      }

      @if (cError()) { <p class="status error" role="alert">{{ cError() }}</p> }
      <div class="form-actions">
        <button class="btn primary" [disabled]="!canSubmit() || cBusy()" (click)="submit()">{{ cBusy() ? 'Posting…' : 'Post status' }}</button>
        <span class="muted small">Disappears after 24 hours</span>
      </div>
    </dialog>
  `,
})
export class StatusComponent implements OnInit, OnDestroy {
  protected readonly store = inject(StatusStore);
  protected readonly me = inject(MeStore);
  private readonly chats = inject(ChatStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  @ViewChild('composer') private composer?: ElementRef<HTMLDialogElement>;

  protected readonly hue = avatarHue;
  protected readonly initials = initials;
  protected readonly tags = STATUS_TAGS;
  protected readonly bgs = STATUS_BGS;
  protected readonly tagText = tagLabel;

  protected readonly feed = this.store.feed;
  protected readonly isDistributor = computed(() => this.me.activeBusiness()?.kind === 'distributor');
  protected readonly recent = computed(() => (this.feed()?.updates ?? []).filter(g => !g.muted && !g.allSeen));
  protected readonly viewed = computed(() => (this.feed()?.updates ?? []).filter(g => !g.muted && g.allSeen));
  protected readonly muted = computed(() => (this.feed()?.updates ?? []).filter(g => g.muted));

  /** What the viewer is showing: a group, the item index, and whether it's our own status. */
  protected readonly current = signal<{ group: StatusGroup; index: number; mine: boolean } | null>(null);
  protected readonly progress = signal(0);
  protected readonly paused = signal(false);
  private holding = false;
  private typing = false;
  private waitingForImage = false;
  private tick?: ReturnType<typeof setInterval>;
  /** Groups to play through in order after the opened one. */
  private queue: StatusGroup[] = [];

  protected replyText = '';
  protected readonly replying = signal(false);
  protected readonly toast = signal<{ text: string; chatId?: string } | null>(null);
  protected readonly askDelete = signal<string | null>(null);
  protected readonly viewersOf = signal<{ count: number; viewers: StatusViewer[] } | null>(null);

  // composer
  protected readonly composerOpen = signal(false);
  protected readonly cKind = signal<'text' | 'image'>('text');
  protected readonly cBg = signal<StatusBg>('green');
  protected readonly cTag = signal<StatusTag>('general');
  protected readonly cSelected = signal(false);
  protected readonly cPicked = signal<Set<string>>(new Set());
  protected readonly cPreview = signal<string | null>(null);
  protected readonly cBusy = signal(false);
  protected readonly cError = signal<string | null>(null);
  protected readonly partners = signal<Partner[]>([]);
  protected cBody = '';
  private cFile?: File;

  /** Deep links: /status?b=<businessId> from a chat header or the home page, /status?mine=1. Opened once the feed arrives. */
  private pending: { business?: string; mine: boolean } | null = null;

  constructor() {
    const q = this.route.snapshot.queryParamMap;
    if (q.get('b') || q.get('mine') === '1') this.pending = { business: q.get('b') ?? undefined, mine: q.get('mine') === '1' };

    // Keep the open group in step with fresh feed data (new view counts, new items) without restarting playback.
    effect(() => {
      const f = this.feed();
      untracked(() => {
        if (f && this.pending) {
          const want = this.pending;
          this.pending = null;
          const g = want.mine ? f.mine : f.updates.find(x => x.businessId === want.business);
          if (g?.items.length) this.open(g, want.mine);
          return;
        }
        const cur = this.current();
        if (!f || !cur) return;
        const fresh = cur.mine ? f.mine : f.updates.find(g => g.businessId === cur.group.businessId);
        if (!fresh || !fresh.items.length) { this.close(); return; }
        const id = cur.group.items[cur.index]?.id;
        const idx = Math.max(0, fresh.items.findIndex(i => i.id === id));
        this.current.set({ ...cur, group: fresh, index: idx });
      });
    });
  }

  ngOnInit(): void {
    void this.store.load();
  }

  ngOnDestroy(): void { clearInterval(this.tick); }

  // ---------------- list helpers ----------------
  protected ring(g: StatusGroup, mine = false): string {
    const n = g.items.length;
    if (!n) return 'var(--line-strong)';
    const gap = n > 1 ? 4 : 0;
    const seg = 360 / n;
    const stops: string[] = [];
    g.items.forEach((it, i) => {
      const color = mine ? 'var(--rx)' : it.seen ? 'var(--line-strong)' : 'var(--rx)';
      const a = i * seg, b = (i + 1) * seg - gap;
      stops.push(`${color} ${a}deg ${b}deg`);
      if (gap) stops.push(`transparent ${b}deg ${(i + 1) * seg}deg`);
    });
    return `conic-gradient(${stops.join(', ')})`;
  }
  protected totalViews(g: StatusGroup): number { return g.items.reduce((n, i) => n + (i.viewCount ?? 0), 0); }
  protected latestTag(g: StatusGroup): string | null { return tagLabel(g.items[g.items.length - 1]?.tag); }
  protected tag(i: StatusItem): string | null { return tagLabel(i.tag); }

  protected ago(iso: string): string {
    const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} min ago`;
    const h = Math.floor(mins / 60);
    return h < 24 ? `${h} h ago` : 'yesterday';
  }

  // ---------------- viewer ----------------
  protected open(g: StatusGroup, mine = false): void {
    if (!g.items.length) return;
    this.queue = mine ? [] : [...this.recent(), ...this.viewed()].filter(x => x.businessId !== g.businessId);
    // Resume at the first unseen item, like WhatsApp.
    const firstUnseen = mine ? 0 : g.items.findIndex(i => !i.seen);
    this.show({ group: g, index: firstUnseen >= 0 ? firstUnseen : 0, mine });
  }

  private show(state: { group: StatusGroup; index: number; mine: boolean }): void {
    this.current.set(state);
    this.askDelete.set(null);
    this.viewersOf.set(null);
    this.replyText = '';
    this.progress.set(0);
    this.paused.set(false);
    const item = state.group.items[state.index];
    this.waitingForImage = item.kind === 'image';
    if (!state.mine) this.store.markViewed(state.group, item);
    this.startTimer(item.kind === 'image' ? IMAGE_MS : TEXT_MS);
  }

  private startTimer(ms: number): void {
    clearInterval(this.tick);
    const step = 50;
    this.tick = setInterval(() => {
      if (this.paused() || this.holding || this.typing || this.waitingForImage || this.askDelete() || this.viewersOf()) return;
      const p = this.progress() + (step / ms) * 100;
      if (p >= 100) { this.progress.set(100); this.next(); } else this.progress.set(p);
    }, step);
  }

  protected imageReady(): void { this.waitingForImage = false; }
  private downAt = 0;
  protected hold(on: boolean): void {
    if (on && !this.holding) this.downAt = Date.now();
    this.holding = on;
  }
  /** A quick tap moves; a long press only paused, so letting go must not skip ahead. */
  protected tap(dir: 'next' | 'prev'): void {
    if (this.downAt && Date.now() - this.downAt > 350) { this.downAt = 0; return; }
    this.downAt = 0;
    if (dir === 'next') this.next(); else this.prev();
  }
  protected togglePause(): void { this.paused.update(p => !p); }
  protected replyFocus(on: boolean): void { this.typing = on; }

  protected next(): void {
    const cur = this.current();
    if (!cur) return;
    if (cur.index < cur.group.items.length - 1) { this.show({ ...cur, index: cur.index + 1 }); return; }
    const nextGroup = this.queue.shift();
    if (nextGroup) {
      const firstUnseen = nextGroup.items.findIndex(i => !i.seen);
      this.show({ group: nextGroup, index: firstUnseen >= 0 ? firstUnseen : 0, mine: false });
    } else this.close();
  }

  protected prev(): void {
    const cur = this.current();
    if (!cur) return;
    if (cur.index > 0) this.show({ ...cur, index: cur.index - 1 });
    else this.show({ ...cur, index: 0 });
  }

  protected close(): void {
    clearInterval(this.tick);
    this.current.set(null);
    this.viewersOf.set(null);
    this.askDelete.set(null);
    if (this.route.snapshot.queryParamMap.keys.length) void this.router.navigate([], { queryParams: {}, replaceUrl: true });
  }

  @HostListener('document:keydown', ['$event'])
  protected onKey(e: KeyboardEvent): void {
    if (!this.current() || this.typing || this.composerOpen()) return;
    if (e.key === 'ArrowRight') this.next();
    else if (e.key === 'ArrowLeft') this.prev();
    else if (e.key === 'Escape') this.close();
    else if (e.key === ' ') { e.preventDefault(); this.togglePause(); }
  }

  protected async openViewers(item: StatusItem): Promise<void> {
    try { this.viewersOf.set(await this.store.viewers(item.id)); }
    catch (e) { this.flash(problemMessage(e)); }
  }
  protected closeViewers(): void { this.viewersOf.set(null); }

  protected async sendReply(item: StatusItem): Promise<void> {
    const text = this.replyText.trim();
    if (!text) return;
    this.replying.set(true);
    try {
      const r = await this.store.reply(item.id, text);
      this.replyText = '';
      this.flash('Reply sent in your chat.', r.chatId);
    } catch (e) {
      this.flash(problemMessage(e));
    } finally {
      this.replying.set(false);
    }
  }

  protected async remove(id: string): Promise<void> {
    this.askDelete.set(null);
    try { await this.store.remove(id); this.flash('Status deleted.'); }
    catch (e) { this.flash(problemMessage(e)); }
  }

  protected async toggleMute(g: StatusGroup): Promise<void> {
    try {
      await this.store.mute(g.businessId, !g.muted);
      this.flash(g.muted ? `You'll see ${g.businessName}'s updates again.` : `${g.businessName}'s updates are muted. Find them under Muted.`);
    } catch (e) { this.flash(problemMessage(e)); }
  }

  private flash(text: string, chatId?: string): void {
    this.toast.set({ text, chatId });
    setTimeout(() => { if (this.toast()?.text === text) this.toast.set(null); }, 4000);
  }

  // ---------------- composer ----------------
  protected openComposer(): void {
    this.cKind.set('text'); this.cBg.set('green'); this.cTag.set('general'); this.cSelected.set(false); this.cPicked.set(new Set());
    this.cPreview.set(null); this.cError.set(null); this.cBody = ''; this.cFile = undefined;
    this.composerOpen.set(true);
    this.composer?.nativeElement.showModal();
    const b = this.me.activeBusiness();
    if (b && !this.partners().length) this.chats.partners(b.businessId).subscribe({ next: p => this.partners.set(p), error: () => {} });
  }

  protected selectAudience(): void { this.cSelected.set(true); }
  protected togglePick(id: string): void {
    this.cPicked.update(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  protected pick(e: Event): void {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { this.cError.set('Use a photo under 10 MB.'); return; }
    this.cFile = file;
    this.cError.set(null);
    const reader = new FileReader();
    reader.onload = () => this.cPreview.set(reader.result as string);
    reader.readAsDataURL(file);
  }

  protected canSubmit(): boolean {
    if (this.cSelected() && this.cPicked().size === 0) return false;
    return this.cKind() === 'text' ? this.cBody.trim().length > 0 : !!this.cFile;
  }

  protected async submit(): Promise<void> {
    this.cBusy.set(true);
    this.cError.set(null);
    try {
      await this.store.post({
        kind: this.cKind(), body: this.cBody.trim() || undefined, bg: this.cKind() === 'text' ? this.cBg() : undefined, tag: this.cTag(),
        file: this.cKind() === 'image' ? this.cFile : undefined, audienceIds: this.cSelected() ? [...this.cPicked()] : undefined,
      });
      this.composer?.nativeElement.close();
      const mine = this.feed()?.mine;
      if (mine?.items.length) this.open(mine, true);
      this.flash('Status posted. It disappears in 24 hours.');
    } catch (e) {
      this.cError.set(problemMessage(e));
    } finally {
      this.cBusy.set(false);
    }
  }
}
