import { DatePipe } from '@angular/common';
import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MeStore } from '../../core/api.service';
import { Broadcast, BroadcastList, Partner } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { Feedback } from '../../core/feedback';

@Component({
  selector: 'pc-broadcasts',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <section class="page">
      <h1>Broadcasts</h1>
      <p class="muted">Send one message to many partners at once. Each partner gets it in their own chat with you, so replies
        come back to the right place. Only verified businesses can broadcast; partners who blocked you are skipped.</p>

      @if (business(); as b) {
        <form class="stack wide" (ngSubmit)="send()">
          <label for="target">Send to</label>
          <select id="target" name="target" [(ngModel)]="target">
            <option value="all">All my {{ b.kind === 'distributor' ? 'retailers' : 'distributors' }} ({{ partners().length }})</option>
            @for (l of lists(); track l.id) { <option [value]="l.id">{{ l.name }} ({{ l.count }})</option> }
          </select>
          <label for="msg">Message</label>
          <textarea id="msg" name="msg" rows="4" maxlength="4096" [(ngModel)]="text" placeholder="e.g. New scheme: Dolo 650, 10+1 till 30 Nov"></textarea>
          <label class="btn file-btn">{{ file ? file.name : 'Attach photo or PDF (optional)' }}
            <input type="file" class="sr-only" accept="image/*,application/pdf,.xlsx" (change)="file = $any($event.target).files?.[0] ?? null" /></label>
          <button class="btn primary" [disabled]="fb.busy() || (!text.trim() && !file)">Send broadcast</button>
          @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
        </form>

        <h2>Lists</h2>
        <details class="list-editor">
          <summary class="btn">New list</summary>
          <div class="stack wide">
            <label for="lname">List name</label>
            <input id="lname" [(ngModel)]="listName" placeholder="e.g. Sector 18 chemists" />
            <input [(ngModel)]="partnerFilter" placeholder="Filter partners" aria-label="Filter partners" />
            <ul class="picker">
              @for (p of filteredPartners(); track p.businessId) {
                <li><label><input type="checkbox" [checked]="picked().has(p.businessId)" (change)="togglePartner(p.businessId)" />
                  {{ p.name }} <span class="muted small">{{ p.city ?? '' }}</span></label></li>
              }
            </ul>
            <button class="btn primary" [disabled]="!listName.trim() || !picked().size" (click)="saveList()">Save list ({{ picked().size }})</button>
          </div>
        </details>
        <ul class="rows">
          @for (l of lists(); track l.id) {
            <li class="row"><span><strong>{{ l.name }}</strong> <span class="muted small">{{ l.count }} businesses</span></span>
              <button class="link danger" (click)="deleteList(l)">Delete</button></li>
          }
        </ul>

        <h2>Sent</h2>
        <ul class="rows">
          @for (h of history(); track h.id) {
            <li class="row">
              <div><strong>{{ h.listName ?? (h.allPartners ? 'All partners' : 'List') }}</strong>
                <p class="muted small">{{ h.preview }}</p>
                <p class="muted small">{{ h.createdAt | date: 'd MMM, h:mm a' }}</p></div>
              <span class="stats">
                @if (h.status === 'sent') { Delivered {{ h.delivered }}/{{ h.recipients }}, read {{ h.read }} }
                @else { {{ h.status === 'failed' ? 'Failed' : 'Sending…' }} }
              </span>
            </li>
          } @empty { <li class="row muted">No broadcasts yet.</li> }
        </ul>
      } @else {
        <p>Register or join a business to send broadcasts.</p>
      }
    </section>
  `,
})
export class BroadcastsComponent implements OnInit {
  private readonly chats = inject(ChatStore);
  private readonly me = inject(MeStore);
  protected readonly business = computed(() => this.me.activeBusiness());
  protected readonly partners = signal<Partner[]>([]);
  protected readonly lists = signal<BroadcastList[]>([]);
  protected readonly history = signal<Broadcast[]>([]);
  protected readonly picked = signal(new Set<string>());
  protected readonly fb = new Feedback();
  protected target = 'all';
  protected text = '';
  protected file: File | null = null;
  protected listName = '';
  protected partnerFilter = '';
  private poll?: ReturnType<typeof setInterval>;

  constructor() {
    effect(() => { if (this.business()) this.load(); });
  }

  ngOnInit(): void {}

  protected filteredPartners(): Partner[] {
    const f = this.partnerFilter.toLowerCase();
    return this.partners().filter(p => !f || p.name.toLowerCase().includes(f) || (p.city ?? '').toLowerCase().includes(f));
  }

  protected togglePartner(id: string): void {
    this.picked.update(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  protected async send(): Promise<void> {
    const b = this.business()!;
    this.fb.start();
    try {
      await this.chats.sendBroadcast(b.businessId, this.target === 'all' ? { allPartners: true } : { listId: this.target, allPartners: false }, this.text.trim(), this.file ?? undefined);
      this.text = '';
      this.file = null;
      this.fb.ok('Sending. Delivery counts update below.');
      this.loadHistory();
      clearInterval(this.poll);
      this.poll = setInterval(() => this.loadHistory(), 2000);
      setTimeout(() => clearInterval(this.poll), 30_000);
    } catch (e) { this.fb.fail(e); }
  }

  protected async saveList(): Promise<void> {
    try {
      await this.chats.saveBroadcastList(this.business()!.businessId, this.listName.trim(), [...this.picked()]);
      this.listName = '';
      this.picked.set(new Set());
      this.loadLists();
    } catch (e) { this.fb.fail(e); }
  }

  protected async deleteList(l: BroadcastList): Promise<void> {
    if (!confirm(`Delete the list "${l.name}"?`)) return;
    await this.chats.deleteBroadcastList(l.id);
    this.loadLists();
  }

  private load(): void {
    const id = this.business()!.businessId;
    this.chats.partners(id).subscribe({ next: p => this.partners.set(p), error: e => this.fb.fail(e) });
    this.loadLists();
    this.loadHistory();
  }
  private loadLists(): void { this.chats.broadcastLists(this.business()!.businessId).subscribe(l => this.lists.set(l)); }
  private loadHistory(): void { this.chats.broadcasts(this.business()!.businessId).subscribe(h => this.history.set(h)); }
}
