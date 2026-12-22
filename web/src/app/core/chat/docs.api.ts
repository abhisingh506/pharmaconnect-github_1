import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { InvoiceDoc } from '../print-doc';
import { AccountBook, Ledger, OrderTracking, ReceiptReview, OutstandingRow, PayInfo, PaymentSettings, PaymentsPage, PermissionDef } from './chat.models';

/** Orders, invoices, payments, claims, schemes, ledger and reminders. */
@Injectable({ providedIn: 'root' })
export class DocsApi {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/api/v1/docs`;

  private post<T = unknown>(path: string, body: unknown = {}) { return firstValueFrom(this.http.post<T>(`${this.base}${path}`, body)); }
  private get<T>(path: string, params: Record<string, string> = {}) { return firstValueFrom(this.http.get<T>(`${this.base}${path}`, { params })); }

  placeOrder(chatId: string, lines: { name: string; qty: number; unit?: string }[], notes?: string) { return this.post('/orders', { chatId, lines, notes }); }
  orderAction(id: string, action: 'accept' | 'reject' | 'cancel' | 'dispatch', reason?: string) { return this.post(`/orders/${id}/${action}`, { reason }); }

  /** The distributor's team sends the chemist's delivery code; the chemist confirming receipt needs none. */
  deliver(id: string, code?: string) { return this.post(`/orders/${id}/deliver`, { code: code ?? null }); }
  tracking(id: string) { return this.get<OrderTracking>(`/orders/${id}/tracking`); }
  account(chatId: string) { return this.get<AccountBook>('/account', { chatId }); }
  invoice(id: string) { return this.get<InvoiceDoc>(`/invoices/${id}`); }

  createInvoice(body: object) { return this.post('/invoices', body); }
  invoiceAction(id: string, action: 'dispute' | 'resolve-dispute' | 'cancel', reason?: string) { return this.post(`/invoices/${id}/${action}`, { reason }); }
  invoicePay(id: string) { return this.get<PayInfo>(`/invoices/${id}/pay`); }
  ledgerPay(chatId: string) { return this.get<PayInfo>('/ledger/pay', { chatId }); }

  reportPayment(body: object) { return this.post('/payments/report', body); }
  recordPayment(body: object) { return this.post('/payments/record', body); }
  /** notDuplicate: the person has seen that Marg may already have this money and says it is another payment. */
  confirmPayment(id: string, notDuplicate = false) { return this.post(`/payments/${id}/confirm${notDuplicate ? '?notDuplicate=true' : ''}`); }
  receiptReviews(businessId: string) { return this.get<ReceiptReview[]>('/receipt-reviews', { businessId }); }
  decideReceipt(id: string, same: boolean) { return this.post(`/receipt-reviews/${id}/decide`, { same }); }
  paymentAction(id: string, action: 'reject', reason?: string) { return this.post(`/payments/${id}/${action}`, { reason }); }

  raiseClaim(body: object) { return this.post('/claims', body); }
  acceptClaim(id: string, creditAmount: number, note?: string) { return this.post(`/claims/${id}/accept`, { creditAmount, note }); }
  claimAction(id: string, action: 'reject' | 'settle', reason?: string) { return this.post(`/claims/${id}/${action}`, { reason }); }
  claim(id: string) { return this.get<{ photoUrls: string[]; lines: { name: string; batch?: string; qty: number; amount?: number }[] }>(`/claims/${id}`); }

  createScheme(body: object) { return this.post('/schemes', body); }

  ledger(chatId: string) { return this.get<Ledger>('/ledger', { chatId }); }
  outstanding(businessId: string, all = false) { return this.get<OutstandingRow[]>('/outstanding', all ? { businessId, all: 'true' } : { businessId }); }
  payments(businessId: string, status?: string, days = 60) {
    return this.get<PaymentsPage>('/payments', status ? { businessId, status, days: String(days) } : { businessId, days: String(days) });
  }
  savePaymentSettings(businessId: string, s: PaymentSettings) {
    return firstValueFrom(this.http.put<PaymentSettings>(`${this.base}/payment-settings`, { businessId, ...s }));
  }
  setTerms(chatId: string, creditDays: number, creditLimit?: number | null) { return firstValueFrom(this.http.put(`${this.base}/terms`, { chatId, creditDays, creditLimit })); }
  paymentSettings(businessId: string) { return this.get<PaymentSettings>('/payment-settings', { businessId }); }
  setPaymentSettings(businessId: string, upiVpa: string, upiPayeeName: string) {
    return firstValueFrom(this.http.put(`${this.base}/payment-settings`, { businessId, upiVpa: upiVpa || null, upiPayeeName: upiPayeeName || null }));
  }
  reminderSettings(businessId: string) { return this.get<{ enabled: boolean; daysBeforeDue: number; repeatEveryDays: number }>('/reminders/settings', { businessId }); }
  setReminderSettings(body: { businessId: string; enabled: boolean; daysBeforeDue: number; repeatEveryDays: number }) {
    return firstValueFrom(this.http.put(`${this.base}/reminders/settings`, body));
  }
  sendReminder(chatId: string) { return firstValueFrom(this.http.post(`${this.base}/reminders/send`, {}, { params: { chatId } })); }

  permissionCatalog() { return firstValueFrom(this.http.get<PermissionDef[]>(`${environment.apiUrl}/api/v1/permissions/catalog`)); }
  setPermissions(businessId: string, userId: string, permissions: Record<string, boolean>) {
    return firstValueFrom(this.http.put(`${environment.apiUrl}/api/v1/businesses/${businessId}/members/${userId}/permissions`, { permissions }));
  }

  /** Uploads a PDF/photo into the chat (invoice PDF, claim photos). */
  upload(chatId: string, file: File) {
    const form = new FormData();
    form.append('file', file);
    return firstValueFrom(this.http.post<{ mediaPath: string; url: string }>(`${environment.apiUrl}/api/v1/chats/${chatId}/media`, form));
  }
}
