import { Routes } from '@angular/router';
import { adminGuard, authGuard, guestGuard } from './core/guards';

export const routes: Routes = [
  {
    path: 'login', title: 'Sign in',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/login/login.component').then(m => m.LoginComponent),
  },
  // The QR on a distributor's bill. Public: the chemist may not have an account yet.
  { path: 'd/:code', title: 'Connect', loadComponent: () => import('./features/connect/connect.component').then(m => m.ConnectComponent) },
  {
    path: '',
    canActivate: [authGuard],
    loadComponent: () => import('./features/shell.component').then(m => m.ShellComponent),
    children: [
      { path: '', title: 'Home', loadComponent: () => import('./features/home/home.component').then(m => m.HomeComponent) },
      {
        path: 'chats', title: 'Chats',
        loadComponent: () => import('./features/chat/chats.component').then(m => m.ChatsComponent),
        children: [
          { path: '', loadComponent: () => import('./features/chat/chats.component').then(m => m.ChatEmptyComponent) },
          { path: ':id', loadComponent: () => import('./features/chat/conversation.component').then(m => m.ConversationComponent) },
        ],
      },
      { path: 'catalog', title: 'Catalog', loadComponent: () => import('./features/catalog/catalog.component').then(m => m.CatalogComponent) },
      { path: 'pricing', title: 'Retailer prices', loadComponent: () => import('./features/pricing/pricing.component').then(m => m.PricingComponent) },
      { path: 'status', title: 'Status', loadComponent: () => import('./features/status/status.component').then(m => m.StatusComponent) },
      { path: 'erp', title: 'Marg ERP', loadComponent: () => import('./features/erp/erp-settings.component').then(m => m.ErpSettingsComponent) },
      { path: 'outstanding', title: 'Payments', loadComponent: () => import('./features/outstanding/outstanding.component').then(m => m.OutstandingComponent) },
      { path: 'account-book', title: 'Ledger and bills', loadComponent: () => import('./features/account-book/account-book.component').then(m => m.AccountBookComponent) },
      { path: 'expiry', title: 'Batch expiry', loadComponent: () => import('./features/expiry/expiry.component').then(m => m.ExpiryComponent) },
      { path: 'more', title: 'More', loadComponent: () => import('./features/more/more.component').then(m => m.MoreComponent) },
      { path: 'bill-qr', title: 'Bill QR', loadComponent: () => import('./features/connect/bill-qr.component').then(m => m.BillQrComponent) },
      { path: 'add-distributor', title: 'Add a distributor', loadComponent: () => import('./features/connect/scan.component').then(m => m.ScanComponent) },
      { path: 'starred', title: 'Starred', loadComponent: () => import('./features/chat/starred.component').then(m => m.StarredComponent) },
      { path: 'broadcasts', title: 'Broadcasts', loadComponent: () => import('./features/broadcasts/broadcasts.component').then(m => m.BroadcastsComponent) },
      { path: 'join/:code', loadComponent: () => import('./features/chat/join.component').then(m => m.JoinComponent) },
      { path: 'settings/profile', title: 'Profile', loadComponent: () => import('./features/settings/profile.component').then(m => m.ProfileComponent) },
      { path: 'settings/privacy', title: 'Privacy', loadComponent: () => import('./features/settings/privacy.component').then(m => m.PrivacyComponent) },
      { path: 'settings/devices', title: 'Linked devices', loadComponent: () => import('./features/settings/devices.component').then(m => m.DevicesComponent) },
      { path: 'settings/safety', title: 'Blocked and reports', loadComponent: () => import('./features/settings/safety.component').then(m => m.SafetyComponent) },
      { path: 'settings/account', title: 'Account', loadComponent: () => import('./features/settings/account.component').then(m => m.AccountComponent) },
      { path: 'business/new', title: 'Register a business', loadComponent: () => import('./features/business/business-profile.component').then(m => m.BusinessProfileComponent) },
      { path: 'business/:id', title: 'Business profile', loadComponent: () => import('./features/business/business-profile.component').then(m => m.BusinessProfileComponent) },
      { path: 'business/:id/team', title: 'Team', loadComponent: () => import('./features/business/team.component').then(m => m.TeamComponent) },
      {
        path: 'admin', title: 'Admin overview',
        canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/overview.component').then(m => m.AdminOverviewComponent),
      },
      {
        path: 'admin/businesses', title: 'Businesses',
        canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/businesses.component').then(m => m.AdminBusinessesComponent),
      },
      {
        path: 'admin/reports', title: 'Reports',
        canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/reports.component').then(m => m.AdminReportsComponent),
      },
      {
        path: 'admin/verifications', title: 'Licence reviews',
        canActivate: [adminGuard],
        loadComponent: () => import('./features/admin/verifications.component').then(m => m.VerificationsComponent),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
