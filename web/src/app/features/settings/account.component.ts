import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api, MeStore } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { Feedback } from '../../core/feedback';

@Component({
  selector: 'pc-account',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="page narrow">
      <h1>Account</h1>

      <h2>Change mobile number</h2>
      <p class="muted">Your chats, businesses and team roles move to the new number.</p>
      <form class="stack" (ngSubmit)="phoneStep() === 'enter' ? requestPhone() : confirmPhone()">
        <label for="newPhone">New mobile number</label>
        <div class="phone-field">
          <span aria-hidden="true">+91</span>
          <input id="newPhone" name="newPhone" inputmode="numeric" maxlength="10" [(ngModel)]="newPhone" [disabled]="phoneStep() === 'code'" />
        </div>
        @if (phoneStep() === 'code') {
          <label for="phoneCode">OTP sent to the new number</label>
          <input id="phoneCode" name="phoneCode" class="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" [(ngModel)]="phoneCode" />
        }
        <button class="btn primary" [disabled]="phoneFb.busy()">{{ phoneStep() === 'enter' ? 'Send OTP' : 'Change number' }}</button>
        @if (phoneFb.message()) { <p class="status" [class.error]="phoneFb.isError()" role="status">{{ phoneFb.message() }}</p> }
      </form>

      <h2>Download my data</h2>
      <p class="muted">Get a copy of your profile, settings and messages. It takes up to 24 hours; the link appears here and on your phone.</p>
      <button class="btn" [disabled]="exportFb.busy()" (click)="requestExport()">Request my data</button>
      @if (exportFb.message()) { <p class="status" [class.error]="exportFb.isError()" role="status">{{ exportFb.message() }}</p> }

      <h2 class="danger">Delete account</h2>
      <p class="muted">This erases your name, photo, number and personal chats and logs out every device.
        Invoices and payment records stay with the businesses involved, as GST law requires them to keep these.</p>
      @if (deleteStep() === 'start') {
        <button class="btn danger" [disabled]="deleteFb.busy()" (click)="requestDelete()">Delete my account</button>
      } @else {
        <form class="stack" (ngSubmit)="confirmDelete()">
          <label for="deleteCode">Enter the OTP sent to {{ store.me()?.phone }}</label>
          <input id="deleteCode" name="deleteCode" class="otp" inputmode="numeric" maxlength="6" [(ngModel)]="deleteCode" />
          <button class="btn danger" [disabled]="deleteFb.busy() || deleteCode.length !== 6">Permanently delete account</button>
        </form>
      }
      @if (deleteFb.message()) { <p class="status" [class.error]="deleteFb.isError()" role="status">{{ deleteFb.message() }}</p> }
    </section>
  `,
})
export class AccountComponent {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  protected readonly store = inject(MeStore);
  protected readonly phoneFb = new Feedback();
  protected readonly exportFb = new Feedback();
  protected readonly deleteFb = new Feedback();
  protected readonly phoneStep = signal<'enter' | 'code'>('enter');
  protected readonly deleteStep = signal<'start' | 'code'>('start');
  protected newPhone = '';
  protected phoneCode = '';
  protected deleteCode = '';

  protected requestPhone(): void {
    this.phoneFb.start();
    this.api.requestPhoneChange(this.newPhone).subscribe({
      next: r => { this.phoneStep.set('code'); this.phoneFb.ok(`OTP sent to ${r.phone}.`); },
      error: e => this.phoneFb.fail(e),
    });
  }

  protected confirmPhone(): void {
    this.phoneFb.start();
    this.api.confirmPhoneChange(this.newPhone, this.phoneCode).subscribe({
      next: async () => {
        await this.store.load();
        this.phoneStep.set('enter');
        this.newPhone = this.phoneCode = '';
        this.phoneFb.ok('Mobile number changed.');
      },
      error: e => this.phoneFb.fail(e),
    });
  }

  protected requestExport(): void {
    this.exportFb.start();
    this.api.requestDataExport().subscribe({
      next: r => this.exportFb.ok(r.status === 'ready' && r.downloadUrl ? 'Your data is ready.' : 'Request received. We\'ll notify you when it\'s ready.'),
      error: e => this.exportFb.fail(e),
    });
  }

  protected requestDelete(): void {
    this.deleteFb.start();
    this.api.requestDeletion().subscribe({
      next: () => { this.deleteStep.set('code'); this.deleteFb.ok(); },
      error: e => this.deleteFb.fail(e),
    });
  }

  protected confirmDelete(): void {
    this.deleteFb.start();
    this.api.confirmDeletion(this.deleteCode).subscribe({
      next: () => this.auth.clearSession(),
      error: e => this.deleteFb.fail(e),
    });
  }
}
