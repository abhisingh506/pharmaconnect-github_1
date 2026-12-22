import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminReport, REPORT_REASONS } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { Feedback } from '../../core/feedback';

@Component({
  selector: 'pc-admin-reports',
  standalone: true,
  imports: [DatePipe, FormsModule],
  template: `
    <section class="page">
      <h1>Reports</h1>
      <p class="muted">Highest priority first: priority counts how many different businesses reported the same target this week.
        Every action needs a reason; it goes into the audit log. IT Rules: acknowledge within 24 hours, resolve within 15 days.</p>
      <div class="row-actions start">
        <label for="status" class="sr-only">Status</label>
        <select id="status" [(ngModel)]="status" (ngModelChange)="load()">
          <option value="open">Open</option><option value="actioned">Actioned</option><option value="dismissed">Dismissed</option>
        </select>
      </div>
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }

      @for (r of reports(); track r.id) {
        <article class="review" [class.urgent]="r.priority >= 3">
          <header>
            <h2>{{ r.targetBusinessName ?? r.targetUserName ?? 'Unknown target' }}
              @if (r.targetBusinessSuspended) { <span class="tag">Suspended</span> }
              @if (r.targetUserStatus === 'suspended') { <span class="tag">User suspended</span> }</h2>
            <p class="muted">{{ reasonLabel(r.reason) }}, priority {{ r.priority }}, {{ r.priorReportsAgainstTarget }} earlier report(s).
              Reported {{ r.createdAt | date: 'd MMM, h:mm a' }} by {{ r.reporterName ?? 'a user' }}@if (r.reporterBusinessName) { ({{ r.reporterBusinessName }}) }.</p>
          </header>
          @if (r.notes) { <blockquote class="quote">{{ r.notes }}</blockquote> }
          @if (r.evidence.length) {
            <ol class="evidence">
              @for (e of r.evidence; track e.seq) {
                <li><span class="muted small">{{ e.createdAt | date: 'd MMM, h:mm a' }}, {{ e.senderName ?? 'Unknown' }}:</span>
                  {{ e.body ?? '[' + e.kind + ']' }}</li>
              }
            </ol>
          }
          @if (status === 'open') {
            <div class="review-actions">
              <label class="sr-only" [for]="'note-' + r.id">Reason for action</label>
              <input [id]="'note-' + r.id" [(ngModel)]="notes[r.id]" placeholder="Reason for your decision" />
              <select [(ngModel)]="actions[r.id]" [attr.aria-label]="'Action for report ' + r.id">
                <option value="dismiss">Dismiss</option>
                <option value="warn">Warn</option>
                @if (r.targetUserId) { <option value="suspend_user">Suspend the person</option> }
                @if (r.targetBusinessId) {
                  <option value="suspend_business">Suspend the business</option>
                  <option value="revoke_verification">Remove verified badge</option>
                }
              </select>
              <button class="btn primary" [disabled]="fb.busy()" (click)="resolve(r)">Apply</button>
            </div>
          }
        </article>
      } @empty { <p class="empty">Nothing in this list.</p> }
    </section>
  `,
})
export class AdminReportsComponent implements OnInit {
  private readonly store = inject(ChatStore);
  protected readonly reports = signal<AdminReport[]>([]);
  protected readonly fb = new Feedback();
  protected status = 'open';
  protected notes: Record<string, string> = {};
  protected actions: Record<string, string> = {};

  ngOnInit(): void { this.load(); }

  protected load(): void {
    this.store.adminReports(this.status).subscribe({ next: r => this.reports.set(r), error: e => this.fb.fail(e) });
  }

  protected resolve(r: AdminReport): void {
    const action = this.actions[r.id] ?? 'dismiss';
    this.fb.start();
    this.store.resolveReport(r.id, action, this.notes[r.id] ?? '').subscribe({
      next: () => { this.reports.update(list => list.filter(x => x.id !== r.id)); this.fb.ok('Done.'); },
      error: e => this.fb.fail(e),
    });
  }

  protected reasonLabel(v: string): string { return REPORT_REASONS.find(r => r.value === v)?.label ?? v; }
}
