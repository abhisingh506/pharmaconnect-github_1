import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import QRCode from 'qrcode';
import { MeStore } from '../../core/api.service';
import { ErpApi } from '../../core/chat/erp.api';
import { ConnectApi, MyQr, PartySuggestion } from '../../core/connect';
import { problemMessage } from '../../core/models';
import { esc, printDoc } from '../../core/print-doc';
import { native } from '../../core/native';

@Component({
  selector: 'pc-bill-qr',
  standalone: true,
  imports: [DatePipe],
  template: `
    <section class="page">
      <h1>Bill QR</h1>
      @if (!distributor()) { <p>The bill QR is for distributors.</p> }
      @else {
        <p class="muted">Print this on your bills. A chemist scans it, gets the app and is connected to you.</p>
        @if (qr(); as q) {
          <div class="qr-layout">
            <figure class="qr-card">
              <img [src]="image()" alt="QR that connects a chemist to {{ q.name }}" width="220" height="220" />
              <figcaption><strong>{{ q.name }}</strong><span class="qr-code">{{ q.code.slice(0, 4) }} {{ q.code.slice(4) }}</span></figcaption>
            </figure>
            <div>
              <div class="row-actions qr-actions">
                <button class="btn primary" (click)="poster(q)">Print counter poster</button>
                <button class="btn" (click)="stickers(q)">Print bill stickers</button>
                @if (!isNative) { <a class="btn" [href]="image()" [download]="'PharmaConnect QR ' + q.code + '.png'">Download QR</a> }
                <a class="btn" [href]="whatsapp(q)" target="_blank" rel="noopener">Share on WhatsApp</a>
              </div>
              <dl class="qr-stats"><div><dt>Times opened</dt><dd>{{ q.opens }}</dd></div><div><dt>New chemists connected</dt><dd>{{ q.joined }}</dd></div></dl>
              <h2>On your Marg bills</h2>
              <p class="small muted">Use this link for the QR in your Marg bill format, with the party's code at the end. We can then tell which customer scanned it.</p>
              <pre class="qr-link">{{ q.url }}?p=PARTYCODE</pre>
            </div>
          </div>

          @if (q.canLink && q.suggestions.length) {
            <h2>Link to Marg <span class="unread">{{ q.suggestions.length }}</span></h2>
            <p class="muted small">These stores scanned a bill made out to one of your Marg customers. Link only if it's the same store: linking shares that account's bills and balance with them.</p>
            @for (s of q.suggestions; track s.retailerId) {
              <article class="dup-row">
                <div class="dup-who"><strong>{{ s.retailerName }}</strong><span class="muted small">{{ s.city ?? 'City not added' }}, {{ s.verified ? 'licence verified' : 'licence not verified' }}</span></div>
                <dl><div><dt>Marg customer on the bill</dt><dd>{{ s.partyName }}<span class="muted small block">{{ s.partyCode }}@if (s.partyCity) {, {{ s.partyCity }}}</span></dd></div>
                  <div><dt>Scanned</dt><dd>{{ s.scannedAt | date: 'd MMM, h:mm a' }}</dd></div></dl>
                <div class="row-actions"><button class="btn sm primary" [disabled]="busy()" (click)="link(s)">Same store, link</button>
                  <button class="btn sm" [disabled]="busy()" (click)="dismiss(s)">Not the same</button></div>
              </article>
            }
          }
        }
        @if (note()) { <p class="status" role="status">{{ note() }}</p> }
        @if (error()) { <p class="status error" role="alert">{{ error() }}</p> }
      }
    </section>
  `,
})
export class BillQrComponent {
  private readonly api = inject(ConnectApi);
  private readonly erp = inject(ErpApi);
  private readonly me = inject(MeStore);
  protected readonly isNative = !!native();
  protected readonly distributor = computed(() => this.me.activeBusiness()?.kind === 'distributor');
  protected readonly qr = signal<MyQr | null>(null);
  protected readonly image = signal('');
  protected readonly busy = signal(false);
  protected readonly note = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => { const b = this.me.activeBusiness(); if (b?.kind === 'distributor') untracked(() => void this.load(b.businessId)); });
  }

  private async load(businessId: string): Promise<void> {
    try {
      const q = await this.api.mine(businessId);
      this.image.set(await QRCode.toDataURL(q.url, { margin: 2, width: 880, errorCorrectionLevel: 'M' }));
      this.qr.set(q);
    } catch (e) { this.error.set(problemMessage(e)); }
  }

  protected link(s: PartySuggestion): Promise<void> {
    return this.act(b => this.erp.link(b, s.partyCode, s.retailerId), `${s.retailerName} is linked. Their bills will sync from now on.`);
  }
  protected dismiss(s: PartySuggestion): Promise<void> { return this.act(b => this.api.dismiss(b, s.retailerId), 'Removed. They stay connected to you, without this Marg account.'); }

  private async act(work: (businessId: string) => Promise<unknown>, done: string): Promise<void> {
    const b = this.me.activeBusiness()!.businessId;
    this.busy.set(true);
    this.error.set(null);
    this.note.set(null);
    try { await work(b); this.note.set(done); await this.load(b); }
    catch (e) { this.error.set(problemMessage(e)); } finally { this.busy.set(false); }
  }

  protected whatsapp(q: MyQr): string {
    return `https://wa.me/?text=${encodeURIComponent(`${q.name}: अब PharmaConnect ऐप से ऑर्डर करें, बिल और बकाया देखें। Order, see bills and pay on PharmaConnect:\n${q.url}`)}`;
  }

  protected poster(q: MyQr): void {
    printDoc(`PharmaConnect poster ${q.name}`, `<div style="text-align:center;padding-top:14mm">
      <p style="font-size:17px">${esc(q.name)}</p><h1 style="font-size:38px;line-height:1.25;margin:5mm 0 1mm">अब ऐप से ऑर्डर करें</h1><p style="font-size:21px">Order from us on the app</p>
      <img src="${this.image()}" style="width:92mm;height:92mm;margin:6mm 0 0" alt=""><p style="font-size:19px;font-weight:600">फोन के कैमरे से स्कैन करें &nbsp;|&nbsp; Scan with your phone</p>
      <p style="font-size:16px;margin-top:7mm">फोटो या आवाज़ से ऑर्डर &nbsp;•&nbsp; बिल और बकाया &nbsp;•&nbsp; ऑर्डर की जानकारी</p><p class="muted" style="font-size:14px">Photo and voice orders &nbsp;•&nbsp; Bills and dues &nbsp;•&nbsp; Order status</p>
      <p class="muted" style="font-size:14px;margin-top:9mm">PharmaConnect code: <strong>${esc(q.code)}</strong></p></div>`);
  }

  /** 24 stickers on A4, for bill books and for bills printed before the QR was added in Marg. */
  protected stickers(q: MyQr): void {
    const one = `<div style="display:flex;align-items:center;gap:2mm;border:1px dashed #cfd8dc;padding:2mm;break-inside:avoid;height:32mm;overflow:hidden"><img src="${this.image()}" style="width:26mm;height:26mm;flex:none" alt="">
      <div style="font-size:10px;line-height:1.35"><strong>ऐप से ऑर्डर करें</strong><br>Scan to order, see bills and pay<br><span class="muted">${esc(q.name.slice(0, 40))}<br>PharmaConnect ${esc(q.code)}</span></div></div>`;
    printDoc(`PharmaConnect stickers ${q.name}`, `<div style="display:grid;grid-template-columns:repeat(3,1fr)">${one.repeat(24)}</div>`);
  }
}
