import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ConnectLink, parseConnect } from '../../core/connect';
import { native } from '../../core/native';
import { IconComponent } from '../../shared/icon.component';

@Component({
  selector: 'pc-scan',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    <section class="page narrow">
      <h1>Add a distributor</h1>
      <p class="muted">{{ canScan ? "Scan the PharmaConnect QR on your distributor's bill." : "Scan the QR on your distributor's bill with your phone camera, or type the code printed below it." }}</p>
      @if (canScan) { <button class="btn primary lg" (click)="scan()"><pc-icon name="camera" [size]="18" /> Scan QR</button> }
      <form class="stack scan-code" (ngSubmit)="open(typed)">
        <label for="code">{{ canScan ? 'Or type the 8-letter code' : '8-letter code' }}</label>
        <input id="code" name="code" class="mono-caps" [(ngModel)]="typed" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD 2345" />
        <button class="btn" [class.primary]="!canScan" [disabled]="typed.trim().length < 8">Continue</button>
      </form>
      @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
    </section>
  `,
})
export class ScanComponent {
  private readonly router = inject(Router);
  protected readonly canScan = !!native();
  protected readonly error = signal<string | null>(null);
  protected typed = '';

  protected async scan(): Promise<void> {
    this.error.set(null);
    try {
      const text = await native()!.scanQr();
      if (text) this.open(text);
    } catch { this.error.set('The camera could not open. Allow camera access in your phone settings, or type the code.'); }
  }

  protected open(text: string): void {
    const l: ConnectLink | null = parseConnect(text);
    if (!l) { this.error.set("That isn't a PharmaConnect code. Look for the QR marked PharmaConnect on the bill, not the UPI one."); return; }
    void this.router.navigate(['/d', l.code], { queryParams: l.party ? { p: l.party } : {} });
  }
}
