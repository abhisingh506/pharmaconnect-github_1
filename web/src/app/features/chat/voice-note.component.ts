import { Component, ElementRef, OnDestroy, ViewChild, computed, input, signal } from '@angular/core';
import { IconComponent } from '../../shared/icon.component';

/** One voice message plays at a time in the whole app. */
let playing: HTMLAudioElement | null = null;

@Component({
  selector: 'pc-voice-note',
  standalone: true,
  imports: [IconComponent],
  template: `
    <button type="button" class="vn-play" (click)="toggle()" [attr.aria-label]="on() ? 'Pause' : 'Play voice message'"><pc-icon [name]="on() ? 'pause' : 'play'" [size]="22" /></button>
    <span class="vn-track" (click)="seek($event)">
      @for (h of bars; track $index) { <i [style.height.%]="h" [class.done]="$index / bars.length < at()"></i> }
    </span>
    <span class="vn-time">{{ clock() }}</span>
    <audio #a preload="metadata" [src]="src()" (play)="on.set(true)" (pause)="on.set(false)" (ended)="at.set(0)" (timeupdate)="tick()" (loadedmetadata)="tick()"></audio>
  `,
  host: { class: 'voice-note' },
})
export class VoiceNoteComponent implements OnDestroy {
  readonly src = input.required<string>();
  readonly durationMs = input<number | undefined>();
  @ViewChild('a', { static: true }) private a!: ElementRef<HTMLAudioElement>;
  protected readonly bars = [30, 55, 40, 75, 95, 60, 35, 70, 50, 85, 100, 65, 40, 55, 80, 45, 30, 60, 90, 70, 45, 35, 65, 50, 30, 45];
  protected readonly on = signal(false);
  protected readonly at = signal(0);
  private readonly secs = signal(0);
  protected readonly clock = computed(() => {
    const total = this.length();
    const s = Math.round(this.secs() > 0 ? this.secs() : total);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });

  /** Recordings made on phones often carry no length of their own. */
  private length(): number {
    const d = this.a.nativeElement.duration;
    return Number.isFinite(d) && d > 0 ? d : (this.durationMs() ?? 0) / 1000;
  }
  protected tick(): void {
    const t = this.a.nativeElement.currentTime;
    this.secs.set(t);
    this.at.set(this.length() ? Math.min(1, t / this.length()) : 0);
  }
  protected toggle(): void {
    const a = this.a.nativeElement;
    if (!a.paused) { a.pause(); return; }
    if (playing !== a) playing?.pause();
    playing = a;
    void a.play().catch(() => this.on.set(false));
  }
  protected seek(e: MouseEvent): void {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (this.length()) { this.a.nativeElement.currentTime = ((e.clientX - box.left) / box.width) * this.length(); this.tick(); }
  }
  ngOnDestroy(): void { this.a.nativeElement.pause(); }
}
