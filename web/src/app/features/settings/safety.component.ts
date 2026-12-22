import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { BlockEntry, MyReport, REPORT_REASONS } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { Feedback } from '../../core/feedback';

@Component({
  selector: 'pc-safety',
  standalone: true,
  imports: [DatePipe],
  template: `
    <section class="page narrow">
      <h1>Blocked and reports</h1>

      <h2>Blocked</h2>
      <p class="muted">Blocking a business stops messages both ways for everyone in both teams. Blocking a person hides
        your photo, about, number and online status from each other.</p>
      <ul class="rows">
        @for (b of blocks(); track b.id) {
          <li class="row">
            <div><strong>{{ b.targetName }}</strong>
              <p class="muted small">{{ b.kind === 'business' ? 'Business, blocked for ' + b.asBusinessName : 'Person' }}, {{ b.createdAt | date: 'd MMM y' }}</p></div>
            <button class="btn" [disabled]="fb.busy()" (click)="unblock(b)">Unblock</button>
          </li>
        } @empty { <li class="row muted">You haven't blocked anyone.</li> }
      </ul>

      <h2>My reports</h2>
      <p class="muted">Reports are reviewed within 24 hours. You'll see the outcome here; the reported business isn't told who reported it.</p>
      <ul class="rows">
        @for (r of reports(); track r.id) {
          <li class="row">
            <div><strong>{{ r.targetName ?? 'Report' }}</strong>
              <p class="muted small">{{ reasonLabel(r.reason) }}, sent {{ r.createdAt | date: 'd MMM y' }}</p></div>
            <span class="tag">{{ r.outcome ?? 'Under review' }}</span>
          </li>
        } @empty { <li class="row muted">No reports.</li> }
      </ul>
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
    </section>
  `,
})
export class SafetyComponent implements OnInit {
  private readonly store = inject(ChatStore);
  protected readonly blocks = signal<BlockEntry[]>([]);
  protected readonly reports = signal<MyReport[]>([]);
  protected readonly fb = new Feedback();

  ngOnInit(): void {
    this.store.blocks().subscribe({ next: b => this.blocks.set(b), error: e => this.fb.fail(e) });
    this.store.myReports().subscribe({ next: r => this.reports.set(r), error: e => this.fb.fail(e) });
  }

  protected async unblock(b: BlockEntry): Promise<void> {
    this.fb.start();
    try {
      await this.store.unblock(b.id);
      this.blocks.update(list => list.filter(x => x.id !== b.id));
      await this.store.loadChats(true);
      this.fb.ok(`${b.targetName} unblocked.`);
    } catch (e) { this.fb.fail(e); }
  }

  protected reasonLabel(v: string): string { return REPORT_REASONS.find(r => r.value === v)?.label ?? v; }
}
