import { Component, ElementRef, OnInit, ViewChild, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MeStore } from '../../core/api.service';
import { Chat, ChatMessage, Contact } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { problemMessage } from '../../core/models';

/** Pick people from your trade partners' teams and your own team. */
@Component({
  selector: 'pc-contact-picker',
  standalone: true,
  imports: [FormsModule],
  template: `
    <input [(ngModel)]="filter" placeholder="Search people or businesses" aria-label="Search people" />
    <ul class="picker">
      @for (c of visible(); track c.userId) {
        @if (matches(c)) {
        <li>
          <label><input type="checkbox" [checked]="selected().has(c.userId)" (change)="toggle(c.userId)" />
            <span><strong>{{ c.displayName ?? 'Team member' }}</strong><br /><span class="muted small">{{ c.businessName ?? '' }}</span></span></label>
        </li>
        }
      } @empty { <li class="muted">No contacts yet. Start chats with businesses first.</li> }
    </ul>
  `,
})
export class ContactPickerComponent {
  readonly contacts = input.required<Contact[]>();
  readonly exclude = input<string[]>([]);
  readonly selected = signal(new Set<string>());
  protected filter = '';
  protected readonly visible = computed(() => this.contacts().filter(c => !this.exclude().includes(c.userId)));

  protected toggle(id: string): void {
    this.selected.update(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  protected matches(c: Contact): boolean {
    const f = this.filter.toLowerCase();
    return !f || (c.displayName ?? '').toLowerCase().includes(f) || (c.businessName ?? '').toLowerCase().includes(f);
  }
}

@Component({
  selector: 'pc-new-group-dialog',
  standalone: true,
  imports: [FormsModule, ContactPickerComponent],
  template: `
    <dialog #dlg class="dialog">
      <form class="stack" (ngSubmit)="create()">
        <h2>New group</h2>
        <label for="gname">Group name</label>
        <input id="gname" name="gname" [(ngModel)]="title" maxlength="100" required placeholder="e.g. Sector 18 chemists" />
        <span class="label">Add people</span>
        <pc-contact-picker #picker [contacts]="contacts()" />
        @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
        <div class="row-actions">
          <button type="button" class="btn" (click)="dlg.close()">Cancel</button>
          <button class="btn primary" [disabled]="!title.trim() || busy()">Create group</button>
        </div>
      </form>
    </dialog>
  `,
})
export class NewGroupDialogComponent {
  private readonly store = inject(ChatStore);
  private readonly me = inject(MeStore);
  readonly created = output<{ chatId: string; skipped: string[] }>();
  @ViewChild('dlg', { static: true }) private dlg!: ElementRef<HTMLDialogElement>;
  @ViewChild('picker') private picker?: ContactPickerComponent;
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected title = '';

  open(): void {
    this.title = '';
    this.error.set(null);
    this.store.contacts().subscribe(c => this.contacts.set(c));
    this.dlg.nativeElement.showModal();
  }

  protected async create(): Promise<void> {
    this.busy.set(true);
    try {
      const r = await this.store.createGroup(this.title.trim(), [...(this.picker?.selected() ?? [])], this.me.activeBusiness()?.businessId);
      this.dlg.nativeElement.close();
      this.created.emit({ chatId: r.chat.id, skipped: r.members.needInvite.map(s => s.displayName ?? 'Someone') });
    } catch (e) {
      this.error.set(problemMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}

@Component({
  selector: 'pc-forward-dialog',
  standalone: true,
  template: `
    <dialog #dlg class="dialog">
      <div class="stack">
        <h2>Forward to</h2>
        <p class="muted small">Choose up to 5 chats.</p>
        <ul class="picker">
          @for (c of chats.sortedChats(); track c.id) {
            @if (!c.blockState && !c.suspended) {
              <li><label><input type="checkbox" [checked]="picked().has(c.id)" [disabled]="!picked().has(c.id) && picked().size >= 5"
                                (change)="toggle(c.id)" /> {{ c.title }}</label></li>
            }
          }
        </ul>
        <div class="row-actions">
          <button type="button" class="btn" (click)="dlg.close()">Cancel</button>
          <button class="btn primary" [disabled]="!picked().size" (click)="send()">Forward</button>
        </div>
      </div>
    </dialog>
  `,
})
export class ForwardDialogComponent {
  protected readonly chats = inject(ChatStore);
  @ViewChild('dlg', { static: true }) private dlg!: ElementRef<HTMLDialogElement>;
  protected readonly picked = signal(new Set<string>());
  private message?: ChatMessage;

  open(m: ChatMessage): void { this.message = m; this.picked.set(new Set()); this.dlg.nativeElement.showModal(); }
  protected toggle(id: string): void { this.picked.update(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; }); }
  protected send(): void { this.chats.forward(this.message!, [...this.picked()]); this.dlg.nativeElement.close(); }
}

/** Group info side panel: members, admins, invite link, permissions, leave. */
@Component({
  selector: 'pc-group-info',
  standalone: true,
  imports: [FormsModule, ContactPickerComponent],
  template: `
    @if (chat(); as c) {
      <aside class="group-info" aria-label="Group info">
        <header class="row-actions"><h2>Group info</h2><button class="link" (click)="closed.emit()">Close</button></header>
        @if (canEdit()) {
          <label for="gtitle">Name</label>
          <input id="gtitle" [ngModel]="c.title" #t (blur)="t.value !== c.title && save({ title: t.value })" maxlength="100" />
          <label for="gdesc">Description</label>
          <textarea id="gdesc" rows="2" [ngModel]="c.description ?? ''" #d (blur)="save({ description: d.value })" maxlength="500"></textarea>
        } @else {
          <p><strong>{{ c.title }}</strong></p>
          @if (c.description) { <p class="muted">{{ c.description }}</p> }
        }

        <h3>{{ c.memberCount }} members</h3>
        <ul class="rows">
          @for (m of c.members; track m.userId) {
            <li class="row">
              <span>{{ m.userId === me ? 'You' : m.displayName ?? 'Member' }} @if (m.role === 'admin') { <span class="tag">Admin</span> }</span>
              @if (isAdmin() && m.userId !== me) {
                <span class="row-actions">
                  <button class="link" (click)="act(chats.setAdmin(c.id, m.userId, m.role !== 'admin'))">{{ m.role === 'admin' ? 'Remove admin' : 'Make admin' }}</button>
                  <button class="link danger" (click)="act(chats.removeMember(c.id, m.userId))">Remove</button>
                </span>
              }
            </li>
          }
        </ul>

        @if (canAdd()) {
          <details class="add-members">
            <summary class="btn">Add people</summary>
            <pc-contact-picker #picker [contacts]="contacts()" [exclude]="memberIds()" />
            <button class="btn primary" (click)="add(picker.selected())">Add selected</button>
          </details>
          <div class="invite">
            <button class="btn" (click)="invite()">Create invite link</button>
            @if (link()) { <input readonly [value]="link()" aria-label="Invite link" (focus)="$any($event.target).select()" /> }
            @if (isAdmin()) { <button class="link" (click)="act(chats.resetInvites(c.id)); link.set(null)">Reset links</button> }
          </div>
        }

        @if (isAdmin()) {
          <h3>Group settings</h3>
          <label class="check"><input type="checkbox" [checked]="c.adminOnlySend" (change)="settings({ adminOnlySend: $any($event.target).checked })" /> Only admins can send messages</label>
          <label class="check"><input type="checkbox" [checked]="c.adminOnlyEditInfo" (change)="settings({ adminOnlyEditInfo: $any($event.target).checked })" /> Only admins can edit group info</label>
          <label class="check"><input type="checkbox" [checked]="c.adminOnlyAddMembers" (change)="settings({ adminOnlyAddMembers: $any($event.target).checked })" /> Only admins can add people</label>
        }

        @if (note()) { <p class="status" [class.error]="isError()" role="status">{{ note() }}</p> }
        <button class="btn danger leave" (click)="leave()">Leave group</button>
      </aside>
    }
  `,
})
export class GroupInfoComponent implements OnInit {
  protected readonly chats = inject(ChatStore);
  readonly chat = input.required<Chat>();
  readonly closed = output<void>();
  protected readonly me = this.chats.myUserId;
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly link = signal<string | null>(null);
  protected readonly note = signal<string | null>(null);
  protected readonly isError = signal(false);
  protected readonly isAdmin = computed(() => this.chat().myRole === 'admin');
  protected readonly canEdit = computed(() => this.isAdmin() || !this.chat().adminOnlyEditInfo);
  protected readonly canAdd = computed(() => this.isAdmin() || !this.chat().adminOnlyAddMembers);
  protected readonly memberIds = computed(() => this.chat().members.map(m => m.userId));

  ngOnInit(): void {
    void this.chats.refreshChat(this.chat().id); // full member list for big groups
    this.chats.contacts().subscribe(c => this.contacts.set(c));
  }

  protected async act(p: Promise<unknown>): Promise<void> {
    try { await p; await this.chats.refreshChat(this.chat().id); this.show(null); } catch (e) { this.show(problemMessage(e), true); }
  }
  protected save(body: { title?: string; description?: string }): void { void this.act(this.chats.updateGroup(this.chat().id, body)); }
  protected settings(body: object): void { void this.act(this.chats.groupSettings(this.chat().id, body)); }

  protected async add(ids: Set<string>): Promise<void> {
    try {
      const r = await this.chats.addMembers(this.chat().id, [...ids]);
      await this.chats.refreshChat(this.chat().id);
      this.show(r.needInvite.length
        ? `${r.needInvite.map(n => n.displayName ?? 'Someone').join(', ')} can't be added directly because of their privacy settings. Send them an invite link.`
        : `${r.added.length} added.`);
    } catch (e) { this.show(problemMessage(e), true); }
  }

  protected async invite(): Promise<void> {
    try { const l = await this.chats.createInvite(this.chat().id); this.link.set(l.url); } catch (e) { this.show(problemMessage(e), true); }
  }

  protected async leave(): Promise<void> {
    if (!confirm('Leave this group?')) return;
    await this.act(this.chats.removeMember(this.chat().id, this.me));
    this.closed.emit();
  }

  private show(msg: string | null, error = false): void { this.note.set(msg); this.isError.set(error); }
}
