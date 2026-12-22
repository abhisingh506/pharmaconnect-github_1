import { DatePipe } from '@angular/common';
import { Component, OnChanges, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api, MeStore } from '../../core/api.service';
import { Feedback } from '../../core/feedback';
import { Business, BusinessKind, VerificationInfo } from '../../core/models';
import { StatusBadgeComponent } from './status-badge.component';

interface BusinessForm {
  kind: BusinessKind; legalName: string; tradeName: string; gstin: string; drugLicenseNo: string; drugLicenseExpiry: string;
  line1: string; city: string; state: string; pincode: string;
}

const EMPTY: BusinessForm = {
  kind: 'retailer', legalName: '', tradeName: '', gstin: '', drugLicenseNo: '', drugLicenseExpiry: '',
  line1: '', city: '', state: '', pincode: '',
};

@Component({
  selector: 'pc-business-profile',
  standalone: true,
  imports: [FormsModule, DatePipe, StatusBadgeComponent],
  template: `
    <section class="page">
      @if (business(); as b) {
        <header class="biz-head">
          <label class="logo" [class.editable]="canEdit()" [attr.aria-label]="canEdit() ? 'Change logo' : null">
            @if (b.logoUrl) { <img [src]="b.logoUrl" alt="" /> } @else { <span>{{ b.legalName[0] }}</span> }
            @if (canEdit()) { <input type="file" accept="image/jpeg,image/png,image/webp" class="sr-only" (change)="onLogo($event)" /> }
          </label>
          <div>
            <h1>{{ b.tradeName ?? b.legalName }}</h1>
            <p class="muted">{{ b.kind === 'distributor' ? 'Distributor' : 'Retailer' }}@if (b.tradeName) {, {{ b.legalName }}}</p>
          </div>
        </header>

        <!-- Licence strip: the one thing trade partners check before trusting a business -->
        <dl class="licence-strip" [attr.data-status]="b.verificationStatus">
          <div><dt>GSTIN</dt><dd>{{ b.gstin ?? 'Not added' }}</dd></div>
          <div><dt>Drug licence</dt><dd>{{ b.drugLicenseNo ?? 'Not added' }}</dd></div>
          <div><dt>Valid till</dt><dd>{{ b.drugLicenseExpiry ? (b.drugLicenseExpiry | date: 'd MMM y') : 'Not added' }}</dd></div>
          <div class="seal"><pc-status-badge [status]="b.verificationStatus" /></div>
        </dl>
      } @else {
        <h1>Register a business</h1>
        <p class="muted">Add your medical store or distribution firm. You become its owner and can invite your team.</p>
      }

      <form class="grid-form" (ngSubmit)="save()">
        <fieldset [disabled]="!canEdit()">
          @if (!business()) {
            <div class="field span-2">
              <span class="label">This business is a</span>
              <div class="segmented" role="radiogroup">
                <label><input type="radio" name="kind" value="retailer" [(ngModel)]="f.kind" /> Retailer or chemist</label>
                <label><input type="radio" name="kind" value="distributor" [(ngModel)]="f.kind" /> Distributor or stockist</label>
              </div>
            </div>
          }
          <div class="field"><label for="legalName">Legal name</label>
            <input id="legalName" name="legalName" [(ngModel)]="f.legalName" required maxlength="200" /></div>
          <div class="field"><label for="tradeName">Shop or trade name <span class="muted">(optional)</span></label>
            <input id="tradeName" name="tradeName" [(ngModel)]="f.tradeName" maxlength="200" /></div>
          <div class="field"><label for="gstin">GSTIN @if (f.kind === 'retailer') { <span class="muted">(optional for small chemists)</span> }</label>
            <input id="gstin" name="gstin" class="mono-caps" [(ngModel)]="f.gstin" maxlength="15" placeholder="27ABCDE1234F1Z5" /></div>
          <div class="field"><label for="dl">Drug licence number</label>
            <input id="dl" name="dl" class="mono-caps" [(ngModel)]="f.drugLicenseNo" maxlength="60" placeholder="20B/21B number" /></div>
          <div class="field"><label for="dlExp">Licence valid till</label>
            <input id="dlExp" name="dlExp" type="date" [(ngModel)]="f.drugLicenseExpiry" /></div>
          <div class="field"><label for="line1">Address</label>
            <input id="line1" name="line1" [(ngModel)]="f.line1" autocomplete="street-address" /></div>
          <div class="field"><label for="city">City</label>
            <input id="city" name="city" [(ngModel)]="f.city" autocomplete="address-level2" /></div>
          <div class="field"><label for="state">State</label>
            <input id="state" name="state" [(ngModel)]="f.state" autocomplete="address-level1" /></div>
          <div class="field"><label for="pincode">Pincode</label>
            <input id="pincode" name="pincode" inputmode="numeric" maxlength="6" [(ngModel)]="f.pincode" autocomplete="postal-code" /></div>
        </fieldset>
        @if (canEdit()) {
          <div class="span-2 form-actions">
            <button class="btn primary" [disabled]="fb.busy() || f.legalName.trim().length < 2">
              {{ business() ? 'Save changes' : 'Register business' }}</button>
            @if (business()?.verificationStatus === 'verified') {
              <span class="muted small">Changing GSTIN or licence details sends the business back for review.</span>
            }
          </div>
        }
        @if (fb.message()) { <p class="status span-2" [class.error]="fb.isError()" role="status">{{ fb.message() }}</p> }
      </form>

      @if (business() && verification(); as v) {
        <h2>Licence verification</h2>
        @switch (v.status) {
          @case ('verified') { <p>Verified {{ v.verifiedAt | date: 'd MMM y' }}. Trade partners see the verified badge.</p> }
          @case ('pending') { <p>Submitted {{ v.submittedAt | date: 'd MMM y, h:mm a' }}. Reviews usually finish within one working day.</p> }
          @case ('rejected') { <p class="error">Changes needed: {{ v.note }}</p> }
          @default {
            <p class="muted">Upload a clear photo or PDF of your drug licence (Form 20/21) and GST certificate, then submit.
              @if (v.note) { {{ v.note }} }</p>
          }
        }

        @if (v.documents.length) {
          <ul class="rows">
            @for (d of v.documents; track d.id) {
              <li class="row">
                <a [href]="d.url" target="_blank" rel="noopener">{{ docLabel(d.docType) }}</a>
                <span class="muted small">{{ d.uploadedAt | date: 'd MMM, h:mm a' }}</span>
              </li>
            }
          </ul>
        }

        @if (canEdit() && v.status !== 'pending' && v.status !== 'verified') {
          <div class="upload-row">
            <label for="docType" class="sr-only">Document type</label>
            <select id="docType" [(ngModel)]="docType" name="docType">
              <option value="drug_license">Drug licence</option>
              <option value="gst_certificate">GST certificate</option>
              <option value="other">Other document</option>
            </select>
            <label class="btn">Upload file
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" class="sr-only" (change)="onDoc($event)" /></label>
            <button class="btn primary" [disabled]="vfb.busy()" (click)="submit()">Submit for verification</button>
          </div>
        }
        @if (vfb.message()) { <p class="status" [class.error]="vfb.isError()" role="status">{{ vfb.message() }}</p> }
      }
    </section>
  `,
})
export class BusinessProfileComponent implements OnChanges {
  private readonly api = inject(Api);
  private readonly store = inject(MeStore);
  private readonly router = inject(Router);
  /** Route param; absent on /business/new. */
  readonly id = input<string>();
  protected readonly business = signal<Business | null>(null);
  protected readonly verification = signal<VerificationInfo | null>(null);
  protected readonly canEdit = computed(() => !this.business() || ['owner', 'admin'].includes(this.business()!.myRole));
  protected readonly fb = new Feedback();
  protected readonly vfb = new Feedback();
  protected f: BusinessForm = { ...EMPTY };
  protected docType = 'drug_license';

  ngOnChanges(): void {
    const id = this.id();
    this.business.set(null);
    this.verification.set(null);
    this.f = { ...EMPTY };
    if (!id) return;
    this.store.selectedBusinessId.set(id);
    this.api.business(id).subscribe({ next: b => this.fill(b), error: e => this.fb.fail(e) });
    this.api.verification(id).subscribe({ next: v => this.verification.set(v), error: () => {} });
  }

  protected save(): void {
    const body: Partial<Business> = {
      legalName: this.f.legalName.trim(),
      tradeName: this.f.tradeName.trim(),
      gstin: this.f.gstin.trim().toUpperCase(),
      drugLicenseNo: this.f.drugLicenseNo.trim(),
      drugLicenseExpiry: this.f.drugLicenseExpiry || undefined,
      address: { line1: this.f.line1.trim(), city: this.f.city.trim(), state: this.f.state.trim(), pincode: this.f.pincode.trim() || undefined },
    };
    this.fb.start();
    const existing = this.business();
    const call = existing ? this.api.updateBusiness(existing.id, body) : this.api.createBusiness({ ...body, kind: this.f.kind });
    call.subscribe({
      next: async b => {
        await this.store.load();
        if (!existing) {
          this.store.selectedBusinessId.set(b.id);
          await this.router.navigate(['/business', b.id]);
        } else {
          this.fill(b);
          this.api.verification(b.id).subscribe(v => this.verification.set(v));
          this.fb.ok('Saved.');
        }
      },
      error: e => this.fb.fail(e),
    });
  }

  protected onLogo(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    const b = this.business();
    if (!file || !b) return;
    this.fb.start();
    this.api.uploadLogo(b.id, file).subscribe({
      next: r => { this.business.set({ ...b, logoUrl: r.logoUrl }); this.fb.ok('Logo updated.'); },
      error: e => this.fb.fail(e),
    });
  }

  protected onDoc(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const b = this.business();
    if (!file || !b) return;
    this.vfb.start();
    this.api.uploadVerificationDoc(b.id, this.docType, file).subscribe({
      next: d => {
        this.verification.update(v => v && { ...v, documents: [...v.documents, d] });
        input.value = '';
        this.vfb.ok('Uploaded.');
      },
      error: e => this.vfb.fail(e),
    });
  }

  protected submit(): void {
    const b = this.business()!;
    this.vfb.start();
    this.api.submitVerification(b.id).subscribe({
      next: v => {
        this.verification.set(v);
        this.business.set({ ...b, verificationStatus: v.status });
        void this.store.load();
        this.vfb.ok('Submitted for review.');
      },
      error: e => this.vfb.fail(e),
    });
  }

  protected docLabel(t: string): string {
    return t === 'drug_license' ? 'Drug licence' : t === 'gst_certificate' ? 'GST certificate' : 'Other document';
  }

  private fill(b: Business): void {
    this.business.set(b);
    this.f = {
      kind: b.kind, legalName: b.legalName, tradeName: b.tradeName ?? '', gstin: b.gstin ?? '',
      drugLicenseNo: b.drugLicenseNo ?? '', drugLicenseExpiry: b.drugLicenseExpiry ?? '',
      line1: b.address?.line1 ?? '', city: b.address?.city ?? '', state: b.address?.state ?? '', pincode: b.address?.pincode ?? '',
    };
  }
}
