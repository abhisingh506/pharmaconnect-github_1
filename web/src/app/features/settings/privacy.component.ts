import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, MeStore } from '../../core/api.service';
import { Feedback } from '../../core/feedback';
import { Privacy, UserSettings } from '../../core/models';

type VisibilityKey = 'lastSeen' | 'photo' | 'about' | 'businessDetails';

@Component({
  selector: 'pc-privacy',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="page narrow">
      <h1>Privacy</h1>
      <p class="muted">"My trade partners" means businesses you have an active distributor or retailer link with.
        Invoices, orders and payment confirmations always keep delivery records for both sides.</p>

      @if (p(); as p) {
        <h2>Who can see my details</h2>
        <div class="rows">
          @for (item of visibilityItems; track item.key) {
            <div class="row">
              <label [for]="item.key">{{ item.label }}</label>
              <select [id]="item.key" [ngModel]="p[item.key]" (ngModelChange)="saveVisibility(item.key, $event)">
                <option value="everyone">Everyone</option>
                <option value="contacts">My trade partners</option>
                <option value="nobody">Nobody</option>
              </select>
            </div>
          }
        </div>

        <h2>Messages and groups</h2>
        <div class="rows">
          <div class="row">
            <label for="receipts">Read receipts
              <span class="muted block">If off, you also won't see when others read your messages.</span></label>
            <input id="receipts" type="checkbox" role="switch" [ngModel]="p.readReceipts" (ngModelChange)="save({ readReceipts: $event })" />
          </div>
          <div class="row">
            <label for="groupAdd">Who can add me to groups</label>
            <select id="groupAdd" [ngModel]="p.groupAdd" (ngModelChange)="save({ groupAdd: $event })">
              <option value="everyone">Everyone</option>
              <option value="contacts">My trade partners</option>
              <option value="nobody">Nobody (I'll get an invite link instead)</option>
            </select>
          </div>
          <div class="row">
            <label for="hidePhone">Hide my number from people I don't trade with</label>
            <input id="hidePhone" type="checkbox" role="switch" [ngModel]="p.hidePhoneInGroups" (ngModelChange)="save({ hidePhoneInGroups: $event })" />
          </div>
          <div class="row">
            <label for="disappear">Default timer for new chats
              <span class="muted block">Never applies to invoices, orders, payments or claims.</span></label>
            <select id="disappear" [ngModel]="p.defaultDisappearSeconds ?? null" (ngModelChange)="save({ defaultDisappearSeconds: $event })">
              <option [ngValue]="null">Off</option>
              <option [ngValue]="86400">24 hours</option>
              <option [ngValue]="604800">7 days</option>
              <option [ngValue]="7776000">90 days</option>
            </select>
          </div>
        </div>
      }

      @if (s(); as s) {
        <h2>Notifications</h2>
        <div class="rows">
          <div class="row">
            <label for="nMsg">Message notifications</label>
            <input id="nMsg" type="checkbox" role="switch" [ngModel]="s.notifications.messages"
                   (ngModelChange)="saveNotify('messages', $event)" />
          </div>
          <div class="row">
            <label for="nGrp">Group notifications</label>
            <input id="nGrp" type="checkbox" role="switch" [ngModel]="s.notifications.groups"
                   (ngModelChange)="saveNotify('groups', $event)" />
          </div>
          <div class="row">
            <label for="quiet">Quiet hours <span class="muted block">No sound or pop-ups in this time.</span></label>
            <span class="inline-fields">
              <input id="quiet" type="time" [ngModel]="s.notifications.quietStart" #qs (change)="saveQuiet(qs.value, qe.value)" aria-label="Quiet hours start" />
              <span>to</span>
              <input type="time" [ngModel]="s.notifications.quietEnd" #qe (change)="saveQuiet(qs.value, qe.value)" aria-label="Quiet hours end" />
            </span>
          </div>
        </div>
      }

      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
    </section>
  `,
})
export class PrivacyComponent implements OnInit {
  private readonly api = inject(Api);
  private readonly store = inject(MeStore);
  protected readonly fb = new Feedback();
  protected readonly p = signal<Privacy | null>(null);
  protected readonly s = signal<UserSettings | null>(null);
  protected readonly visibilityItems: { key: VisibilityKey; label: string }[] = [
    { key: 'lastSeen', label: 'Last seen and online' },
    { key: 'photo', label: 'Profile photo' },
    { key: 'about', label: 'About' },
    { key: 'businessDetails', label: 'Business details and licence numbers' },
  ];

  async ngOnInit(): Promise<void> {
    const me = this.store.me() ?? (await this.store.load());
    this.p.set(me.privacy);
    this.s.set(me.settings);
  }

  /** Saves each change immediately; reverts the screen if the server rejects it. */
  protected saveVisibility(key: VisibilityKey, value: Privacy[VisibilityKey]): void {
    this.save({ [key]: value });
  }

  protected save(change: Partial<Privacy>): void {
    const before = this.p()!;
    const next: Privacy = { ...before, ...change };
    this.p.set(next);
    this.fb.start();
    this.api.updatePrivacy(next).subscribe({
      next: saved => { this.p.set(saved); this.fb.ok('Saved.'); void this.store.load(); },
      error: e => { this.p.set(before); this.fb.fail(e); },
    });
  }

  // Angular templates can't use object spread, so the merge happens here.
  protected saveNotify(key: 'messages' | 'groups', on: boolean): void {
    const n = this.s()!.notifications;
    this.saveSettings({ notifications: { ...n, [key]: on } });
  }

  protected saveSettings(change: Partial<UserSettings>): void {
    const before = this.s()!;
    const next = { ...before, ...change };
    this.s.set(next);
    this.fb.start();
    this.api.updateSettings(next).subscribe({
      next: saved => { this.s.set(saved); this.fb.ok('Saved.'); },
      error: e => { this.s.set(before); this.fb.fail(e); },
    });
  }

  protected saveQuiet(start: string, end: string): void {
    if (!!start !== !!end) return; // wait until both times are set
    const n = this.s()!.notifications;
    this.saveSettings({ notifications: { ...n, quietStart: start || null, quietEnd: end || null } });
  }
}
