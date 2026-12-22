import { Directive, ElementRef, NgZone, OnDestroy, OnInit, inject, input, output } from '@angular/core';

/** Phone gestures on a message: hold for actions, swipe right to reply. Runs outside Angular, so scrolling stays smooth. */
@Directive({ selector: '[pcBubbleTouch]', standalone: true })
export class BubbleTouchDirective implements OnInit, OnDestroy {
  readonly enabled = input(true, { alias: 'pcBubbleTouch' });
  readonly held = output<void>();
  readonly swiped = output<void>();
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly zone = inject(NgZone);
  private readonly stop = new AbortController();
  private x = 0; private y = 0; private dx = 0;
  private mode: 'idle' | 'maybe' | 'swipe' | 'held' = 'idle';
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void {
    if (!this.enabled()) return;
    const o = { passive: true, signal: this.stop.signal };
    this.zone.runOutsideAngular(() => {
      this.el.addEventListener('touchstart', e => {
        if (e.touches.length !== 1) { this.reset(); return; }
        this.x = e.touches[0].clientX; this.y = e.touches[0].clientY; this.dx = 0; this.mode = 'maybe';
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          if (this.mode !== 'maybe') return;
          this.mode = 'held';
          navigator.vibrate?.(12);
          this.zone.run(() => this.held.emit());
        }, 430);
      }, o);
      this.el.addEventListener('touchmove', e => {
        if (this.mode !== 'maybe' && this.mode !== 'swipe') return;
        const dx = e.touches[0].clientX - this.x, dy = Math.abs(e.touches[0].clientY - this.y);
        if (this.mode === 'maybe' && (dy > 10 || dx < -10)) { this.reset(); return; }
        if (this.mode === 'maybe' && dx > 14 && dx > dy * 2) { this.mode = 'swipe'; clearTimeout(this.timer); this.el.style.transition = 'none'; }
        if (this.mode === 'swipe') {
          this.dx = Math.min(72, Math.max(0, dx - 14));
          this.el.style.transform = `translateX(${this.dx}px)`;
          this.el.classList.toggle('will-reply', this.dx > 48);
        }
      }, o);
      const end = () => {
        const reply = this.mode === 'swipe' && this.dx > 48;
        const held = this.mode === 'held';
        this.reset();
        if (held) this.mode = 'held'; // the click that follows must not open the photo or link
        if (reply) { navigator.vibrate?.(12); this.zone.run(() => this.swiped.emit()); }
      };
      this.el.addEventListener('touchend', end, o);
      this.el.addEventListener('touchcancel', () => this.reset(), o);
      this.el.addEventListener('click', e => { if (this.mode === 'held') { e.preventDefault(); e.stopPropagation(); this.mode = 'idle'; } }, { capture: true, signal: this.stop.signal });
      this.el.addEventListener('contextmenu', e => e.preventDefault(), { signal: this.stop.signal });
    });
  }
  private reset(): void {
    clearTimeout(this.timer);
    this.mode = 'idle';
    this.el.style.transition = '';
    this.el.style.transform = '';
    this.el.classList.remove('will-reply');
  }
  ngOnDestroy(): void { clearTimeout(this.timer); this.stop.abort(); }
}
