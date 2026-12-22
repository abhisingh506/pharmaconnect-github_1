import { Component, ElementRef, OnDestroy, ViewChild, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CartAddResult, CatalogApi } from '../../core/catalog.api';
import { problemMessage } from '../../core/models';
import { IconComponent } from '../../shared/icon.component';

type Mode = 'live' | 'record';

/**
 * Order by voice. Chrome and Edge turn speech into text right in the browser (no server key needed), so the chemist sees
 * the words as they speak and can fix a name before sending. Other browsers record a voice note that the server transcribes
 * (needs the Azure Speech key). Either way the text is read into the cart, where every line can be checked before ordering.
 */
@Component({
  selector: 'pc-voice-order',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    <dialog #dlg class="dialog voice-dialog" (close)="cleanup()">
      <header class="panel-head">
        <h2>Order by voice</h2>
        <button type="button" class="icon-btn" (click)="dlg.close()" aria-label="Close"><pc-icon name="close" [size]="18" /></button>
      </header>
      <p class="muted small">Say each medicine with its quantity, for example: “Dolo 650, 30 strip. Pan 40, 15 strip. Azithral 500, 10.”</p>

      @if (mode === 'live') {
        <div class="segmented voice-lang" role="radiogroup" aria-label="Language">
          <label><input type="radio" name="vl" [checked]="lang() === 'en-IN'" (change)="setLang('en-IN')" />English or Hinglish</label>
          <label><input type="radio" name="vl" [checked]="lang() === 'hi-IN'" (change)="setLang('hi-IN')" />हिंदी</label>
        </div>
      }

      <div class="voice-stage" [class.on]="listening()">
        <button type="button" class="mic-btn" (click)="toggle()" [disabled]="busy()" [attr.aria-pressed]="listening()"
                [attr.aria-label]="listening() ? 'Stop' : 'Start speaking'">
          <span class="mic-pulse" aria-hidden="true"></span>
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            @if (listening()) { <rect x="7" y="7" width="10" height="10" rx="2" /> } @else { <path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" /> }
          </svg>
        </button>
        <p class="voice-hint">
          @if (listening()) { {{ mode === 'live' ? 'Listening… tap to stop' : 'Recording ' + seconds() + 's… tap to stop' }} }
          @else if (recorded()) { Voice note ready ({{ seconds() }}s) }
          @else { Tap the microphone and start speaking }
        </p>
      </div>

      @if (mode === 'live') {
        <label class="sr-only" for="vt">What you said</label>
        <textarea id="vt" class="voice-text" rows="4" [(ngModel)]="text" [placeholder]="'Your words appear here. You can also type or correct them.'"></textarea>
        @if (interim()) { <p class="voice-interim">{{ interim() }}</p> }
      } @else {
        <p class="muted small">This browser can't turn speech into text by itself, so we'll send a voice note instead.
          For live text, use Chrome or Edge.</p>
      }

      @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
      @if (result(); as r) {
        <div class="voice-result">
          <pc-icon name="check" [size]="18" />
          <span>{{ r.added }} item{{ r.added === 1 ? '' : 's' }} added@if (r.merged) {, {{ r.merged }} already in the cart (quantity increased)}.
            @if (r.unreadable.length) { <span class="muted">Couldn't place: {{ r.unreadable.join(', ') }}.</span> }</span>
        </div>
      }

      <div class="form-actions">
        <button class="btn primary" (click)="send()" [disabled]="busy() || listening() || (mode === 'live' ? !text.trim() : !recorded())">
          {{ busy() ? 'Reading…' : 'Add to cart' }}
        </button>
        @if (result()) { <button class="btn" (click)="dlg.close()">Done, review cart</button> }
      </div>
    </dialog>
  `,
})
export class VoiceOrderComponent implements OnDestroy {
  private readonly api = inject(CatalogApi);
  readonly chatId = input.required<string>();
  readonly added = output<CartAddResult>();
  @ViewChild('dlg') private dlg?: ElementRef<HTMLDialogElement>;

  protected readonly mode: Mode = speechCtor() ? 'live' : 'record';
  protected readonly lang = signal<'en-IN' | 'hi-IN'>('en-IN');
  protected readonly listening = signal(false);
  protected readonly interim = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly result = signal<CartAddResult | null>(null);
  protected readonly seconds = signal(0);
  protected readonly recorded = signal(false);
  protected text = '';

  private recognition?: SpeechRecognitionLike;
  private recorder?: MediaRecorder;
  private chunks: Blob[] = [];
  private blob?: Blob;
  private timer?: ReturnType<typeof setInterval>;

  open(): void {
    this.text = '';
    this.interim.set('');
    this.error.set(null);
    this.result.set(null);
    this.recorded.set(false);
    this.seconds.set(0);
    this.blob = undefined;
    this.dlg?.nativeElement.showModal();
  }

  protected setLang(l: 'en-IN' | 'hi-IN'): void {
    this.lang.set(l);
    if (this.listening()) { this.stop(); }
  }

  protected toggle(): void {
    if (this.listening()) this.stop(); else void this.start();
  }

  private async start(): Promise<void> {
    this.error.set(null);
    this.result.set(null);
    if (this.mode === 'live') {
      const Ctor = speechCtor()!;
      const rec = new Ctor();
      rec.lang = this.lang();
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (e: SpeechResultEvent) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) this.text = (this.text ? this.text.trimEnd() + ' ' : '') + r[0].transcript.trim();
          else interim += r[0].transcript;
        }
        this.interim.set(interim);
      };
      rec.onerror = (e: { error: string }) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.error.set('Allow microphone access in the browser, then try again.');
        else if (e.error !== 'no-speech' && e.error !== 'aborted') this.error.set('Speech recognition stopped. Tap the microphone to continue.');
      };
      rec.onend = () => { this.listening.set(false); this.interim.set(''); };
      this.recognition = rec;
      rec.start();
      this.listening.set(true);
      return;
    }

    // Fallback: record a voice note.
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
      this.recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      this.chunks = [];
      this.recorder.ondataavailable = e => { if (e.data.size) this.chunks.push(e.data); };
      this.recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        this.blob = new Blob(this.chunks, { type: this.recorder?.mimeType || type || 'audio/webm' });
        this.recorded.set(this.blob.size > 0);
      };
      this.recorder.start();
      this.seconds.set(0);
      this.timer = setInterval(() => {
        this.seconds.update(s => s + 1);
        if (this.seconds() >= 60) this.stop(); // the server reads up to 60 seconds
      }, 1000);
      this.listening.set(true);
    } catch {
      this.error.set('Allow microphone access in the browser, then try again.');
    }
  }

  private stop(): void {
    clearInterval(this.timer);
    this.recognition?.stop();
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.listening.set(false);
  }

  protected async send(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      let r: CartAddResult;
      if (this.mode === 'live') {
        r = await this.api.readIntoCart(this.chatId(), { text: this.text.trim() });
      } else {
        const ext = this.blob!.type.includes('ogg') ? 'ogg' : this.blob!.type.includes('mp4') ? 'm4a' : 'webm';
        const up = await this.api.uploadVoice(this.chatId(), this.blob!, `voice-order.${ext}`);
        r = await this.api.readIntoCart(this.chatId(), { mediaPath: up.mediaPath });
      }
      this.result.set(r);
      this.added.emit(r);
      if (this.mode === 'live') this.text = '';
      this.recorded.set(false);
    } catch (e) {
      this.error.set(problemMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected cleanup(): void { this.stop(); }
  ngOnDestroy(): void { this.stop(); }
}

// ---- Web Speech API typings (Chrome and Edge ship it as webkitSpeechRecognition) ----
interface SpeechResultEvent { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>; }
interface SpeechRecognitionLike {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: SpeechResultEvent) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void;
}
function speechCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}
