import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Starred, preview } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';

@Component({
  selector: 'pc-starred',
  standalone: true,
  imports: [DatePipe],
  template: `
    <section class="page narrow">
      <h1>Starred messages</h1>
      <p class="muted">Star rate lists, schemes and anything you'll want again. Long-tap or hover a message to star it.</p>
      <ul class="rows">
        @for (s of items(); track s.message.chatId + ':' + s.message.seq) {
          <li class="row">
            <button class="link-row" (click)="open(s)">
              <strong>{{ s.chatTitle }}</strong>
              <span>{{ text(s) }}</span>
              <span class="muted small">{{ s.message.createdAt | date: 'd MMM y, h:mm a' }}</span>
            </button>
            <button class="link" (click)="unstar(s)">Unstar</button>
          </li>
        } @empty { <li class="row muted">No starred messages yet.</li> }
      </ul>
    </section>
  `,
})
export class StarredComponent implements OnInit {
  private readonly chats = inject(ChatStore);
  private readonly router = inject(Router);
  protected readonly items = signal<Starred[]>([]);

  ngOnInit(): void { this.chats.starredList().subscribe(s => this.items.set(s)); }
  protected text(s: Starred): string { return preview({ ...s.message, status: 'sent' }); }

  protected async open(s: Starred): Promise<void> {
    await this.router.navigate(['/chats', s.message.chatId]);
    await this.chats.reveal(s.message.chatId, s.message.seq!);
  }

  protected async unstar(s: Starred): Promise<void> {
    await this.chats.toggleStar({ ...s.message, status: 'sent' });
    this.items.update(list => list.filter(x => x !== s));
  }
}
