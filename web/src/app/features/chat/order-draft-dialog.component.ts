import { Component, ElementRef, ViewChild, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Chat, rupees } from '../../core/chat/chat.models';
import { DocsApi } from '../../core/chat/docs.api';
import { ErpApi, MatchCandidate, OrderDraft } from '../../core/chat/erp.api';
import { problemMessage } from '../../core/models';

interface Row { index: number; raw: string; name: string; qty: number | null; unit: string; itemCode: string; options: MatchCandidate[];
  status: string; substitutes: MatchCandidate[]; keep: boolean; }

/** Read an order from a photo, a voice note or pasted text, check every line, then place it. Nothing is ordered without this review. */
@Component({
  selector: 'pc-order-draft-dialog',
  standalone: true,
  imports: [FormsModule],
  template: `
    <dialog #dlg class="dialog draft-dialog">
      <div class="stack">
        <h2>{{ draft() ? 'Check the order' : 'Order from a photo or list' }}</h2>
        @if (!draft()) {
          <p class="muted small">Upload a photo of the handwritten list, or paste the order text. You'll check every line before it's placed.</p>
          <label class="btn file-btn">Choose photo
            <input type="file" class="sr-only" accept="image/*" (change)="fromPhoto($any($event.target).files?.[0])" /></label>
          <label for="otext">Or paste the list</label>
          <textarea id="otext" rows="5" [(ngModel)]="text" placeholder="dolo 650 - 20 strip&#10;azithral 500 - 5"></textarea>
          <button class="btn primary" [disabled]="busy() || !text.trim()" (click)="fromText()">Read order</button>
        } @else {
          @let d = draft()!;
          <div class="draft-layout">
            @if (d.previewUrl && d.source === 'photo') { <a [href]="d.previewUrl" target="_blank" rel="noopener"><img class="draft-photo" [src]="d.previewUrl" alt="Order photo" /></a> }
            @if (d.transcript && d.source === 'voice') { <p class="small"><strong>Heard:</strong> {{ d.transcript }}</p> }
            @if (!d.hasCatalog && d.usesMedicineMaster) { <p class="muted small">{{ chat().title }}'s own item list isn't connected yet, so items are matched to the national medicine list (no stock or price shown).</p> }
            @else if (!d.hasCatalog) { <p class="muted small">{{ chat().title }}'s item list isn't connected yet, so items are kept as written.</p> }
          </div>
          <table class="data draft-table">
            <thead><tr><th></th><th>Written</th><th>Item</th><th class="num">Qty</th><th>Unit</th></tr></thead>
            <tbody>
              @for (r of rows; track r.index) {
                <tr [class.needs-check]="r.status !== 'matched'">
                  <td><input type="checkbox" [(ngModel)]="r.keep" [attr.aria-label]="'Keep ' + r.name" /></td>
                  <td class="raw">{{ r.raw }}</td>
                  <td>
                    @if (r.options.length) {
                      <select [(ngModel)]="r.itemCode" [attr.aria-label]="'Item for ' + r.raw">
                        <option value="">As written: {{ r.name }}</option>
                        @for (o of r.options; track o.itemCode) {
                          <option [value]="key(o)">{{ o.name }} {{ o.pack ?? '' }}{{ o.company ? ' · ' + o.company : '' }}{{ stockLabel(o) }}{{ o.source === 'master' ? ' · medicine list' : '' }}</option>
                        }
                      </select>
                    } @else { <input [(ngModel)]="r.name" [attr.aria-label]="'Item name for ' + r.raw" /> }
                    @if (r.status === 'confirm') { <span class="tag">Check</span> }
                    @if (outOfStock(r) && r.substitutes.length) {
                      <p class="small">Out of stock. Same salt in stock:
                        @for (s of r.substitutes; track s.itemCode) { <button class="link" (click)="useSub(r, s)">{{ s.name }}</button> }</p>
                    }
                    <button class="link small" (click)="search(r)">Search another</button>
                  </td>
                  <td class="num"><input type="number" min="1" class="qty" [(ngModel)]="r.qty" [class.need]="r.keep && !r.qty" placeholder="Qty?" [attr.aria-label]="'Quantity for ' + r.raw" /></td>
                  <td><input class="unit" [(ngModel)]="r.unit" [attr.aria-label]="'Unit for ' + r.raw" /></td>
                </tr>
              }
            </tbody>
          </table>
          @if (d.unreadable.length) { <p class="small error">Couldn't read: {{ d.unreadable.join(', ') }}. Add these by hand if needed.</p> }
          <p class="muted small">{{ distributor() ? 'This order will be created as accepted, marked as entered from their ' + d.source + '.' : 'You can still cancel until the distributor accepts it.' }}</p>
          <div class="row-actions">
            <button class="btn" (click)="addRow()">Add item</button>
            <button class="btn primary" [disabled]="busy()" (click)="place()">Place order ({{ kept() }} items)</button>
          </div>
        }
        @if (busy()) { <p class="muted small" role="status">Reading…</p> }
        @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
        <div class="row-actions"><button class="btn" (click)="dlg.close()">Close</button></div>
      </div>
    </dialog>
  `,
})
export class OrderDraftDialogComponent {
  private readonly erp = inject(ErpApi);
  private readonly docs = inject(DocsApi);
  readonly chat = input.required<Chat>();
  readonly distributor = input(false);
  @ViewChild('dlg', { static: true }) private dlg!: ElementRef<HTMLDialogElement>;
  protected readonly draft = signal<OrderDraft | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected rows: Row[] = [];
  protected text = '';
  protected readonly rupees = rupees;

  /** Open empty, or straight from a chat message (photo, voice note or text). */
  open(fromMessageSeq?: number): void {
    this.draft.set(null);
    this.rows = [];
    this.text = '';
    this.error.set(null);
    this.dlg.nativeElement.showModal();
    if (fromMessageSeq) void this.run({ chatId: this.chat().id, fromMessageSeq });
  }

  protected async fromPhoto(file?: File): Promise<void> {
    if (!file) return;
    this.busy.set(true);
    try {
      const up = await this.docs.upload(this.chat().id, file);
      await this.run({ chatId: this.chat().id, mediaPath: up.mediaPath });
    } catch (e) { this.error.set(problemMessage(e)); this.busy.set(false); }
  }

  protected fromText(): void { void this.run({ chatId: this.chat().id, text: this.text }); }

  private async run(body: { chatId: string; text?: string; mediaPath?: string; fromMessageSeq?: number }): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      const d = await this.erp.draft(body);
      this.rows = d.lines.map(l => ({
        index: l.index, raw: l.raw, name: l.name, qty: l.qty ?? null, unit: l.unit ?? 'strip', itemCode: l.match ? this.key(l.match) : '',
        options: l.alternatives, status: l.status, substitutes: l.substitutes, keep: true,
      }));
      this.draft.set(d);
    } catch (e) { this.error.set(problemMessage(e)); }
    finally { this.busy.set(false); }
  }

  protected kept(): number { return this.rows.filter(r => r.keep && r.qty).length; }
  protected stockLabel(o: MatchCandidate): string { return o.stock == null ? '' : o.stock > 0 ? ` (stock ${o.stock})` : ' (out of stock)'; }
  /** Distributor item codes and medicine-list ids can overlap, so the choice carries its source. */
  protected key(o: MatchCandidate): string { return `${o.source}:${o.itemCode}`; }
  protected outOfStock(r: Row): boolean { return r.options.find(o => this.key(o) === r.itemCode)?.stock === 0; }

  protected useSub(r: Row, s: MatchCandidate): void {
    if (!r.options.some(o => this.key(o) === this.key(s))) r.options = [s, ...r.options];
    r.itemCode = this.key(s);
  }

  protected async search(r: Row): Promise<void> {
    const q = prompt('Search the item list', r.name)?.trim();
    if (!q) return;
    try {
      const found = await this.erp.searchItems(this.chat().id, q);
      r.options = found;
      r.itemCode = found[0] ? this.key(found[0]) : '';
      if (!found.length) this.error.set(`No item matching "${q}".`);
    } catch (e) { this.error.set(problemMessage(e)); }
  }

  protected addRow(): void {
    const index = this.rows.reduce((m, r) => Math.max(m, r.index), -1) + 1;
    this.rows.push({ index, raw: '(added)', name: '', qty: null, unit: 'strip', itemCode: '', options: [], status: 'unmatched', substitutes: [], keep: true });
  }

  protected async place(): Promise<void> {
    // A line without a quantity used to be left out silently; the chemist must fill it in or untick it.
    const missing = this.rows.filter(r => r.keep && !(Number(r.qty) > 0) && (r.itemCode || r.name.trim()));
    if (missing.length) {
      this.error.set(`Enter a quantity for ${missing.map(r => r.name).slice(0, 3).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}, or untick ${missing.length === 1 ? 'it' : 'them'}.`);
      return;
    }
    this.error.set(null);
    const lines = this.rows.filter(r => r.keep && r.qty && (r.itemCode || r.name.trim()))
      .map(r => {
        const [source, ...code] = r.itemCode.split(':');
        return { index: r.index, name: r.name.trim() || undefined, itemCode: r.itemCode ? code.join(':') : undefined,
          source: r.itemCode ? source : undefined, qty: Number(r.qty), unit: r.unit.trim() || undefined };
      });
    this.busy.set(true);
    try {
      await this.erp.placeDraft(this.draft()!.id, lines);
      this.dlg.nativeElement.close();
    } catch (e) { this.error.set(problemMessage(e)); }
    finally { this.busy.set(false); }
  }
}
