import { DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminApi, AdminBusiness } from '../../core/admin.api';
import { Feedback } from '../../core/feedback';

/** Every business on the platform: search, filter, and suspend or restore with a recorded reason. */
@Component({
  selector: 'pc-admin-businesses',
  standalone: true,
  imports: [DatePipe, FormsModule],
  template: `
    <section class="page">
      <h1>Businesses</h1>
      <div class="filters">
        <input [(ngModel)]="q" (keyup.enter)="load()" placeholder="Name, GSTIN or owner's mobile" aria-label="Search businesses" />
        <select [(ngModel)]="kind" (ngModelChange)="load()" aria-label="Kind">
          <option value="">All kinds</option><option value="distributor">Distributors</option><option value="retailer">Retailers</option>
        </select>
        <select [(ngModel)]="status" (ngModelChange)="load()" aria-label="Status">
          <option value="">Any status</option><option value="verified">Verified</option><option value="pending">Waiting for review</option>
          <option value="unsubmitted">Not submitted</option><option value="rejected">Changes requested</option><option value="suspended">Suspended</option>
        </select>
        <button class="btn" (click)="load()">Search</button>
      </div>
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
      <div class="table-wrap">
        <table class="data">
          <thead><tr><th>Business</th><th>Owner</th><th>GSTIN</th><th>Status</th><th class="num">Team</th><th class="num">Chats</th><th class="num">Orders 30 d</th><th>Joined</th><th></th></tr></thead>
          <tbody>
            @for (b of rows(); track b.id) {
              <tr [class.overdue]="b.suspended">
                <td><strong>{{ b.name }}</strong><br /><span class="muted small">{{ b.kind === 'distributor' ? 'Distributor' : 'Retailer' }}@if (b.city) {, {{ b.city }}}</span></td>
                <td>{{ b.ownerName ?? '–' }}<br /><span class="muted small">{{ b.ownerPhone }}</span></td>
                <td>{{ b.gstin ?? '–' }}</td>
                <td>@if (b.suspended) { <span class="tag">Suspended</span> } @else { {{ label(b.verificationStatus) }} }</td>
                <td class="num">{{ b.members }}</td><td class="num">{{ b.chats }}</td><td class="num">{{ b.orders30d }}</td>
                <td>{{ b.createdAt | date: 'd MMM y' }}</td>
                <td><button class="link" [class.danger]="!b.suspended" (click)="toggle(b)">{{ b.suspended ? 'Restore' : 'Suspend' }}</button></td>
              </tr>
            } @empty { <tr><td colspan="9" class="muted">No businesses match.</td></tr> }
          </tbody>
        </table>
      </div>
    </section>
  `,
})
export class AdminBusinessesComponent implements OnInit {
  private readonly api = inject(AdminApi);
  protected readonly fb = new Feedback();
  protected readonly rows = signal<AdminBusiness[]>([]);
  protected q = '';
  protected kind = '';
  protected status = '';

  ngOnInit(): void { void this.load(); }

  protected async load(): Promise<void> {
    try { this.rows.set(await this.api.businesses(this.q.trim(), this.kind, this.status)); } catch (e) { this.fb.fail(e); }
  }

  protected label(s: string): string {
    return ({ verified: 'Verified', pending: 'Waiting for review', unsubmitted: 'Not submitted', rejected: 'Changes requested' } as Record<string, string>)[s] ?? s;
  }

  protected async toggle(b: AdminBusiness): Promise<void> {
    const reason = prompt(b.suspended ? `Why restore ${b.name}?` : `Why suspend ${b.name}? Their team is logged out and their chats are frozen.`)?.trim();
    if (!reason) return;
    try {
      await this.api.suspendBusiness(b.id, !b.suspended, reason);
      this.fb.ok(`${b.name} ${b.suspended ? 'restored' : 'suspended'}.`);
      await this.load();
    } catch (e) { this.fb.fail(e); }
  }
}
