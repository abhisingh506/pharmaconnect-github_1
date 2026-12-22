import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { MeStore } from './api.service';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = () =>
  inject(AuthService).isLoggedIn() ? true : inject(Router).createUrlTree(['/login']);

export const guestGuard: CanActivateFn = () =>
  inject(AuthService).isLoggedIn() ? inject(Router).createUrlTree(['/']) : true;

export const adminGuard: CanActivateFn = async () => {
  const store = inject(MeStore);
  const me = store.me() ?? (await store.load());
  return me.platformRole === 'admin' ? true : inject(Router).createUrlTree(['/']);
};
