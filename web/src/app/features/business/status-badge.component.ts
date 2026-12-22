import { Component, computed, input } from '@angular/core';
import { VerificationStatus } from '../../core/models';

@Component({
  selector: 'pc-status-badge',
  standalone: true,
  template: `<span class="badge" [attr.data-status]="status()">{{ label() }}</span>`,
})
export class StatusBadgeComponent {
  readonly status = input.required<VerificationStatus>();
  protected readonly label = computed(() => ({
    verified: 'Licence verified',
    pending: 'Under review',
    rejected: 'Needs changes',
    unsubmitted: 'Not verified',
  })[this.status()]);
}
