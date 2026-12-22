import { native } from './native';
import { Ledger, LedgerEntry, rupees } from './chat/chat.models';

/** Printable documents (statement, bill copy, payment receipt). The browser's print window also saves them as PDF. */

export interface InvoiceDoc {
  id: string; number: string; invoiceDate: string; dueDate: string; taxable: number; tax: number; total: number; paid: number; credited: number;
  outstanding: number; status: string; pdfUrl?: string;
  lines: { name: string; batch?: string; expiry?: string; qty: number; free?: number; rate: number; gstPercent?: number; amount: number }[];
}
export interface ReceiptDoc {
  number: string; amount: number; method: string; reference?: string; status: string; paidOn: string; confirmedAt?: string; invoices: string[];
}

export function esc(v: unknown): string {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/** Dates arrive as yyyy-mm-dd or a full timestamp; both print as 22 Dec 2026. */
export function day(iso?: string | null): string {
  if (!iso) return '';
  return new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const CSS = `
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; }
  body { font: 12px/1.45 'IBM Plex Sans', system-ui, 'Segoe UI', sans-serif; color: #142029; margin: 0; }
  header { display: flex; justify-content: space-between; gap: 24px; border-bottom: 2px solid #142029; padding-bottom: 10px; margin-bottom: 14px; }
  h1 { font-size: 20px; margin: 0; } p { margin: 2px 0; } .muted { color: #566570; }
  .right { text-align: right; } .big { font-size: 26px; font-weight: 600; margin: 10px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th, td { padding: 6px 7px; border-bottom: 1px solid #cfd8dc; text-align: left; vertical-align: top; }
  th { background: #eef2f3; font-weight: 600; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  thead { display: table-header-group; } tr { break-inside: avoid; }
  .d { white-space: nowrap; } .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; } tfoot td, .total td { font-weight: 600; }
  .foot { margin-top: 18px; color: #566570; font-size: 11px; }`;

/** Prints through a hidden frame, so no pop-up window is needed. The title becomes the suggested PDF file name. */
export function printDoc(title: string, body: string): void {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
  const app = native();
  if (app) { void app.print(title, html); return; }
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  frame.title = title;
  frame.srcdoc = html;
  const pageTitle = document.title;
  const cleanUp = () => { document.title = pageTitle; setTimeout(() => frame.remove(), 500); };
  frame.onload = () => {
    const w = frame.contentWindow;
    if (!w) { frame.remove(); return; }
    w.onafterprint = cleanUp;
    document.title = title;
    w.focus();
    w.print();
    document.title = pageTitle;
  };
  document.body.appendChild(frame);
}

// ---------------- statement ----------------
export interface Statement { from: string; to: string; opening: number; closing: number; debit: number; credit: number; rows: LedgerEntry[]; }

/** The ledger comes newest first with a running balance; a statement runs oldest first with an opening balance. */
export function statementOf(l: Ledger, from: string, to: string): Statement {
  const all = [...l.entries].reverse();
  const before = from ? all.filter(e => e.date < from) : [];
  const rows = all.filter(e => (!from || e.date >= from) && (!to || e.date <= to));
  const opening = before.length ? before[before.length - 1].balance : 0;
  return {
    from: from || (rows[0]?.date ?? ''), to: to || (rows[rows.length - 1]?.date ?? ''), opening,
    closing: rows.length ? rows[rows.length - 1].balance : opening,
    debit: rows.reduce((s, r) => s + r.debit, 0), credit: rows.reduce((s, r) => s + r.credit, 0), rows,
  };
}

function balance(n: number): string { return n < 0 ? `${rupees(-n)} advance` : rupees(n); }

export function statementHtml(l: Ledger, s: Statement): string {
  return `<header><div><h1>Account statement</h1><p>${esc(l.retailerName)}</p><p class="muted">Account with ${esc(l.distributorName)}</p></div>
    <div class="right"><p>${esc(day(s.from))} to ${esc(day(s.to))}</p><p class="muted">Printed ${esc(day(new Date().toISOString()))}</p></div></header>
    <table><thead><tr><th>Date</th><th>Number</th><th>Details</th><th class="n">Bill</th><th class="n">Paid / credit</th><th class="n">Balance</th></tr></thead><tbody>
    <tr class="total"><td colspan="5">Opening balance</td><td class="n">${balance(s.opening)}</td></tr>
    ${s.rows.map(r => `<tr><td class="d">${esc(day(r.date))}</td><td class="d">${esc(r.number)}</td><td>${esc(r.description)}</td><td class="n">${r.debit ? rupees(r.debit) : ''}</td><td class="n">${r.credit ? rupees(r.credit) : ''}</td><td class="n">${balance(r.balance)}</td></tr>`).join('')}
    <tr class="total"><td colspan="3">Closing balance</td><td class="n">${rupees(s.debit)}</td><td class="n">${rupees(s.credit)}</td><td class="n">${balance(s.closing)}</td></tr>
    </tbody></table><p class="foot">Payments appear after the distributor confirms them.${l.pendingConfirmation > 0 ? ` ${rupees(l.pendingConfirmation)} is waiting for confirmation and is not included.` : ''}</p>`;
}

/** Text that starts like a formula is quoted, so opening the file in Excel can't run it. */
function cell(v: string | number): string {
  if (typeof v === 'number') return v.toFixed(2);
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function statementCsv(s: Statement): string {
  const rows: (string | number)[][] = [['Date', 'Type', 'Number', 'Details', 'Bill', 'Paid or credit', 'Balance'],
    [s.from, '', '', 'Opening balance', '', '', s.opening],
    ...s.rows.map(r => [r.date, r.type, r.number, r.description, r.debit, r.credit, r.balance]),
    [s.to, '', '', 'Closing balance', s.debit, s.credit, s.closing]];
  return csvText(rows);
}

export function csvText(rows: (string | number)[][]): string {
  return '\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}

export function downloadText(name: string, text: string, type = 'text/csv;charset=utf-8'): void {
  const app = native();
  if (app) { void app.shareFile(name, text).catch(() => { /* the person closed the share sheet */ }); return; }
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------- bill copy ----------------
export function billHtml(i: InvoiceDoc, distributor: string, retailer: string): string {
  const lines = i.lines.length ? `<table><thead><tr><th>Item</th><th>Batch</th><th>Expiry</th><th class="n">Qty</th><th class="n">Free</th><th class="n">Rate</th><th class="n">GST</th><th class="n">Amount</th></tr></thead><tbody>
    ${i.lines.map(l => `<tr><td>${esc(l.name)}</td><td>${esc(l.batch)}</td><td>${esc(l.expiry)}</td><td class="n">${esc(l.qty)}</td><td class="n">${l.free ? esc(l.free) : ''}</td><td class="n">${rupees(l.rate)}</td><td class="n">${l.gstPercent == null ? '' : esc(l.gstPercent) + '%'}</td><td class="n">${rupees(l.amount)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="muted">Item details were not sent with this bill.</p>';
  const row = (k: string, v: number) => `<tr><td>${k}</td><td class="n">${rupees(v)}</td></tr>`;
  return `<header><div><h1>Bill ${esc(i.number)}</h1><p>From ${esc(distributor)}</p><p>To ${esc(retailer)}</p></div>
    <div class="right"><p>Dated ${esc(day(i.invoiceDate))}</p><p>Due ${esc(day(i.dueDate))}</p>${i.status === 'cancelled' ? '<p><strong>CANCELLED</strong></p>' : ''}</div></header>
    ${lines}<table style="width:46%;margin-left:auto"><tbody>${row('Taxable value', i.taxable)}${row('GST', i.tax)}
    <tr class="total"><td>Total</td><td class="n">${rupees(i.total)}</td></tr>${i.paid ? row('Paid', i.paid) : ''}${i.credited ? row('Credit', i.credited) : ''}
    <tr class="total"><td>Balance due</td><td class="n">${rupees(i.status === 'cancelled' ? 0 : i.outstanding)}</td></tr></tbody></table>
    <p class="foot">Copy of the bill details on PharmaConnect. Use the distributor's signed tax invoice for GST.</p>`;
}

// ---------------- payment receipt ----------------
export function receiptHtml(p: ReceiptDoc, distributor: string, retailer: string): string {
  const confirmed = p.status === 'confirmed';
  return `<header><div><h1>${confirmed ? 'Payment receipt' : 'Payment reported, not a receipt'}</h1><p class="muted">${esc(p.number)}</p></div>
    <div class="right"><p>Paid ${esc(day(p.paidOn))}</p>${confirmed && p.confirmedAt ? `<p class="muted">Confirmed ${esc(day(p.confirmedAt))}</p>` : ''}</div></header>
    <p class="big">${rupees(p.amount)}</p>
    <table><tbody><tr><td>${confirmed ? 'Received from' : 'Reported by'}</td><td>${esc(retailer)}</td></tr><tr><td>${confirmed ? 'Received by' : 'Paid to'}</td><td>${esc(distributor)}</td></tr>
    <tr><td>Method</td><td>${esc(p.method.toUpperCase())}</td></tr>${p.reference ? `<tr><td>Reference</td><td>${esc(p.reference)}</td></tr>` : ''}
    <tr><td>Bills settled</td><td>${p.invoices.length ? esc(p.invoices.join(', ')) : confirmed ? 'Advance, no open bill' : 'After confirmation'}</td></tr></tbody></table>
    <p class="foot">${confirmed ? `Confirmed by ${esc(distributor)} on PharmaConnect.` : `${esc(distributor)} has not confirmed this payment yet.`}</p>`;
}
