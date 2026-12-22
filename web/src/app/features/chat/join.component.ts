import { Component, OnInit, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ChatStore } from '../../core/chat/chat.store';
import { problemMessage } from '../../core/models';

@Component({
  selector: 'pc-join',
  standalone: true,
  template: `
    <section class="page narrow">
      @if (preview(); as p) {
        <h1>{{ p.title }}</h1>
        @if (p.description) { <p>{{ p.description }}</p> }
        <p class="muted">{{ p.memberCount }} members. You'll see messages from when you join.</p>
        <button class="btn primary" [disabled]="busy()" (click)="join()">{{ p.alreadyMember ? 'Open group' : 'Join group' }}</button>
      }
      @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
    </section>
  `,
})
export class JoinComponent implements OnInit {
  private readonly chats = inject(ChatStore);
  private readonly router = inject(Router);
  readonly code = input.required<string>();
  protected readonly preview = signal<{ chatId: string; title: string; description?: string; memberCount: number; alreadyMember: boolean } | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  ngOnInit(): void {
    this.chats.previewInvite(this.code()).subscribe({ next: p => this.preview.set(p), error: e => this.error.set(problemMessage(e)) });
  }

  protected async join(): Promise<void> {
    this.busy.set(true);
    try {
      const chat = await this.chats.joinGroup(this.code());
      await this.router.navigate(['/chats', chat.id]);
    } catch (e) {
      this.error.set(problemMessage(e));
      this.busy.set(false);
    }
  }
}
