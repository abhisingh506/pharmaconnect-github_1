import { HttpErrorResponse } from '@angular/common/http';

export type Visibility = 'everyone' | 'contacts' | 'nobody';
export type GroupAdd = Visibility | 'selected';
export type BusinessKind = 'distributor' | 'retailer';
export type VerificationStatus = 'unsubmitted' | 'pending' | 'verified' | 'rejected';
export type Role = 'owner' | 'admin' | 'billing' | 'accounts' | 'dispatch' | 'salesman' | 'delivery' | 'staff';

export const ASSIGNABLE_ROLES: { value: Role; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'billing', label: 'Billing' },
  { value: 'accounts', label: 'Accounts' },
  { value: 'dispatch', label: 'Dispatch' },
  { value: 'salesman', label: 'Salesman' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'staff', label: 'Staff' },
];

export interface OtpRequested { phone: string; expiresInSeconds: number; resendAfterSeconds: number; }
export interface AuthResponse {
  accessToken: string; accessTokenExpiresAt: string; refreshToken?: string;
  refreshTokenExpiresAt: string; isNewUser: boolean; userId: string; deviceId: string;
}

export interface Privacy {
  lastSeen: Visibility; photo: Visibility; about: Visibility; businessDetails: Visibility;
  readReceipts: boolean; groupAdd: GroupAdd; hidePhoneInGroups: boolean; defaultDisappearSeconds?: number | null;
}

export interface UserSettings {
  notifications: { messages: boolean; groups: boolean; sound: boolean; quietStart?: string | null; quietEnd?: string | null };
  autoDownload: { onMobileData: string[]; onWifi: string[] };
  appLockEnabled: boolean;
}

export interface Membership {
  businessId: string; businessName: string; kind: BusinessKind; role: Role; verificationStatus: VerificationStatus;
}

export interface Me {
  id: string; phone: string; displayName?: string; about?: string; avatarUrl?: string; preferredLang: 'en' | 'hi';
  platformRole?: 'admin' | 'support'; needsProfile: boolean; privacy: Privacy; settings: UserSettings;
  memberships: Membership[]; createdAt: string;
}

export interface Device {
  id: string; platform: 'android' | 'ios' | 'web'; deviceName?: string; appVersion?: string;
  isPrimary: boolean; isCurrent: boolean; lastActiveAt?: string; createdAt: string;
}

export interface Address { line1?: string; line2?: string; city?: string; district?: string; state?: string; pincode?: string; }

export interface Business {
  id: string; kind: BusinessKind; legalName: string; tradeName?: string; gstin?: string;
  drugLicenseNo?: string; drugLicenseExpiry?: string; stateCode?: string; address?: Address; logoUrl?: string;
  verificationStatus: VerificationStatus; verificationNote?: string; verifiedAt?: string; myRole: Role;
}

export interface VerificationDoc { id: string; docType: string; contentType: string; url: string; uploadedAt: string; }
export interface VerificationInfo {
  status: VerificationStatus; note?: string; submittedAt?: string; verifiedAt?: string; documents: VerificationDoc[];
}

export interface Member { userId: string; displayName?: string; phone?: string; avatarUrl?: string; role: Role; joinedAt: string; isYou: boolean; permissions: Record<string, boolean>; }
export interface Invite { id: string; phone: string; role: Role; createdAt: string; expiresAt: string; }
export interface MyInvite {
  id: string; businessId: string; businessName: string; businessKind: BusinessKind; role: Role; invitedByName?: string; expiresAt: string;
}
export interface DataExport { id: string; status: 'pending' | 'ready' | 'failed'; downloadUrl?: string; createdAt: string; }

export interface AdminQueueItem {
  businessId: string; kind: BusinessKind; legalName: string; tradeName?: string; gstin?: string; drugLicenseNo?: string;
  drugLicenseExpiry?: string; stateCode?: string; address?: Address; submittedAt?: string;
  ownerName?: string; ownerPhone?: string; documents: VerificationDoc[];
}

export function problemCode(err: unknown): string | undefined {
  return err instanceof HttpErrorResponse ? (err.error as { code?: string } | null)?.code : undefined;
}

/** Shown to the chemist when a payment they reported turns out to be one Marg already sent. */
export const ALREADY_COUNTED = 'Already counted: this payment came from Marg.';

export function problemMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse) {
    const detail = (err.error as { detail?: string } | null)?.detail;
    if (detail) return detail;
    if (err.status === 0) return 'No connection to the server. Check your internet and try again.';
    if (err.status === 429) return 'Too many attempts. Wait a minute and try again.';
  }
  return 'Something went wrong. Try again.';
}

export function roleLabel(role: Role): string {
  return role === 'owner' ? 'Owner' : ASSIGNABLE_ROLES.find(r => r.value === role)?.label ?? role;
}

// ----- home dashboard (GET /api/v1/home, /api/v1/home/queue) -----
export interface OverdueBill { number: string; distributorName: string; chatId: string; amount: number; daysOverdue: number; }
export interface DueByDistributor { distributorId: string; chatId?: string; name: string; outstanding: number; overdue: number; }
export interface ActiveOrder { id: string; number: string; status: string; chatId: string; distributorName: string; items: number; createdAt: string; }
export interface ShortBookItem {
  chatId: string; distributorName: string; itemCode?: string; name: string; suggestedQty: number; unit?: string;
  timesOrdered: number; daysSinceLast: number; usualGapDays: number;
}
export interface SchemeTeaser { id: string; chatId?: string; distributorName: string; product: string; schemeText: string; validTo?: string; }
export interface RetailerHome {
  totalDue: number; totalOverdue: number; oldestOverdue?: OverdueBill; dues: DueByDistributor[]; activeOrders: ActiveOrder[];
  shortBook: ShortBookItem[]; schemes: SchemeTeaser[]; expiry: { items: number; examples: string[] }; carts: { chatId: string; distributorName: string; items: number }[];
}
export interface DistributorHome {
  ordersToAccept: number; paymentsToConfirm: number; returnsToReview: number; dueToday: number; overdue: number;
  overdueRetailers: number; margConnectorsOnline: number;
}
export interface HomeData { kind: string; retailer?: RetailerHome; distributor?: DistributorHome; }
export interface QueueItem {
  kind: 'order' | 'payment' | 'photo' | 'dispatch' | 'claim' | 'overdue' | string; key: string; id?: string; chatId: string;
  retailerName: string; title: string; subtitle: string; amount?: number; at: string; action: string; seq?: number;
}
export interface WorkQueue { items: QueueItem[]; counts: Partial<Record<string, number>>; dueToday: number; overdue: number; }
