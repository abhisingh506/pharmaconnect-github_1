import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MeStore } from '../../core/api.service';
import { BusinessCard, rupees } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { Connector, ErpApi, ErpParty, ReconRow, SyncLog } from '../../core/chat/erp.api';
import { Feedback } from '../../core/feedback';

@Component({
  selector: 'pc-erp-settings',
  standalone: true,
  imports: [DatePipe, FormsModule],
  template: `
    <section class="page">
      <h1>Marg ERP connection</h1>
      <p class="muted">Bills and receipts you enter in Marg appear in each retailer's chat and ledger automatically.
        Your customers who are on PharmaConnect are linked by GSTIN, drug licence or the owner's mobile. Accepted orders
        come back to Marg's PC for billing.</p>

      @if (!isDistributor()) { <p>The ERP connection is for distributors.</p> }
      @else {
        <h2>Connection</h2>
        <ul class="rows">
          @for (c of connectors(); track c.id) {
            <li class="row">
              <div><strong>{{ c.machineName ?? c.name ?? 'Marg ERP' }}</strong>
                <span class="tag" [class.ok]="c.online">{{ c.status === 'pending' ? 'Waiting for pairing' : c.status === 'paused' ? 'Paused' : c.online ? 'Online' : 'Offline' }}</span>
                <p class="muted small">Agent {{ c.agentVersion ?? '–' }}, last seen {{ c.lastSeenAt ? (c.lastSeenAt | date: 'd MMM, h:mm a') : 'never' }}</p>
                @if (c.lastError) { <p class="small error">{{ c.lastError }}</p> }</div>
              <span class="row-actions">
                @if (c.status === 'active') { <button class="btn" (click)="act(c, 'pause')">Pause sync</button> }
                @if (c.status === 'paused') { <button class="btn primary" (click)="act(c, 'resume')">Resume sync</button> }
                <button class="link danger" (click)="act(c, 'revoke')">Remove</button>
              </span>
            </li>
          } @empty { <li class="row muted">Not connected yet.</li> }
        </ul>
        @if (pairing(); as p) {
          <div class="pairing">
            <p>On the PC that runs Marg, install the PharmaConnect agent and run:</p>
            <pre>PharmaConnect.Agent.exe pair {{ p.pairingCode }}</pre>
            <p class="muted small">The code works once and expires at {{ p.expiresAt | date: 'h:mm a' }}.</p>
          </div>
        } @else { <button class="btn primary" (click)="connect()">Connect Marg</button> }

        <h2>Customers not linked yet ({{ unmatched().length }})</h2>
        <p class="muted small">These Marg parties weren't found on PharmaConnect automatically. Link them by hand, or invite them to join.</p>
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Code</th><th>Marg party</th><th>GSTIN</th><th>City</th><th>Link to</th></tr></thead>
            <tbody>
              @for (p of unmatched(); track p.code) {
                <tr>
                  <td>{{ p.code }}</td><td>{{ p.name }}</td><td>{{ p.gstin ?? '–' }}</td><td>{{ p.city ?? '' }}</td>
                  <td>
                    @if (linking() === p.code) {
                      <input [(ngModel)]="query" (keyup.enter)="find()" placeholder="Name, GSTIN or mobile" aria-label="Search retailer" />
                      @for (r of results(); track r.id) { <button class="link" (click)="link(p, r)">{{ r.name }}@if (r.city) {, {{ r.city }}}</button> }
                    } @else { <button class="link" (click)="startLink(p)">Find on PharmaConnect</button> }
                  </td>
                </tr>
              } @empty { <tr><td colspan="5" class="muted">All parties are linked.</td></tr> }
            </tbody>
          </table>
        </div>

        <h2>Balances: Marg vs PharmaConnect</h2>
        <p class="muted small">A difference usually means bills or receipts that haven't synced yet, or something entered in only one place.</p>
        <div class="table-wrap">
          <table class="data">
            <thead><tr><th>Party</th><th class="num">Marg</th><th class="num">PharmaConnect</th><th class="num">Difference</th></tr></thead>
            <tbody>
              @for (r of recon(); track r.partyCode) {
                <tr [class.overdue]="(r.difference ?? 0) !== 0">
                  <td>{{ r.partyName }}</td><td class="num">{{ r.erpBalance == null ? '–' : rupees(r.erpBalance) }}</td>
                  <td class="num">{{ rupees(r.appBalance) }}</td><td class="num">{{ r.difference == null ? '–' : rupees(r.difference) }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <h2>Recent syncs</h2>
        <ul class="rows">
          @for (l of logs(); track $index) {
            <li class="row"><span><strong>{{ l.kind }}</strong> <span class="muted small">{{ l.createdAt | date: 'd MMM, h:mm a' }}</span></span>
              <span class="small">{{ l.received }} received, {{ l.created }} new, {{ l.updated }} updated@if (l.skipped) {, <span class="error">{{ l.skipped }} skipped</span>}</span></li>
          } @empty { <li class="row muted">No syncs yet.</li> }
        </ul>
      }
      @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
    </section>
  `,
})
export class ErpSettingsComponent {
  private readonly api = inject(ErpApi);
  private readonly chats = inject(ChatStore);
  private readonly me = inject(MeStore);
  protected readonly fb = new Feedback();
  protected readonly business = computed(() => this.me.activeBusiness());
  protected readonly isDistributor = computed(() => this.business()?.kind === 'distributor');
  protected readonly connectors = signal<Connector[]>([]);
  protected readonly unmatched = signal<ErpParty[]>([]);
  protected readonly recon = signal<ReconRow[]>([]);
  protected readonly logs = signal<SyncLog[]>([]);
  protected readonly pairing = signal<{ pairingCode: string; expiresAt: string } | null>(null);
  protected readonly linking = signal<string | null>(null);
  protected readonly results = signal<BusinessCard[]>([]);
  protected readonly rupees = rupees;
  protected query = '';

  constructor() {
    effect(() => { const b = this.business(); if (b?.kind === 'distributor') void this.load(); });
  }

  private async load(): Promise<void> {
    const id = this.business()!.businessId;
    try {
      const [c, u, r, l] = await Promise.all([this.api.connectors(id), this.api.parties(id, true), this.api.reconciliation(id), this.api.logs(id)]);
      this.connectors.set(c); this.unmatched.set(u); this.recon.set(r); this.logs.set(l);
    } catch (e) { this.fb.fail(e); }
  }

  protected async connect(): Promise<void> {
    try { this.pairing.set(await this.api.createConnector(this.business()!.businessId)); await this.load(); } catch (e) { this.fb.fail(e); }
  }

  protected async act(c: Connector, action: 'pause' | 'resume' | 'revoke'): Promise<void> {
    if (action === 'revoke' && !confirm('Remove this ERP connection? The agent will stop syncing until paired again.')) return;
    try { await this.api.connectorAction(c.id, action); await this.load(); } catch (e) { this.fb.fail(e); }
  }

  protected startLink(p: ErpParty): void { this.linking.set(p.code); this.query = p.gstin ?? p.name; this.find(); }

  protected find(): void {
    this.chats.directory(this.business()!.businessId, this.query.trim()).subscribe({ next: r => this.results.set(r), error: e => this.fb.fail(e) });
  }

  protected async link(p: ErpParty, r: BusinessCard): Promise<void> {
    try {
      await this.api.link(this.business()!.businessId, p.code, r.id);
      this.linking.set(null);
      this.fb.ok(`${p.name} linked to ${r.name}. Their bills will sync from now on.`);
      await this.load();
    } catch (e) { this.fb.fail(e); }
  }
}
