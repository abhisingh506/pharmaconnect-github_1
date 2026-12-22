export interface ChatMember {
  userId: string; displayName?: string; avatarUrl?: string; businessId?: string; role: 'admin' | 'member'; deliveredSeq: number; readSeq?: number | null;
}

export interface MessagePayload {
  mediaPath?: string; contentType?: string; size?: number; fileName?: string; width?: number; height?: number;
  durationMs?: number; thumb?: string; lat?: number; lng?: number; event?: string; seconds?: number | null; byUserId?: string;
  userId?: string; userIds?: string[]; title?: string; adminOnlySend?: boolean;
  // Trade cards (kind = 'card')
  cardType?: 'order' | 'invoice' | 'payment' | 'scheme' | 'claim' | 'reminder';
  docId?: string; number?: string; status?: string; itemsCount?: number; lines?: { name: string; qty: number; unit?: string; batch?: string }[];
  notes?: string; rejectionReason?: string; invoiceId?: string; invoiceNumber?: string;
  invoiceDate?: string; dueDate?: string; taxable?: number; tax?: number; total?: number; paid?: number; credited?: number; outstanding?: number;
  disputed?: boolean; disputeReason?: string;
  amount?: number; method?: string; reference?: string; paidOn?: string; recordedByDistributor?: boolean;
  allocations?: { invoiceNumber: string; amount: number }[];
  product?: string; schemeText?: string; mrp?: number; ptr?: number; minQty?: number; validFrom?: string; validTo?: string;
  type?: string; creditAmount?: number; resolutionNote?: string; photoCount?: number;
  overdue?: number; invoicesCount?: number; oldestDueDate?: string; automatic?: boolean; pendingConfirmation?: number;
  cardStatus?: string; note?: string;
  /** A text reply to a status carries a short quote of it. */
  statusReply?: { statusId: string; kind: 'text' | 'image'; tag?: string; preview: string };
  /** System message after a call. */
  callId?: string; durationSecs?: number;
  /** Order cards: accepted by the zero-touch rule; created in Marg as a sales order. */
  autoAccepted?: boolean; inErpAt?: string; erpRef?: string;
}

export type MessageStatus = 'pending' | 'uploading' | 'failed' | 'sent';

export interface ChatMessage {
  clientMsgId: string; chatId: string; seq?: number; id?: string; senderUserId: string; senderBusinessId?: string;
  kind: 'text' | 'image' | 'voice' | 'document' | 'location' | 'system' | 'card';
  body?: string | null; payload?: MessagePayload | null; mediaUrl?: string | null; replyToSeq?: number | null;
  forwarded?: boolean; isBusinessRecord?: boolean; broadcastId?: string | null; expiresAt?: string | null; deleted?: boolean; createdAt: string;
  /** Local only */
  status: MessageStatus; localFile?: File; localPreview?: string; error?: string; forwardFrom?: { chatId: string; seq: number };
}

export interface Chat {
  id: string; kind: string; title: string; avatarUrl?: string; myBusinessId?: string; otherBusinessId?: string;
  otherVerificationStatus?: string; lastSeq: number; lastMessageAt?: string; lastMessage?: ChatMessage;
  readSeq: number; clearedSeq: number; unread: number; mutedUntil?: string; pinned: boolean; archived: boolean;
  disappearSeconds?: number | null; members: ChatMember[];
  blockState?: 'blocked_by_us' | 'blocked_by_them' | null; suspended: boolean;
  description?: string; memberCount: number; myRole: 'admin' | 'member';
  adminOnlySend: boolean; adminOnlyEditInfo: boolean; adminOnlyAddMembers: boolean;
}

export interface Contact { userId: string; displayName?: string; avatarUrl?: string; businessId?: string; businessName?: string; }
export interface AddMembersResult { added: string[]; needInvite: { userId: string; displayName?: string; reason: string }[]; }
export interface InviteLink { code: string; url: string; expiresAt: string; }
export interface SearchHit { message: ChatMessage; chatTitle: string; chatKind: string; }
export interface Starred { message: ChatMessage; chatTitle: string; starredAt: string; }
export interface Partner { businessId: string; name: string; city?: string; verificationStatus: string; }
export interface BroadcastList { id: string; name: string; count: number; businessIds: string[]; createdAt: string; }
export interface Broadcast {
  id: string; listName?: string; allPartners: boolean; kind: string; preview?: string; status: string;
  recipients: number; delivered: number; read: number; createdAt: string; completedAt?: string;
}

export interface BlockEntry { id: string; kind: 'user' | 'business'; targetId: string; targetName: string; asBusinessId?: string; asBusinessName?: string; createdAt: string; }
export interface MyReport { id: string; reason: string; targetName?: string; status: string; outcome?: string; createdAt: string; reviewedAt?: string; }
export const REPORT_REASONS = [
  { value: 'fraud', label: 'Fraud or payment scam' },
  { value: 'fake_invoice', label: 'Fake or altered invoice' },
  { value: 'illegal_drug', label: 'Banned or illegal medicines' },
  { value: 'spam', label: 'Spam or unwanted promotion' },
  { value: 'impersonation', label: 'Pretending to be another business' },
  { value: 'abusive', label: 'Abusive or threatening' },
  { value: 'other', label: 'Something else' },
];
export interface EvidenceMessage { seq: number; senderUserId: string; senderName?: string; kind: string; body?: string; payload?: string; createdAt: string; }
export interface AdminReport {
  id: string; reason: string; notes?: string; status: string; priority: number; createdAt: string;
  reporterUserId: string; reporterName?: string; reporterBusinessName?: string;
  targetUserId?: string; targetUserName?: string; targetUserStatus?: string;
  targetBusinessId?: string; targetBusinessName?: string; targetBusinessSuspended: boolean;
  evidence: EvidenceMessage[]; priorReportsAgainstTarget: number;
}

export interface ChatListResponse { chats: Chat[]; removedChatIds: string[]; serverTime: string; }
export interface SyncResponse { messages: ChatMessage[]; chatsWithMore: string[]; deleted: { chatId: string; seq: number }[]; serverTime: string; updated?: ChatMessage[]; }
export interface Presence { userId: string; online: boolean; lastSeenAt?: string; hidden: boolean; }
export interface BusinessCard { id: string; kind: string; name: string; city?: string; verificationStatus: string; logoUrl?: string; chatId?: string; }
export interface SendAck { chatId: string; clientMsgId: string; seq: number; id: string; createdAt: string; expiresAt?: string; }

export type NameOf = (userId: string) => string;

export function preview(m: ChatMessage | undefined, nameOf?: NameOf): string {
  if (!m) return '';
  if (m.deleted) return 'This message was deleted';
  switch (m.kind) {
    case 'image': return m.body ? `📷 ${m.body}` : '📷 Photo';
    case 'voice': return '🎤 Voice message';
    case 'document': return `📄 ${m.payload?.fileName ?? 'Document'}`;
    case 'location': return '📍 Location';
    case 'system': return systemText(m, nameOf);
    case 'card': return cardPreview(m.payload ?? {});
    default: return m.body ?? '';
  }
}

export function systemText(m: ChatMessage, nameOf: NameOf = () => 'Someone'): string {
  const p = m.payload ?? {};
  const by = p.byUserId ? nameOf(p.byUserId) : 'Someone';
  switch (p.event) {
    case 'disappearing_changed': {
      const s = p.seconds;
      return s ? `${by} turned on disappearing messages (${s === 86400 ? '24 hours' : s === 604800 ? '7 days' : '90 days'})` : `${by} turned off disappearing messages`;
    }
    case 'group_created': return `Group "${p.title}" created`;
    case 'members_added': return `${by} added ${(p.userIds ?? []).map(nameOf).join(', ')}`;
    case 'member_joined': return `${nameOf(p.userId!)} joined using an invite link`;
    case 'member_left': return `${nameOf(p.userId!)} left`;
    case 'member_removed': return `${by} removed ${nameOf(p.userId!)}`;
    case 'admin_added': return `${nameOf(p.userId!)} is now an admin`;
    case 'admin_removed': return `${nameOf(p.userId!)} is no longer an admin`;
    case 'info_changed': return `${by} changed the group info`;
    case 'doc_status': {
      const label = ({ order: 'Order', invoice: 'Invoice', payment: 'Payment', claim: 'Claim' } as Record<string, string>)[p.cardType ?? ''] ?? 'Document';
      const status = String(p.status ?? '').replace('_', ' ');
      return `${label} ${p.number} ${status} by ${by}${p.note ? `: ${p.note}` : ''}`;
    }
    case 'call': {
      const st = (p as { status?: string }).status;
      const secs = (p as { durationSecs?: number }).durationSecs;
      if (st === 'ended' || st === 'failed') return `📞 Voice call${secs ? ', ' + callDuration(secs) : ''}`;
      if (st === 'declined') return '📞 Call declined';
      if (st === 'busy') return '📞 Busy, call not connected';
      return '📞 Missed voice call';
    }
    case 'send_permission_changed': return p.adminOnlySend ? `${by} allowed only admins to send messages` : `${by} allowed everyone to send messages`;
    default: return m.body ?? '';
  }
}

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
export function rupees(n: number | undefined | null): string { return inr.format(n ?? 0); }

export function cardPreview(p: MessagePayload): string {
  switch (p.cardType) {
    case 'order': return `🛒 Order ${p.number} (${p.itemsCount} items)`;
    case 'invoice': return `🧾 Invoice ${p.number} for ${rupees(p.total)}`;
    case 'payment': return `💰 Payment ${rupees(p.amount)} (${(p.method ?? '').toUpperCase()})`;
    case 'scheme': return `🏷️ Scheme: ${p.product} ${p.schemeText}`;
    case 'claim': return `↩️ Claim ${p.number} (${(p.type ?? '').replace('_', ' ')})`;
    case 'reminder': return `🔔 Payment reminder: ${rupees(p.outstanding)} outstanding`;
    default: return 'Business document';
  }
}

export interface BankDetails { bankName?: string; accountName: string; accountNo: string; ifsc: string; }
export interface PayInfo { amount: number; payeeName: string; upiUrl?: string; upiAvailable: boolean; note?: string; bank?: BankDetails; }
export interface PaymentSettings { upiVpa?: string; upiPayeeName?: string; bankName?: string; bankAccountName?: string; bankAccountNo?: string; bankIfsc?: string; }
export interface PaymentRow {
  id: string; number: string; partnerId: string; partnerName: string; chatId: string; amount: number; method: string; reference?: string;
  status: 'reported' | 'confirmed' | 'rejected'; paidOn: string; createdAt: string; confirmedAt?: string; rejectionReason?: string;
  inErp: boolean; invoices: string[];
}
/** A Marg receipt that looks like a payment already recorded here (cash has no UTR to match on). */
export interface ReceiptReview {
  id: string; retailerId: string; retailerName: string; chatId: string; amount: number; margRef: string; margMethod: string; margReference?: string;
  margDate: string; paymentId: string; paymentNumber: string; paymentMethod: string; paymentReference?: string; paymentDate: string; paymentStatus: string;
}
export interface PaymentsPage { items: PaymentRow[]; awaitingCount: number; awaitingAmount: number; collectedThisMonth: number; rejectedLast30: number; }
export interface LedgerEntry { date: string; type: string; number: string; description: string; debit: number; credit: number; balance: number; status: string; docId: string; }
export interface Ledger {
  chatId: string; distributorName: string; retailerName: string; invoiced: number; received: number; credited: number; outstanding: number;
  overdue: number; pendingConfirmation: number; aging: { notDue: number; days0To30: number; days31To60: number; days61To90: number; over90: number };
  creditDays: number; creditLimit?: number; overCreditLimit: boolean; entries: LedgerEntry[];
}
export interface OutstandingRow {
  partnerId: string; partnerName: string; chatId?: string; outstanding: number; overdue: number; oldestDue?: string; lastPayment?: string;
  creditLimit?: number; lastReminderAt?: string; creditDays: number;
}
/** One partner's account in a single call: last bill, last payment, pending bills and recent activity. */
export interface AccountBill {
  id: string; number: string; invoiceDate: string; dueDate: string; total: number; paid: number; credited: number; outstanding: number;
  status: string; disputed: boolean; daysLate: number; items: number; hasPdf: boolean; orderNumber?: string;
}
export interface AccountPayment {
  id: string; number: string; amount: number; method: string; reference?: string; status: string; paidOn: string; confirmedAt?: string;
  rejectionReason?: string; invoices: string[];
}
export interface AccountOrder {
  id: string; number: string; status: string; items: number; createdAt: string; dispatchedAt?: string; deliveredAt?: string; invoiceNumber?: string;
}
export interface AccountBook {
  chatId: string; isDistributor: boolean; lastBill?: AccountBill; lastPayment?: AccountPayment; pendingBills: AccountBill[];
  bills: AccountBill[]; payments: AccountPayment[]; orders: AccountOrder[];
}
export interface OrderTracking {
  order: { id: string; number: string; status: string; lines: { name: string; qty: number; unit?: string }[] };
  distributorName: string; retailerName: string;
  steps: { key: string; label: string; at?: string; detail?: string; done: boolean; current: boolean }[];
  eta?: string; deliveryPerson?: { name: string; phone?: string }; code?: string; codeRequired: boolean; codeTriesLeft: number;
  invoiceNumber?: string; invoiceTotal?: number; isDistributor: boolean;
}
export interface PermissionDef { key: string; label: string; side: 'retailer' | 'distributor' | 'both'; defaultRoles: string[]; }


/** 0:42, 3:05, 1:02:10 */
export function callDuration(secs: number): string {
  const h = Math.floor(secs / 3600), m = Math.floor((secs % 3600) / 60), s = secs % 60;
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
