import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminApi, Overview } from '../../core/admin.api';
import { rupees } from '../../core/chat/chat.models';
import { Feedback } from '../../core/feedback';

/** Platform overview for PharmaConnect staff: adoption, activity, money flowing through, and what needs attention. */
@Component({
  selector: 'pc-admin-overview',
  standalone: true,
  imports: [DatePipe, DecimalPipe, RouterLink],
  template: `
    <section class="page">
      <div class="page-head">
        <h1>Platform overview</h1>
        <button class="btn" (click)="load()" [disabled]="fb.busy()">Refresh</button>
      </div>
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }

      @if (o(); as o) {
        @if (o.pendingVerification || o.openReports) {
          <div class="attention">
            @if (o.pendingVerification) { <a routerLink="/admin/verifications">{{ o.pendingVerification }} licence {{ o.pendingVerification === 1 ? 'review' : 'reviews' }} waiting</a> }
            @if (o.openReports) { <a routerLink="/admin/reports">{{ o.openReports }} open {{ o.openReports === 1 ? 'report' : 'reports' }}</a> }
          </div>
        }

        <h2>Businesses and people</h2>
        <div class="tiles">
          <div class="tile"><span class="tile-n">{{ o.distributors | number }}</span><span class="tile-l">Distributors</span></div>
          <div class="tile"><span class="tile-n">{{ o.retailers | number }}</span><span class="tile-l">Retailers</span></div>
          <div class="tile"><span class="tile-n">{{ o.verified | number }}</span><span class="tile-l">Verified</span></div>
          <div class="tile"><span class="tile-n">{{ o.users | number }}</span><span class="tile-l">Users, {{ o.activeUsers7d | number }} active this week</span></div>
          @if (o.suspended) { <div class="tile"><span class="tile-n">{{ o.suspended }}</span><span class="tile-l">Suspended</span></div> }
        </div>

        <h2>Activity</h2>
        <div class="tiles">
          <div class="tile"><span class="tile-n">{{ o.messagesToday | number }}</span><span class="tile-l">Messages today ({{ o.messages7d | number }} this week)</span></div>
          <div class="tile"><span class="tile-n">{{ o.ordersToday | number }}</span><span class="tile-l">Orders today, {{ o.ordersOpen | number }} open</span></div>
          <div class="tile"><span class="tile-n">{{ o.aiDraftsToday | number }}</span><span class="tile-l">AI order reads (24 h), {{ o.aiDraftsPlacedToday }} placed</span></div>
          <div class="tile"><span class="tile-n">{{ o.erpConnectorsOnline }}/{{ o.erpConnectorsActive }}</span><span class="tile-l">Marg connections online</span></div>
        </div>

        <h2>Money (last 30 days)</h2>
        <div class="tiles">
          <div class="tile"><span class="tile-n">{{ rupees(o.invoiceValue30d) }}</span><span class="tile-l">Invoiced ({{ o.invoices30d | number }} bills)</span></div>
          <div class="tile"><span class="tile-n">{{ rupees(o.paymentsConfirmed30d) }}</span><span class="tile-l">Payments confirmed</span></div>
          <div class="tile"><span class="tile-n">{{ rupees(o.outstanding) }}</span><span class="tile-l">Outstanding now</span></div>
        </div>

        <h2>Last 14 days</h2>
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Day</th><th>Messages</th><th class="num">Orders</th><th class="num">Bills</th><th class="num">New businesses</th></tr></thead>
            <tbody>
              @for (d of o.last14Days; track d.day) {
                <tr>
                  <td>{{ d.day | date: 'EEE d MMM' }}</td>
                  <td><span class="bar" [style.width.%]="pct(d.messages)"></span> {{ d.messages | number }}</td>
                  <td class="num">{{ d.orders }}</td><td class="num">{{ d.invoices }}</td><td class="num">{{ d.newBusinesses }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
})
export class AdminOverviewComponent implements OnInit {
  private readonly api = inject(AdminApi);
  protected readonly fb = new Feedback();
  protected readonly o = signal<Overview | null>(null);
  protected readonly rupees = rupees;
  private readonly maxMessages = computed(() => Math.max(1, ...(this.o()?.last14Days.map(d => d.messages) ?? [1])));

  ngOnInit(): void { void this.load(); }

  protected async load(): Promise<void> {
    try { this.o.set(await this.api.overview()); } catch (e) { this.fb.fail(e); }
  }

  protected pct(n: number): number { return Math.round((n / this.maxMessages()) * 70); }
}
