import { Component, ElementRef, ViewChild, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CartAddResult, CatalogApi } from '../../core/catalog.api';
import { problemMessage } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

type Mode = 'photo' | 'list';

/**
 * Order from a photo of the handwritten list, or from a list typed or pasted (from WhatsApp, Excel, a notebook).
 * The photo is shrunk in the browser before upload, so a 12 MP phone picture sends in seconds on mobile data.
 * Every line is matched to this distributor's items and lands in the cart, where unclear lines are flagged to check.
 */
@Component({
  selector: 'pc-photo-order',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    <dialog #dlg class="dialog photo-dialog" (close)="reset()">
      <header class="panel-head">
        <h2>Order from photo or list</h2>
        <button type="button" class="icon-btn" (click)="dlg.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button>
      </header>

      <div class="segmented photo-mode" role="tablist">
        <label><input type="radio" name="pm" [checked]="mode() === 'photo'" (change)="setMode('photo')" /><pc-icon name="camera" [size]="16" />Photo of list</label>
        <label><input type="radio" name="pm" [checked]="mode() === 'list'" (change)="setMode('list')" /><pc-icon name="text" [size]="16" />Type or paste</label>
      </div>

      @if (mode() === 'photo') {
        <label class="photo-drop" [class.has]="!!preview()" (dragover)="$event.preventDefault()" (drop)="drop($event)">
          @if (preview()) {
            <img [src]="preview()" alt="Your order list" />
          } @else {
            <pc-icon name="camera" [size]="30" />
            <strong>Take a photo or choose one</strong>
            <span>A handwritten list, a printed order or a screenshot. Hindi and English both work.</span>
          }
          <input type="file" class="sr-only" accept="image/jpeg,image/png,image/webp" capture="environment" (change)="pick($event)" />
        </label>
        @if (preview()) { <button type="button" class="link small" (click)="clearPhoto()">Choose a different photo</button> }
        <p class="muted small">Tips: lay the page flat, in good light, with the whole list in the frame.</p>
      } @else {
        <label class="sr-only" for="plist">Order list</label>
        <textarea id="plist" class="voice-text" rows="7" [(ngModel)]="text"
                  placeholder="One medicine per line, or separated by commas:&#10;Dolo 650 - 30 strip&#10;Pan 40 x 15&#10;Azithral 500, 10"></textarea>
        <p class="muted small">Paste straight from WhatsApp or Excel. Quantities can come after the name, like “Dolo 650 30 strip”.</p>
      }

      @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
      @if (result(); as r) {
        <div class="voice-result">
          <pc-icon name="check" [size]="18" />
          <span>{{ r.added }} item{{ r.added === 1 ? '' : 's' }} added@if (r.merged) {, {{ r.merged }} already in the cart (quantity increased)}.
            @if (r.unreadable.length) { <span class="muted">Couldn't read: {{ r.unreadable.join(', ') }}.</span> }
            Check the cart: lines we weren't sure about are marked.</span>
        </div>
      }

      <div class="form-actions">
        <button class="btn primary" (click)="send()" [disabled]="busy() || (mode() === 'photo' ? !file : !text.trim())">
          {{ busy() ? (mode() === 'photo' ? 'Reading the photo…' : 'Reading the list…') : 'Add to cart' }}
        </button>
        @if (result()) { <button class="btn" (click)="dlg.close()">Done, review cart</button> }
      </div>
    </dialog>
  `,
})
export class PhotoOrderComponent {
  private readonly api = inject(CatalogApi);
  readonly chatId = input.required<string>();
  readonly added = output<CartAddResult>();
  @ViewChild('dlg') private dlg?: ElementRef<HTMLDialogElement>;

  protected readonly mode = signal<Mode>('photo');
  protected readonly preview = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<CartAddResult | null>(null);
  protected text = '';
  protected file?: Blob;

  open(mode: Mode = 'photo'): void {
    this.reset();
    this.mode.set(mode);
    this.dlg?.nativeElement.showModal();
  }

  protected setMode(m: Mode): void { this.mode.set(m); this.error.set(null); }

  protected reset(): void {
    this.text = '';
    this.clearPhoto();
    this.error.set(null);
    this.result.set(null);
  }

  protected clearPhoto(): void {
    this.file = undefined;
    const p = this.preview();
    if (p?.startsWith('blob:')) URL.revokeObjectURL(p);
    this.preview.set(null);
  }

  protected pick(e: Event): void {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) void this.useFile(f);
    (e.target as HTMLInputElement).value = '';
  }

  protected drop(e: DragEvent): void {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (f) void this.useFile(f);
  }

  private async useFile(f: File): Promise<void> {
    this.error.set(null);
    this.result.set(null);
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { this.error.set('Use a photo (JPG, PNG or WebP).'); return; }
    try {
      this.file = await shrink(f);
      this.clearPreviewOnly();
      this.preview.set(URL.createObjectURL(this.file));
    } catch {
      this.error.set("That photo couldn't be opened. Try another one.");
    }
  }

  private clearPreviewOnly(): void {
    const p = this.preview();
    if (p?.startsWith('blob:')) URL.revokeObjectURL(p);
  }

  protected async send(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      let r: CartAddResult;
      if (this.mode() === 'photo') {
        const up = await this.api.uploadVoice(this.chatId(), this.file!, 'order-list.jpg');
        r = await this.api.readIntoCart(this.chatId(), { mediaPath: up.mediaPath });
        this.clearPhoto();
      } else {
        r = await this.api.readIntoCart(this.chatId(), { text: this.text.trim() });
        this.text = '';
      }
      this.result.set(r);
      this.added.emit(r);
    } catch (e) {
      const msg = problemMessage(e);
      this.error.set(this.mode() === 'photo' && /isn't switched on|not configured/i.test(msg)
        ? msg + ' Switch to “Type or paste” to add the list as text.' : msg);
    } finally {
      this.busy.set(false);
    }
  }
}

/** Long side at most 1600 px, JPEG about 80%: readable handwriting, usually 200 to 500 KB. */
async function shrink(f: File, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(f);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  if (scale === 1 && f.size < 1.5 * 1024 * 1024) { bmp.close(); return f; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', 0.8));
}
