import { Component, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { environment } from '../../../environments/environment';
import { IconComponent } from '../../shared/icon.component';
import { Router } from '@angular/router';
import { MeStore } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { native } from '../../core/native';
import { Feedback } from '../../core/feedback';

@Component({
  selector: 'pc-login',
  standalone: true,
  imports: [FormsModule, IconComponent],
  template: `
    @if (isApp) {
      <main class="signin">
        @if (auth.offline()) {
          <div class="signin-body"><span class="signin-mark big" aria-hidden="true"></span><h1>No internet</h1>
            <p>You're still signed in. Check your connection and try again.</p></div>
          <footer><button class="btn primary lg" [disabled]="retrying()" (click)="retry()">{{ retrying() ? 'Trying…' : 'Try again' }}</button></footer>
        } @else if (step() === 'phone') {
          <form class="signin-form" (ngSubmit)="phone.length === 10 && sendOtp()">
            <div class="hero">
              <p class="hero-brand"><span class="signin-mark" aria-hidden="true"></span>PharmaConnect</p>
              <div class="scene" aria-hidden="true">
                <div class="say me"><b>Dolo 650</b> 30 strips<br /><b>Pan 40</b> 15 strips<i>✓✓</i></div>
                <div class="say them"><span class="bill"><pc-icon name="receipt" [size]="22" /></span><span>Bill ready<strong>₹4,280</strong></span></div>
                <div class="say me paid"><span class="tick"><pc-icon name="check" [size]="16" /></span>Paid by UPI<i>✓✓</i></div>
              </div>
            </div>
            <div class="signin-sheet">
              <h1>Order, bill, pay. All in one chat.</h1>
              <p lang="hi">ऑर्डर, बिल और पेमेंट, सब एक चैट में</p>
              <label class="signin-phone" [class.done]="phone.length === 10"><span>+91</span><input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="Mobile number" aria-label="10-digit mobile number"
                [ngModel]="phone" (ngModelChange)="phone = digits($event)" />@if (phone.length === 10) { <pc-icon name="check" [size]="22" /> }</label>
              @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="alert">{{ fb.message() }}</p> }
              <button class="btn primary lg" [disabled]="fb.busy() || phone.length !== 10">{{ fb.busy() ? 'Sending…' : 'Get code by SMS' }}</button>
              <p class="fine">By continuing you agree to the Terms of Service and Privacy Policy.</p>
            </div>
          </form>
        } @else {
          <form class="signin-form code-step" (ngSubmit)="code.length === 6 && verify()">
            <header><button type="button" class="icon-btn" aria-label="Back" data-back (click)="changeNumber()"><pc-icon name="arrowLeft" [size]="24" /></button></header>
            <div class="signin-body">
              <span class="code-art" aria-hidden="true"><i></i><i></i><i></i></span>
              <h1>Enter the code</h1><p>We sent 6 digits by SMS to<br /><strong>{{ maskedPhone() }}</strong></p>
              <label class="signin-code" [class.bad]="fb.isError()"><span class="sr-only">6-digit code</span>
                <input name="code" type="tel" inputmode="numeric" autocomplete="one-time-code" maxlength="6" [ngModel]="code" (ngModelChange)="typeCode($event)" autofocus />
                <span class="boxes" aria-hidden="true">@for (i of [0, 1, 2, 3, 4, 5]; track i) { <b [class.now]="code.length === i" [class.full]="i < code.length">{{ code[i] }}</b> }</span></label>
              @if (fb.busy()) { <p role="status">Checking…</p> }
              @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="alert">{{ fb.message() }}</p> }
              <button type="button" class="link" [disabled]="resendIn() > 0 || fb.busy()" (click)="sendOtp()">{{ resendIn() > 0 ? 'Send again in ' + resendIn() + 's' : 'Send the code again' }}</button></div>
          </form>
        }
      </main>
    } @else {
    <main class="auth">
      <section class="auth-story" aria-hidden="true">
        <a class="brand on-dark"><span class="brand-mark"></span>PharmaConnect</a>
        <div class="auth-story-body">
          <h2 class="auth-headline">Orders, bills and payments with your trade partners, in one chat.</h2>
          <div class="story-chat">
            <div class="story-bubble">Dolo 650, 30 strips. Pan 40, 15 strips. Glycomet 500, 20.</div>
            <div class="story-slip">
              <div class="story-slip-head"><span>Order</span><strong>ORD-1042</strong></div>
              <ul>
                <li><span>DOLO 650 TAB</span><span>30 strip</span></li>
                <li><span>PAN 40 TAB</span><span>15 strip</span></li>
                <li><span>GLYCOMET 500 TAB</span><span>20 strip</span></li>
              </ul>
              <span class="stamp" data-tone="ok">Accepted</span>
            </div>
            <div class="story-bubble mine">Billed on invoice SB/2611. Dispatch by 4 pm.</div>
          </div>
          <ul class="story-points">
            <li><pc-icon name="shield" [size]="18" />Every business is checked against its GSTIN and drug licence</li>
            <li><pc-icon name="receipt" [size]="18" />Marg ERP invoices arrive in the chat by themselves</li>
            <li><pc-icon name="chat" [size]="18" />Order by photo, voice or text, in Hindi or English</li>
          </ul>
        </div>
      </section>

      <section class="auth-form">
        <div class="auth-panel">
          <a class="brand auth-brand-mobile"><span class="brand-mark" aria-hidden="true"></span>PharmaConnect</a>
          @if (auth.offline()) {
            <h1>No internet</h1>
            <p class="muted">You're still signed in. Check your connection and try again.</p>
            <button class="btn primary lg" [disabled]="retrying()" (click)="retry()">{{ retrying() ? 'Trying…' : 'Try again' }}</button>
          } @else if (step() === 'phone') {
            <h1>Sign in</h1>
            <p class="muted">Enter your mobile number. We'll send you a one-time code.</p>
            <form class="stack" (ngSubmit)="sendOtp()">
              <label for="phone">Mobile number</label>
              <div class="phone-field">
                <span aria-hidden="true">+91</span>
                <input id="phone" name="phone" inputmode="numeric" autocomplete="tel-national" maxlength="10" placeholder="10-digit number"
                       [ngModel]="phone" (ngModelChange)="phone = digits($event)" required autofocus />
              </div>
              <p class="field-hint" [class.ok]="phone.length === 10">{{ phone.length === 10 ? 'Looks good.' : phone.length + ' of 10 digits' }}</p>
              <button class="btn primary lg" [disabled]="fb.busy() || phone.length !== 10">{{ fb.busy() ? 'Sending…' : 'Send code' }}</button>
            </form>
          } @else {
            <h1>Enter the code</h1>
            <p class="muted">We sent a 6-digit code to <strong>{{ maskedPhone() }}</strong>.
              <button type="button" class="link" (click)="changeNumber()">Change number</button></p>
            <form class="stack" (ngSubmit)="verify()">
              <label for="code">One-time code</label>
              <input id="code" name="code" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
                     [ngModel]="code" (ngModelChange)="code = digits($event)" required autofocus />
              <button class="btn primary lg" [disabled]="fb.busy() || code.length !== 6">{{ fb.busy() ? 'Checking…' : 'Verify and sign in' }}</button>
              <button type="button" class="link" [disabled]="resendIn() > 0 || fb.busy()" (click)="sendOtp()">
                @if (resendIn() > 0) { Resend code in {{ resendIn() }}s } @else { Resend code }
              </button>
            </form>
          }

          @if (fb.message()) { <p class="status" [class.error]="fb.isError()" role="alert">{{ fb.message() }}</p> }

          @if (demo && !auth.offline() && step() === 'phone') {
            <div class="demo-logins">
              <p class="small"><strong>Demo logins.</strong>&ngsp;<span class="muted">Pick one and the code 123456 is filled in for you.</span></p>
              <div class="demo-grid">
                @for (d of demoUsers; track d.phone) {
                  <button type="button" class="demo-pick" (click)="pickDemo(d.phone)" [disabled]="fb.busy()">
                    <strong>{{ d.name }}</strong><span>{{ d.role }}</span>
                  </button>
                }
              </div>
            </div>
          }
          <p class="fine">By continuing you agree to the Terms of Service and Privacy Policy.</p>
        </div>
      </section>
    </main>
    }
  `,
})
export class LoginComponent implements OnDestroy {
  protected readonly auth = inject(AuthService);
  private readonly store = inject(MeStore);
  private readonly router = inject(Router);
  protected readonly fb = new Feedback();
  protected readonly step = signal<'phone' | 'otp'>('phone');
  protected readonly maskedPhone = signal('');
  protected readonly resendIn = signal(0);
  protected phone = '';
  protected code = '';
  private timer?: ReturnType<typeof setInterval>;

  protected readonly demo = !!environment.demo;
  protected readonly demoUsers = [
    { phone: '9999900001', name: 'Rajesh', role: 'Distributor, Marg connected' },
    { phone: '9999900003', name: 'Sunil', role: 'Chemist, Gupta Medical' },
    { phone: '9999900004', name: 'Neha', role: 'Chemist, order waiting' },
    { phone: '9999900011', name: 'Vikas', role: 'Salesman' },
    { phone: '9999900002', name: 'Anil', role: 'Distributor, no Marg' },
    { phone: '9999900006', name: 'Manoj', role: 'Second distributor' },
    { phone: '9999900005', name: 'Amit', role: 'Chemist, licence in review' },
    { phone: '9999900000', name: 'Admin', role: 'Platform admin' },
  ];
  private demoPicked = false;

  protected pickDemo(phone: string): void {
    this.phone = phone;
    this.demoPicked = true;
    this.sendOtp();
  }

  protected readonly isApp = !!native();
  protected typeCode(v: string): void {
    const before = this.code;
    this.code = this.digits(v).slice(0, 6);
    if (this.code.length === 6 && before !== this.code && !this.fb.busy()) this.verify();
  }

  protected digits(v: string): string { return (v ?? '').replace(/\D/g, ''); }

  protected sendOtp(): void {
    this.fb.start();
    this.auth.requestOtp(this.phone).subscribe({
      next: r => {
        this.maskedPhone.set(r.phone);
        this.step.set('otp');
        this.code = this.demoPicked ? '123456' : '';
        this.demoPicked = false;
        this.startCountdown(r.resendAfterSeconds);
        this.fb.ok();
      },
      error: e => this.fb.fail(e),
    });
  }

  protected verify(): void {
    this.fb.start();
    this.auth.verifyOtp(this.phone, this.code).subscribe({
      next: async () => {
        const me = await this.store.load();
        const target = me.needsProfile ? '/settings/profile' : me.memberships.length ? (this.isApp ? '/chats' : '/') : me.platformRole === 'admin' ? '/admin' : '/business/new';
        await this.router.navigate([target], { queryParams: me.needsProfile ? { welcome: 1 } : {} });
      },
      error: e => this.fb.fail(e),
    });
  }

  protected readonly retrying = signal(false);
  protected async retry(): Promise<void> {
    this.retrying.set(true);
    await this.auth.tryRestoreSession();
    this.retrying.set(false);
    if (this.auth.isLoggedIn()) await this.router.navigateByUrl(this.isApp ? '/chats' : '/');
  }

  protected changeNumber(): void {
    this.step.set('phone');
    this.fb.ok();
  }

  private startCountdown(seconds: number): void {
    clearInterval(this.timer);
    this.resendIn.set(seconds);
    this.timer = setInterval(() => {
      this.resendIn.update(s => Math.max(0, s - 1));
      if (this.resendIn() === 0) clearInterval(this.timer);
    }, 1000);
  }

  ngOnDestroy(): void { clearInterval(this.timer); }
}
