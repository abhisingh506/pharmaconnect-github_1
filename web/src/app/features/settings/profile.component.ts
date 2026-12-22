import { Component, OnInit, computed, inject, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api, MeStore } from '../../core/api.service';
import { Feedback } from '../../core/feedback';

@Component({
  selector: 'pc-profile',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="page narrow">
      <h1>{{ welcome() ? 'Set up your profile' : 'Profile' }}</h1>
      @if (welcome()) { <p class="muted">Trade partners see this name and photo next to your messages and invoices.</p> }

      <div class="avatar-row">
        <div class="avatar lg" aria-hidden="true">
          @if (store.me()?.avatarUrl) { <img [src]="store.me()!.avatarUrl" alt="" /> } @else { {{ initials() }} }
        </div>
        <div class="stack-sm">
          <label class="btn">
            Change photo
            <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" (change)="onPhoto($event)" />
          </label>
          @if (store.me()?.avatarUrl) { <button type="button" class="link danger" (click)="removePhoto()">Remove photo</button> }
        </div>
      </div>

      <form class="stack" (ngSubmit)="save()">
        <label for="name">Your name</label>
        <input id="name" name="name" [(ngModel)]="name" maxlength="80" required autocomplete="name" />
        <label for="about">About <span class="muted">(optional)</span></label>
        <input id="about" name="about" [(ngModel)]="about" maxlength="140" placeholder="Billing desk, Sharma Medical Agencies" />
        <label for="lang">App language</label>
        <select id="lang" name="lang" [(ngModel)]="lang">
          <option value="en">English</option>
          <option value="hi">हिन्दी</option>
        </select>
        <p class="muted small">Mobile: {{ store.me()?.phone }}. Change it under Account.</p>
        <button class="btn primary" [disabled]="fb.busy() || name.trim().length < 2">{{ welcome() ? 'Continue' : 'Save changes' }}</button>
        @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
      </form>
    </section>
  `,
})
export class ProfileComponent implements OnInit {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  protected readonly store = inject(MeStore);
  protected readonly fb = new Feedback();
  /** Bound from ?welcome=1 after first login. */
  readonly welcome = input<string>();
  protected name = '';
  protected about = '';
  protected lang: 'en' | 'hi' = 'en';
  protected readonly initials = computed(() =>
    (this.store.me()?.displayName ?? '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase());

  async ngOnInit(): Promise<void> {
    const me = this.store.me() ?? (await this.store.load());
    this.name = me.displayName ?? '';
    this.about = me.about ?? '';
    this.lang = me.preferredLang;
  }

  protected save(): void {
    this.fb.start();
    this.api.updateProfile({ displayName: this.name.trim(), about: this.about.trim(), preferredLang: this.lang }).subscribe({
      next: async () => {
        const me = await this.store.load();
        if (this.welcome()) await this.router.navigateByUrl(me.memberships.length ? '/' : '/business/new');
        else this.fb.ok('Saved.');
      },
      error: e => this.fb.fail(e),
    });
  }

  protected onPhoto(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.fb.start();
    this.api.uploadAvatar(file).subscribe({
      next: async () => { await this.store.load(); this.fb.ok('Photo updated.'); },
      error: e => this.fb.fail(e),
    });
  }

  protected removePhoto(): void {
    this.fb.start();
    this.api.removeAvatar().subscribe({
      next: async () => { await this.store.load(); this.fb.ok('Photo removed.'); },
      error: e => this.fb.fail(e),
    });
  }
}
