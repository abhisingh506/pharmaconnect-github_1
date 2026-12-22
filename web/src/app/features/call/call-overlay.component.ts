import { Component, inject } from '@angular/core';
import { CallStore } from '../../core/call.store';
import { callDuration } from '../../core/chat/chat.models';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';

/** The call window: incoming call with Answer/Decline, then the in-call panel with timer, mute and end. Stays on screen across pages. */
@Component({
  selector: 'pc-call-overlay',
  standalone: true,
  imports: [IconComponent],
  template: `
    @if (calls.state(); as s) {
      @if (s.phase !== 'idle') {
        <div class="call-panel" [attr.data-phase]="s.phase" role="dialog" aria-live="polite" [attr.aria-label]="'Voice call with ' + s.peerName">
          <div class="call-who">
            <span class="call-avatar" [class.pulse]="s.phase === 'incoming' || s.phase === 'outgoing'">
              <span class="avatar" [style.--hue]="hue(s.peerName)">{{ initials(s.peerName) }}</span>
            </span>
            <div class="call-text">
              <strong>{{ s.peerName }}</strong>
              <span>
                @switch (s.phase) {
                  @case ('incoming') { {{ s.peerDetail }} }
                  @case ('active') { <span class="call-timer">{{ duration(calls.elapsed()) }}</span>@if (s.peerDetail) { , {{ s.peerDetail }} }@if (s.muted) { , you're muted } }
                  @case ('ended') { {{ s.endText }} }
                  @default { {{ s.peerDetail }} }
                }
              </span>
            </div>
          </div>

          @if (s.phase === 'incoming') {
            <div class="call-actions">
              <button type="button" class="call-btn decline" (click)="calls.decline()" aria-label="Decline"><pc-icon name="phone" [size]="20" /></button>
              <button type="button" class="call-btn accept" (click)="calls.accept()" aria-label="Answer"><pc-icon name="phone" [size]="20" /></button>
            </div>
          } @else if (s.phase !== 'ended') {
            <div class="call-actions">
              <button type="button" class="call-btn mute" [class.on]="s.muted" (click)="calls.toggleMute()" [attr.aria-pressed]="s.muted"
                      [attr.aria-label]="s.muted ? 'Unmute' : 'Mute'" [title]="s.muted ? 'Unmute' : 'Mute'"><pc-icon name="mic" [size]="20" /></button>
              <button type="button" class="call-btn decline" (click)="calls.hangup(s.phase === 'active' ? 'hangup' : 'cancelled')" aria-label="End call" title="End call">
                <pc-icon name="phone" [size]="20" /></button>
            </div>
          }
        </div>
      }
    }
  `,
})
export class CallOverlayComponent {
  protected readonly calls = inject(CallStore);
  protected readonly hue = avatarHue;
  protected readonly initials = initials;
  protected readonly duration = callDuration;
}
