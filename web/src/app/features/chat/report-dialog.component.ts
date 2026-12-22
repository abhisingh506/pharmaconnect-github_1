import { Component, ElementRef, ViewChild, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Chat, REPORT_REASONS } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { problemMessage } from '../../core/models';

/** Report a business (with recent messages as evidence) or one message. */
@Component({
  selector: 'pc-report-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <dialog #dlg class="dialog" (close)="closed.emit()">
      <form class="stack" (ngSubmit)="submit()">
        <h2>Report {{ chat().title }}</h2>
        <p class="muted small">
          @if (seqs().length) { The selected message will be sent to PharmaConnect's review team. }
          @else { The last 10 messages from {{ chat().title }} will be sent to PharmaConnect's review team. }
          They won't be told who reported them.
        </p>
        <fieldset class="reasons">
          <legend>What's wrong?</legend>
          @for (r of reasons; track r.value) {
            <label><input type="radio" name="reason" [value]="r.value" [(ngModel)]="reason" /> {{ r.label }}</label>
          }
        </fieldset>
        <label for="notes">Details <span class="muted">(optional)</span></label>
        <textarea id="notes" name="notes" rows="3" maxlength="1000" [(ngModel)]="notes"></textarea>
        @if (canBlock()) {
          <label class="check"><input type="checkbox" name="block" [(ngModel)]="block" /> Also block {{ chat().title }}</label>
        }
        @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
        <div class="row-actions">
          <button type="button" class="btn" (click)="dlg.close()">Cancel</button>
          <button class="btn danger" [disabled]="!reason || busy()">Send report</button>
        </div>
      </form>
    </dialog>
  `,
})
export class ReportDialogComponent {
  private readonly store = inject(ChatStore);
  readonly chat = input.required<Chat>();
  readonly seqs = input<number[]>([]);
  readonly canBlock = input(false);
  readonly closed = output<void>();
  readonly done = output<string>();
  @ViewChild('dlg', { static: true }) private dlg!: ElementRef<HTMLDialogElement>;
  protected readonly reasons = REPORT_REASONS;
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected reason = '';
  protected notes = '';
  protected block = false;

  open(): void { this.reason = ''; this.notes = ''; this.block = false; this.error.set(null); this.dlg.nativeElement.showModal(); }

  protected async submit(): Promise<void> {
    const c = this.chat();
    const seqs = this.seqs().length ? this.seqs()
      : (this.store.messages().get(c.id) ?? []).filter(m => m.seq && m.senderUserId !== this.store.myUserId).slice(-10).map(m => m.seq!);
    this.busy.set(true);
    try {
      const r = await this.store.report({ chatId: c.id, targetBusinessId: c.otherBusinessId, messageSeqs: seqs, reason: this.reason, notes: this.notes || undefined, block: this.block });
      if (this.block) await this.store.refreshChat(c.id);
      this.dlg.nativeElement.close();
      this.done.emit(r.message);
    } catch (e) {
      this.error.set(problemMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
