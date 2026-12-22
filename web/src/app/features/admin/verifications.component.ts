import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../../core/api.service';
import { Feedback } from '../../core/feedback';
import { AdminQueueItem } from '../../core/models';

@Component({
  selector: 'pc-verifications',
  standalone: true,
  imports: [DatePipe, FormsModule],
  template: `
    <section class="page">
      <h1>Licence reviews</h1>
      <p class="muted">Check that the licence number, name and validity on the document match what the business entered.
        The GSTIN can be cross-checked on the GST portal.</p>
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }

      @for (q of queue(); track q.businessId) {
        <article class="review">
          <header>
            <h2>{{ q.tradeName ?? q.legalName }}</h2>
            <p class="muted">{{ q.kind === 'distributor' ? 'Distributor' : 'Retailer' }}, submitted {{ q.submittedAt | date: 'd MMM, h:mm a' }}
              by {{ q.ownerName ?? 'owner' }} ({{ q.ownerPhone }})</p>
          </header>
          <dl class="licence-strip">
            <div><dt>Legal name</dt><dd>{{ q.legalName }}</dd></div>
            <div><dt>GSTIN</dt><dd>{{ q.gstin ?? 'None' }}</dd></div>
            <div><dt>Drug licence</dt><dd>{{ q.drugLicenseNo }}</dd></div>
            <div><dt>Valid till</dt><dd>{{ q.drugLicenseExpiry | date: 'd MMM y' }}</dd></div>
          </dl>
          <p class="muted small">{{ q.address?.line1 }} {{ q.address?.city }} {{ q.address?.state }} {{ q.address?.pincode }}</p>
          <p>@for (d of q.documents; track d.id) { <a [href]="d.url" target="_blank" rel="noopener" class="doc-link">{{ d.docType.replace('_', ' ') }}</a> }</p>
          <div class="review-actions">
            <label class="sr-only" [for]="'note-' + q.businessId">Note to the business</label>
            <input [id]="'note-' + q.businessId" [(ngModel)]="notes[q.businessId]" placeholder="Note (required when asking for changes)" />
            <button class="btn" [disabled]="fb.busy()" (click)="decide(q, false)">Ask for changes</button>
            <button class="btn primary" [disabled]="fb.busy()" (click)="decide(q, true)">Approve</button>
          </div>
        </article>
      } @empty {
        <p class="empty">No businesses are waiting for review.</p>
      }
    </section>
  `,
})
export class VerificationsComponent implements OnInit {
  private readonly api = inject(Api);
  protected readonly queue = signal<AdminQueueItem[]>([]);
  protected readonly fb = new Feedback();
  protected notes: Record<string, string> = {};

  ngOnInit(): void {
    this.api.verificationQueue().subscribe({ next: q => this.queue.set(q), error: e => this.fb.fail(e) });
  }

  protected decide(q: AdminQueueItem, approve: boolean): void {
    this.fb.start();
    this.api.decideVerification(q.businessId, approve, this.notes[q.businessId]).subscribe({
      next: () => {
        this.queue.update(list => list.filter(x => x.businessId !== q.businessId));
        this.fb.ok(approve ? `${q.legalName} approved.` : `Sent back to ${q.legalName}.`);
      },
      error: e => this.fb.fail(e),
    });
  }
}
