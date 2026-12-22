import { DatePipe } from '@angular/common';
import { Component, OnChanges, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MeStore } from '../../core/api.service';
import { Chat, Ledger, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { problemMessage } from '../../core/models';

@Component({
  selector: 'pc-ledger-panel',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink],
  template: `
    <aside class="group-info ledger" aria-label="Ledger">
      <header class="row-actions"><h2>Ledger</h2><button class="link" data-back (click)="closed.emit()">Close</button></header>
      <a class="btn" routerLink="/account-book" [queryParams]="{ chat: chat().id, tab: 'ledger' }">Statement, bills and receipts</a>
      @if (ledger(); as l) {
        <dl class="ledger-summary">
          <div><dt>Outstanding</dt><dd>{{ rupees(l.outstanding) }}</dd></div>
          <div [class.error]="l.overdue > 0"><dt>Overdue</dt><dd>{{ rupees(l.overdue) }}</dd></div>
          @if (l.pendingConfirmation > 0) { <div><dt>Awaiting confirmation</dt><dd>{{ rupees(l.pendingConfirmation) }}</dd></div> }
        </dl>
        <table class="aging">
          <caption class="sr-only">Overdue by age</caption>
          <tr><th>Not due</th><th>1–30</th><th>31–60</th><th>61–90</th><th>90+</th></tr>
          <tr><td>{{ short(l.aging.notDue) }}</td><td>{{ short(l.aging.days0To30) }}</td><td>{{ short(l.aging.days31To60) }}</td>
              <td>{{ short(l.aging.days61To90) }}</td><td>{{ short(l.aging.over90) }}</td></tr>
        </table>
        <p class="muted small">Credit: {{ l.creditDays }} days@if (l.creditLimit) {, limit {{ rupees(l.creditLimit) }}}
          @if (l.overCreditLimit) { <strong class="error">Over credit limit</strong> }</p>

        @if (distributor()) {
          <details>
            <summary class="link">Credit terms</summary>
            <div class="two">
              <span><label for="cd">Credit days</label><input id="cd" type="number" [(ngModel)]="creditDays" /></span>
              <span><label for="cl">Credit limit (₹)</label><input id="cl" type="number" [(ngModel)]="creditLimit" /></span>
            </div>
            <button class="btn" (click)="saveTerms()">Save terms</button>
          </details>
          @if (l.outstanding > 0) { <button class="btn" (click)="remind()">Send payment reminder</button> }
        } @else if (l.outstanding > 0) {
          <button class="btn primary" (click)="pay.emit()">Pay {{ rupees(l.overdue > 0 ? l.overdue : l.outstanding) }}</button>
        }

        <ol class="ledger-entries">
          @for (e of l.entries; track e.docId) {
            <li>
              <span><strong>{{ e.number }}</strong> <span class="muted small">{{ e.date | date: 'd MMM y' }}</span><br />
                <span class="small">{{ e.description }}</span></span>
              <span class="nums">@if (e.debit) { <span>{{ rupees(e.debit) }}</span> } @else { <span class="ok">− {{ rupees(e.credit) }}</span> }
                <span class="muted small">Bal {{ rupees(e.balance) }}</span></span>
            </li>
          } @empty { <li class="muted">No invoices or payments yet.</li> }
        </ol>
      }
      @if (note()) { <p class="status" [class.error]="isError()" role="status">{{ note() }}</p> }
    </aside>
  `,
})
export class LedgerPanelComponent implements OnChanges {
  private readonly api = inject(DocsApi);
  private readonly me = inject(MeStore);
  readonly chat = input.required<Chat>();
  readonly closed = output<void>();
  readonly pay = output<void>();
  protected readonly ledger = signal<Ledger | null>(null);
  protected readonly note = signal<string | null>(null);
  protected readonly isError = signal(false);
  protected readonly rupees = rupees;
  protected readonly distributor = computed(() =>
    this.me.me()?.memberships.find(x => x.businessId === this.chat().myBusinessId)?.kind === 'distributor');
  protected creditDays = 30;
  protected creditLimit: number | null = null;

  ngOnChanges(): void { void this.load(); }

  async load(): Promise<void> {
    try {
      const l = await this.api.ledger(this.chat().id);
      this.ledger.set(l);
      this.creditDays = l.creditDays;
      this.creditLimit = l.creditLimit ?? null;
    } catch (e) { this.show(problemMessage(e), true); }
  }

  protected short(n: number): string { return n ? rupees(n).replace('.00', '') : '–'; }

  protected async saveTerms(): Promise<void> {
    try { await this.api.setTerms(this.chat().id, Number(this.creditDays), this.creditLimit ? Number(this.creditLimit) : null); await this.load(); this.show('Saved.'); }
    catch (e) { this.show(problemMessage(e), true); }
  }

  protected async remind(): Promise<void> {
    try { await this.api.sendReminder(this.chat().id); this.show('Reminder sent.'); } catch (e) { this.show(problemMessage(e), true); }
  }

  private show(msg: string, error = false): void { this.note.set(msg); this.isError.set(error); }
}
