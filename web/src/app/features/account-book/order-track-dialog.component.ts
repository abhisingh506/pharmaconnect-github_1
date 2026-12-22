import { DatePipe } from '@angular/common';
import { Component, ElementRef, ViewChild, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OrderTracking, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { problemMessage } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

/**
 * Where is my order? Placed, accepted, billed, out for delivery, delivered, each with its time. While the order is out for
 * delivery the chemist sees a 4-digit code to give at the door; the distributor's team enters it to mark the order delivered.
 */
@Component({
  selector: 'pc-order-track-dialog',
  standalone: true,
  imports: [DatePipe, FormsModule, IconComponent],
  template: `
    <dialog #dlg class="dialog track-dialog">
      <header class="panel-head">
        <h2>{{ t() ? 'Order ' + t()!.order.number : 'Order status' }}</h2>
        <button type="button" class="icon-btn" (click)="dlg.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button>
      </header>
      @if (t(); as t) {
        <p class="muted small">{{ t.isDistributor ? 'For ' + t.retailerName : 'From ' + t.distributorName }}, {{ t.order.lines.length }} item{{ t.order.lines.length === 1 ? '' : 's' }}@if (t.invoiceNumber) {. Bill {{ t.invoiceNumber }}, {{ rupees(t.invoiceTotal) }}}</p>
        <ol class="track-steps">
          @for (s of t.steps; track s.key) {
            <li [class.done]="s.done" [class.now]="s.current" [class.bad]="s.key === 'rejected' || s.key === 'cancelled'">
              <strong>{{ s.label }}</strong>
              @if (s.at) { <time class="muted small">{{ s.at | date: 'd MMM, h:mm a' }}</time> }
              @if (s.detail) { <span class="small">{{ s.detail }}</span> }
            </li>
          }
        </ol>
        @if (t.eta && t.order.status === 'dispatched') { <p class="small">Expected by {{ t.eta | date: 'EEE d MMM, h:mm a' }}</p> }
        @if (t.deliveryPerson?.phone; as ph) { <p class="small">{{ t.deliveryPerson!.name }} is bringing it. <a [href]="'tel:' + ph">Call {{ ph }}</a></p> }
        @if (t.code) {
          <div class="delivery-code"><span class="small">Delivery code</span><strong>{{ t.code }}</strong>
            <span class="muted small">Give it to the delivery person only when the goods are in your hands.</span></div>
        }
        @if (t.order.status === 'dispatched') {
          @if (!t.isDistributor) {
            <button class="btn primary" [disabled]="busy()" (click)="deliver()">I've received it</button>
          } @else {
            @if (t.codeRequired) {
              <label for="dcode">Chemist's delivery code</label>
              <input id="dcode" class="otp" inputmode="numeric" maxlength="4" autocomplete="off" [(ngModel)]="code" [disabled]="t.codeTriesLeft === 0" />
              @if (t.codeTriesLeft === 0) { <p class="small error">Too many wrong codes. Ask the chemist to tap "I've received it".</p> }
              @else { <p class="muted small">The chemist sees it under Order status. No code? They can tap "I've received it" themselves.</p> }
            }
            <button class="btn primary" [disabled]="busy() || (t.codeRequired && (code.trim().length !== 4 || t.codeTriesLeft === 0))" (click)="deliver()">Mark delivered</button>
          }
        }
      } @else if (!error()) { <p class="muted">Loading…</p> }
      @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
    </dialog>
  `,
})
export class OrderTrackDialogComponent {
  private readonly api = inject(DocsApi);
  readonly changed = output<void>();
  @ViewChild('dlg', { static: true }) private dlg!: ElementRef<HTMLDialogElement>;
  protected readonly t = signal<OrderTracking | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rupees = rupees;
  protected code = '';
  private id = '';

  open(orderId: string): void {
    this.id = orderId;
    this.t.set(null);
    this.code = '';
    this.error.set(null);
    this.dlg.nativeElement.showModal();
    void this.load();
  }

  private async load(): Promise<void> {
    const id = this.id;
    try {
      const t = await this.api.tracking(id);
      if (id === this.id) this.t.set(t);
    } catch (e) { if (id === this.id) this.error.set(problemMessage(e)); }
  }

  protected async deliver(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    let failed: string | null = null;
    try { await this.api.deliver(this.id, this.code.trim() || undefined); this.changed.emit(); }
    catch (e) { failed = problemMessage(e); }
    this.code = '';
    await this.load(); // a wrong code uses up a try, so refresh either way
    if (failed) this.error.set(failed);
    this.busy.set(false);
  }
}
