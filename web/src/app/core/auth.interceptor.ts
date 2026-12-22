import { HttpInterceptorFn, HttpRequest } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService, isUnauthorized, sessionEnded } from './auth.service';

const PUBLIC_AUTH = ['/api/v1/auth/otp/', '/api/v1/auth/refresh'];

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  if (PUBLIC_AUTH.some(p => req.url.includes(p))) return next(req);

  const withToken = (r: HttpRequest<unknown>, token: string | null) =>
    token ? r.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : r;

  return next(withToken(req, auth.token())).pipe(
    catchError(err => {
      if (!isUnauthorized(err)) return throwError(() => err);
      return auth.refresh().pipe(
        switchMap(token => next(withToken(req, token))),
        catchError(refreshErr => {
          if (sessionEnded(refreshErr)) auth.clearSession(); // no internet is not a sign-out
          return throwError(() => refreshErr);
        }),
      );
    }),
  );
};
