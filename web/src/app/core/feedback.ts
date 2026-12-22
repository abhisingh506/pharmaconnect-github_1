import { signal } from '@angular/core';
import { problemMessage } from './models';

/** Small busy/message state shared by forms. */
export class Feedback {
  readonly busy = signal(false);
  readonly message = signal<string | null>(null);
  readonly isError = signal(false);

  start(): void { this.busy.set(true); this.message.set(null); }
  ok(message: string | null = null): void { this.busy.set(false); this.isError.set(false); this.message.set(message); }
  fail(err: unknown): void { this.busy.set(false); this.isError.set(true); this.message.set(problemMessage(err)); }
}
