import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Api } from '../../core/api.service';
import { Feedback } from '../../core/feedback';
import { Device } from '../../core/models';

@Component({
  selector: 'pc-devices',
  standalone: true,
  imports: [DatePipe],
  template: `
    <section class="page narrow">
      <h1>Linked devices</h1>
      <p class="muted">Your phone is your main device. You can be logged in on up to 4 computers at the same time.
        Log out any computer you don't recognise.</p>

      <ul class="rows">
        @for (d of devices(); track d.id) {
          <li class="row">
            <div>
              <strong>{{ d.deviceName ?? (d.platform === 'web' ? 'Web browser' : 'Phone') }}</strong>
              @if (d.isPrimary) { <span class="tag">Main phone</span> }
              @if (d.isCurrent) { <span class="tag">This device</span> }
              <p class="muted small">
                {{ d.platform === 'web' ? 'Web' : d.platform === 'ios' ? 'iPhone' : 'Android' }}
                @if (d.lastActiveAt) { , last active {{ d.lastActiveAt | date: 'd MMM, h:mm a' }} }
              </p>
            </div>
            @if (!d.isPrimary && !d.isCurrent) {
              <button class="btn" [disabled]="fb.busy()" (click)="logOut(d)">Log out</button>
            }
          </li>
        } @empty {
          <li class="row muted">Loading devices…</li>
        }
      </ul>
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
    </section>
  `,
})
export class DevicesComponent implements OnInit {
  private readonly api = inject(Api);
  protected readonly devices = signal<Device[]>([]);
  protected readonly fb = new Feedback();

  ngOnInit(): void {
    this.api.devices().subscribe({ next: d => this.devices.set(d), error: e => this.fb.fail(e) });
  }

  protected logOut(d: Device): void {
    this.fb.start();
    this.api.revokeDevice(d.id).subscribe({
      next: () => { this.devices.update(list => list.filter(x => x.id !== d.id)); this.fb.ok('Device logged out.'); },
      error: e => this.fb.fail(e),
    });
  }
}
