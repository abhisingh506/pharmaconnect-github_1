import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, finalize, firstValueFrom, from, map, of, shareReplay, switchMap, tap, throwError, timer } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthResponse, OtpRequested, problemCode } from './models';
import { native } from './native';

/**
 * Access token lives only in memory. The refresh token is an HttpOnly cookie set by the API,
 * so page scripts can never read it. A reload restores the session through /auth/refresh.
 * The phone app has no such cookie: the API returns the refresh token and it is kept in the phone's secure storage.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly base = `${environment.apiUrl}/api/v1/auth`;
  private readonly accessToken = signal<string | null>(null);
  private refreshInFlight: Observable<string> | null = null;

  readonly isLoggedIn = computed(() => this.accessToken() !== null);
  /** The app opened without internet: the session is still good, it just couldn't be renewed yet. */
  readonly offline = signal(false);
  token(): string | null { return this.accessToken(); }

  requestOtp(phone: string): Observable<OtpRequested> {
    return this.http.post<OtpRequested>(`${this.base}/otp/request`, { phone });
  }

  verifyOtp(phone: string, code: string): Observable<AuthResponse> {
    const n = native();
    const device = n ? { platform: n.platform, deviceName: n.deviceName, appVersion: n.version }
      : { platform: 'web', deviceName: describeBrowser(), appVersion: environment.version };
    return this.http
      .post<AuthResponse>(`${this.base}/otp/verify`, { phone, code, device }, { withCredentials: !n })
      .pipe(switchMap(r => this.keep(r)), tap(r => this.accessToken.set(r.accessToken)));
  }

  /** Single-flight: concurrent 401s share one refresh call. */
  refresh(): Observable<string> {
    this.refreshInFlight ??= this.callRefresh().pipe(
      // Another tab may have rotated the cookie a moment ago; its new cookie is already set, so retry once.
      catchError(err => problemCode(err) === 'refresh_race' ? timer(400).pipe(switchMap(() => this.callRefresh())) : throwError(() => err)),
      tap({ error: e => { if (sessionEnded(e)) { this.accessToken.set(null); void native()?.saveToken(null); } } }),
      finalize(() => (this.refreshInFlight = null)),
      shareReplay(1),
    );
    return this.refreshInFlight;
  }

  tryRestoreSession(): Promise<void> {
    const n = native();
    if (!n) return firstValueFrom(this.refresh().pipe(map(() => undefined), catchError(() => of(undefined))));
    return (async () => {
      this.offline.set(false);
      if (!(await n.readToken())) return;
      try { await firstValueFrom(this.refresh()); } catch (e) { this.offline.set(!sessionEnded(e)); }
    })();
  }

  logout(): void {
    this.http.post(`${this.base}/logout`, {}, { withCredentials: true })
      .pipe(catchError(() => of(null)))
      .subscribe(() => this.clearSession());
  }

  clearSession(): void {
    void native()?.saveToken(null);
    this.accessToken.set(null);
    void this.router.navigateByUrl('/login');
  }

  /** Each refresh token works once, so the new one is stored before it is used. */
  private keep(r: AuthResponse): Observable<AuthResponse> {
    const n = native();
    return n && r.refreshToken ? from(n.saveToken(r.refreshToken)).pipe(map(() => r)) : of(r);
  }

  private callRefresh(): Observable<string> {
    const n = native();
    const call = !n ? this.http.post<AuthResponse>(`${this.base}/refresh`, {}, { withCredentials: true })
      : from(n.readToken()).pipe(
          switchMap(refreshToken => refreshToken ? this.http.post<AuthResponse>(`${this.base}/refresh`, { refreshToken })
            : throwError(() => new HttpErrorResponse({ status: 401 }))),
          switchMap(r => this.keep(r)));
    return call.pipe(
      map(r => r.accessToken),
      tap(t => this.accessToken.set(t)),
    );
  }
}

/** True when the server refused the session. False for no internet or a server fault, when the person should stay signed in. */
export function sessionEnded(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
}

export function isUnauthorized(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 401;
}

function describeBrowser(): string {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}
