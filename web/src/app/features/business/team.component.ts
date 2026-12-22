import { DatePipe } from '@angular/common';
import { Component, OnChanges, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, MeStore } from '../../core/api.service';
import { Feedback } from '../../core/feedback';
import { ASSIGNABLE_ROLES, Invite, Member, Role, roleLabel } from '../../core/models';
import { PermissionDef } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';

@Component({
  selector: 'pc-team',
  standalone: true,
  imports: [FormsModule, DatePipe],
  template: `
    <section class="page">
      <h1>Team</h1>
      <p class="muted">People you add here can chat with your trade partners on behalf of the business.
        When you remove someone, their access ends straight away and the chats stay with the business.</p>

      <form class="invite-form" (ngSubmit)="invite()">
        <div class="field">
          <label for="invPhone">Mobile number</label>
          <div class="phone-field"><span aria-hidden="true">+91</span>
            <input id="invPhone" name="invPhone" inputmode="numeric" maxlength="10" [(ngModel)]="invPhone" required /></div>
        </div>
        <div class="field">
          <label for="invRole">Role</label>
          <select id="invRole" name="invRole" [(ngModel)]="invRole">
            @for (r of assignable(); track r.value) { <option [value]="r.value">{{ r.label }}</option> }
          </select>
        </div>
        <button class="btn primary" [disabled]="fb.busy() || invPhone.length !== 10">Send invite</button>
      </form>
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }

      <h2>Members ({{ members().length }})</h2>
      <ul class="rows">
        @for (m of members(); track m.userId) {
          <li class="row">
            <div class="member">
              <div class="avatar" aria-hidden="true">
                @if (m.avatarUrl) { <img [src]="m.avatarUrl" alt="" /> } @else { {{ (m.displayName ?? '?')[0] }} }
              </div>
              <div>
                <strong>{{ m.displayName ?? 'New member' }}@if (m.isYou) { (you) }</strong>
                <p class="muted small">{{ m.phone }}, joined {{ m.joinedAt | date: 'd MMM y' }}</p>
              </div>
            </div>
            <div class="row-actions">
              @if (canChange(m)) {
                <label class="sr-only" [for]="'role-' + m.userId">Role for {{ m.displayName }}</label>
                <select [id]="'role-' + m.userId" [ngModel]="m.role" (ngModelChange)="changeRole(m, $event)">
                  @for (r of assignable(); track r.value) { <option [value]="r.value">{{ r.label }}</option> }
                </select>
                @if (myRole() === 'owner') { <button class="btn" (click)="makeOwner(m)">Make owner</button> }
                <button class="btn danger" (click)="remove(m)">Remove</button>
                <button class="btn" (click)="editing.set(editing() === m.userId ? null : m.userId)">Permissions</button>
              } @else {
                <span class="tag">{{ roleLabel(m.role) }}</span>
              }
            </div>
            @if (editing() === m.userId) {
              <fieldset class="perm-grid">
                <legend>What {{ m.displayName ?? 'this person' }} can do</legend>
                @for (d of catalog(); track d.key) {
                  <label class="check"><input type="checkbox" [checked]="m.permissions[d.key]" (change)="togglePerm(m, d.key, $any($event.target).checked)" />
                    {{ d.label }} <span class="muted small">({{ d.side === 'both' ? 'any side' : d.side }})</span></label>
                }
              </fieldset>
            }
          </li>
        }
      </ul>

      @if (invites().length) {
        <h2>Waiting to join</h2>
        <ul class="rows">
          @for (i of invites(); track i.id) {
            <li class="row">
              <div><strong>{{ i.phone }}</strong>
                <p class="muted small">{{ roleLabel(i.role) }}, invite expires {{ i.expiresAt | date: 'd MMM' }}</p></div>
              <button class="btn" (click)="revoke(i)">Withdraw</button>
            </li>
          }
        </ul>
      }
    </section>
  `,
})
export class TeamComponent implements OnChanges {
  private readonly api = inject(Api);
  private readonly store = inject(MeStore);
  readonly id = input.required<string>();
  protected readonly members = signal<Member[]>([]);
  protected readonly invites = signal<Invite[]>([]);
  protected readonly fb = new Feedback();
  protected readonly roleLabel = roleLabel;
  protected readonly myRole = computed(() => this.members().find(m => m.isYou)?.role);
  protected readonly assignable = computed(() =>
    ASSIGNABLE_ROLES.filter(r => this.myRole() === 'owner' || r.value !== 'admin'));
  private readonly docs = inject(DocsApi);
  protected readonly catalog = signal<PermissionDef[]>([]);
  protected readonly editing = signal<string | null>(null);
  protected invPhone = '';
  protected invRole: Role = 'staff';

  ngOnChanges(): void {
    this.store.selectedBusinessId.set(this.id());
    this.reload();
    if (!this.catalog().length) void this.docs.permissionCatalog().then(c => this.catalog.set(c));
  }

  /** Saves the full set; the server stores only the differences from the role's defaults. */
  protected async togglePerm(m: Member, key: string, on: boolean): Promise<void> {
    const next = { ...m.permissions, [key]: on };
    try {
      await this.docs.setPermissions(this.id(), m.userId, next);
      this.members.update(list => list.map(x => x.userId === m.userId ? { ...x, permissions: next } : x));
      this.fb.ok('Permissions saved.');
    } catch (e) { this.fb.fail(e); this.reload(); }
  }

  protected canChange(m: Member): boolean {
    const me = this.myRole();
    if (m.isYou || m.role === 'owner') return false;
    return me === 'owner' || (me === 'admin' && m.role !== 'admin');
  }

  protected invite(): void {
    this.fb.start();
    this.api.invite(this.id(), this.invPhone, this.invRole).subscribe({
      next: i => { this.invites.update(list => [i, ...list.filter(x => x.phone !== i.phone)]); this.invPhone = ''; this.fb.ok(`Invite sent to ${i.phone}.`); },
      error: e => this.fb.fail(e),
    });
  }

  protected changeRole(m: Member, role: Role): void {
    this.fb.start();
    this.api.changeRole(this.id(), m.userId, role).subscribe({
      next: () => { this.fb.ok(`${m.displayName ?? 'Member'} is now ${roleLabel(role)}.`); this.reload(); },
      error: e => { this.fb.fail(e); this.reload(); },
    });
  }

  protected remove(m: Member): void {
    if (!confirm(`Remove ${m.displayName ?? m.phone} from the team? Their access ends immediately.`)) return;
    this.fb.start();
    this.api.removeMember(this.id(), m.userId).subscribe({
      next: () => { this.members.update(list => list.filter(x => x.userId !== m.userId)); this.fb.ok('Removed.'); },
      error: e => this.fb.fail(e),
    });
  }

  protected makeOwner(m: Member): void {
    if (!confirm(`Make ${m.displayName ?? m.phone} the owner? You will become an admin and can't undo this yourself.`)) return;
    this.fb.start();
    this.api.transferOwnership(this.id(), m.userId).subscribe({
      next: async () => { await this.store.load(); this.reload(); this.fb.ok('Ownership transferred.'); },
      error: e => this.fb.fail(e),
    });
  }

  protected revoke(i: Invite): void {
    this.api.revokeInvite(this.id(), i.id).subscribe({
      next: () => this.invites.update(list => list.filter(x => x.id !== i.id)),
      error: e => this.fb.fail(e),
    });
  }

  private reload(): void {
    this.api.members(this.id()).subscribe({ next: m => this.members.set(m), error: e => this.fb.fail(e) });
    this.api.invites(this.id()).subscribe({ next: i => this.invites.set(i), error: () => this.invites.set([]) });
  }
}
