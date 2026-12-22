import { DatePipe, DecimalPipe } from '@angular/common';
import { AfterViewChecked, Component, ElementRef, OnChanges, OnDestroy, ViewChild, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IconComponent, avatarHue, initials } from '../../shared/icon.component';
import { MeStore } from '../../core/api.service';
import { ChatMessage, callDuration, preview, systemText } from '../../core/chat/chat.models';
import { ChatStore } from '../../core/chat/chat.store';
import { StatusStore } from '../../core/status.store';
import { CallStore } from '../../core/call.store';
import { native } from '../../core/native';
import { BubbleTouchDirective } from './bubble-touch.directive';
import { VoiceNoteComponent } from './voice-note.component';
import { ReportDialogComponent } from './report-dialog.component';
import { ForwardDialogComponent, GroupInfoComponent } from './group-dialogs.component';
import { LedgerPanelComponent } from './ledger-panel.component';
import { TradeCardComponent } from './trade-card.component';
import { TradeDialogComponent } from './trade-dialog.component';
import { OrderTrackDialogComponent } from '../account-book/order-track-dialog.component';
import { OrderDraftDialogComponent } from './order-draft-dialog.component';

@Component({
  selector: 'pc-conversation',
  standalone: true,
  imports: [FormsModule, RouterLink, IconComponent, DatePipe, DecimalPipe, ReportDialogComponent, ForwardDialogComponent, GroupInfoComponent, TradeCardComponent, TradeDialogComponent, LedgerPanelComponent, VoiceNoteComponent, BubbleTouchDirective, OrderDraftDialogComponent, OrderTrackDialogComponent],
  template: `
    @if (chat(); as c) {
      <header class="conv-head">
        <a routerLink="/chats" class="icon-btn conv-back" aria-label="Back to chats"><pc-icon name="arrowLeft" [size]="isApp ? 24 : 20" /></a>
        @if (c.otherBusinessId && status.byBusiness().get(c.otherBusinessId); as sg) {
          <a class="avatar-status" [class.unseen]="!sg.allSeen" [routerLink]="['/status']" [queryParams]="{ b: c.otherBusinessId }"
             [title]="'View ' + c.title + '’s status'" [attr.aria-label]="'View ' + c.title + '’s status'">
            <span class="avatar" [style.--hue]="hue(c.title)">@if (c.avatarUrl) { <img [src]="c.avatarUrl" alt="" /> } @else { {{ initials(c.title) }} }</span>
          </a>
        } @else {
          <span class="avatar" [class.group]="c.kind === 'group'" [style.--hue]="hue(c.title)" aria-hidden="true">@if (c.avatarUrl) { <img [src]="c.avatarUrl" alt="" /> } @else { {{ initials(c.title) }} }</span>
        }
        <div class="conv-title" (click)="isApp && openInfo()">
          <strong>{{ c.title }}@if (c.otherVerificationStatus === 'verified') { <span class="verified-tag" title="Drug licence checked by PharmaConnect"><pc-icon name="check" [size]="12" />Verified</span> }</strong>
          <span class="muted small">{{ statusLine() }}</span>
        </div>
        @if (isApp) {
          @if ((c.kind === 'business' || c.kind === 'direct') && !c.blockState && !c.suspended) {
            <button type="button" class="icon-btn" (click)="calls.call(c)" [disabled]="calls.busy()" aria-label="Voice call"><pc-icon name="phone" [size]="22" /></button>
          }
        } @else {
        @if (c.kind === 'group') { <button class="btn sm" [class.on]="showInfo()" (click)="showInfo.set(!showInfo())"><pc-icon name="users" [size]="16" />Group info</button> }
        @if ((c.kind === 'business' || c.kind === 'direct') && !c.blockState && !c.suspended) {
          <button type="button" class="icon-btn call-start" (click)="calls.call(c)" [disabled]="calls.busy()"
                  title="Voice call" aria-label="Voice call"><pc-icon name="phone" [size]="19" /></button>
        }
        @if (c.kind === 'business' && !isDistributor() && c.otherBusinessId) {
          <a class="btn sm" [routerLink]="['/catalog']" [queryParams]="{ d: c.otherBusinessId }"><pc-icon name="box" [size]="16" />Catalog</a>
        }
        @if (c.kind === 'business' && isDistributor() && c.otherBusinessId) {
          <a class="btn sm hide-sm" routerLink="/pricing"><pc-icon name="tag" [size]="16" />Prices</a>
        }
        @if (c.kind === 'business') { <button class="btn sm" [class.on]="showLedger()" (click)="showLedger.set(!showLedger())"><pc-icon name="book" [size]="16" />Ledger</button> }
        }
        <details class="conv-menu">
          <summary class="icon-btn" aria-label="Chat options" title="Chat options"><pc-icon [name]="isApp ? 'dots' : 'more'" [size]="isApp ? 24 : 20" /></summary>
          <div class="menu">
            @if (isApp) {
              @if (c.kind === 'group') { <button class="menu-item" (click)="showInfo.set(true); closeMenus()"><pc-icon name="users" />Group info</button> }
              @if (c.kind === 'business') {
                <button class="menu-item" (click)="showLedger.set(true); closeMenus()"><pc-icon name="book" />Ledger</button>
                <a class="menu-item" routerLink="/account-book" [queryParams]="{ chat: c.id }"><pc-icon name="receipt" />Bills and receipts</a>
                @if (isDistributor()) { <a class="menu-item" routerLink="/pricing"><pc-icon name="tag" />Prices</a> }
                @else if (c.otherBusinessId) { <a class="menu-item" routerLink="/catalog" [queryParams]="{ d: c.otherBusinessId }"><pc-icon name="box" />Catalog</a> }
              }
            }
            <label for="mute">Notifications</label>
            <select id="mute" (change)="mute($any($event.target).value)">
              <option value="" selected disabled>{{ c.mutedUntil ? 'Muted' : 'On' }}</option>
              <option value="8">Mute 8 hours</option>
              <option value="168">Mute 1 week</option>
              <option value="-1">Mute always</option>
              <option value="0">Unmute</option>
            </select>
            @if (c.kind === 'business' && isManager()) {
              @if (c.blockState === 'blocked_by_us') {
                <button class="btn" (click)="chats.unblockChat(c)">Unblock {{ c.title }}</button>
              } @else {
                <button class="btn danger" (click)="block()">Block {{ c.title }}</button>
              }
            }
            @if (c.kind === 'business') { <button class="btn danger" (click)="reportSeqs.set([]); report.open()">Report {{ c.title }}</button> }
            <label for="timer">Disappearing messages</label>
            <select id="timer" [ngModel]="c.disappearSeconds ?? null" (ngModelChange)="chats.setDisappearing(c.id, $event)">
              <option [ngValue]="null">Off</option>
              <option [ngValue]="86400">24 hours</option>
              <option [ngValue]="604800">7 days</option>
              <option [ngValue]="7776000">90 days</option>
            </select>
          </div>
        </details>
      </header>

      <div class="conv-body" #scroller (scroll)="onScroll()">
        @if (canLoadOlder()) { <button class="link load-older" (click)="older()">Load earlier messages</button> }
        @for (m of messages(); track m.clientMsgId; let i = $index) {
          @if (newDay(i)) { <div class="day-sep"><span>{{ m.createdAt | date: 'EEEE, d MMM y' }}</span></div> }
          @if (m.kind === 'system' && m.payload?.event === 'call') {
            <div class="bubble-row" [class.mine]="isMine(m)">
              <div class="call-record" [attr.data-status]="m.payload?.status" [class.missed]="!isMine(m) && m.payload?.status !== 'ended' && m.payload?.status !== 'failed'">
                <span class="call-record-icon"><pc-icon name="phone" [size]="16" /></span>
                <span class="call-record-text">
                  <strong>{{ callLabel(m) }}</strong>
                  <span class="muted small">{{ m.createdAt | date: 'h:mm a' }}@if (m.payload?.durationSecs) {, {{ callLen(m.payload!.durationSecs!) }}}</span>
                </span>
                @if (!c.blockState && !c.suspended) { <button type="button" class="btn sm" (click)="calls.call(c)" [disabled]="calls.busy()">{{ isMine(m) ? 'Call again' : 'Call back' }}</button> }
              </div>
            </div>
          } @else if (m.kind === 'system') {
            <div class="sys-msg">{{ systemText(m, nameFn) }}</div>
          } @else {
            <div class="bubble-row" [class.mine]="isMine(m)">
              <div class="bubble" [class.deleted]="m.deleted" [pcBubbleTouch]="isApp && !m.deleted" (held)="selected.set(m)" (swiped)="m.seq && startReply(m)">
                @if (!isMine(m) && showSender(i)) { <span class="sender">{{ senderName(m) }}</span> }
                @if (m.forwarded) { <span class="fwd">↪ Forwarded</span> }
                @if (m.replyToSeq) { <div class="quote">{{ quoted(m.replyToSeq) }}</div> }
                @if (m.payload?.statusReply; as sr) {
                  <div class="quote status-quote"><span class="status-quote-label"><pc-icon name="status" [size]="13" />Status</span>{{ sr.preview }}</div>
                }
                @if (m.deleted) {
                  <em class="muted">This message was deleted</em>
                } @else {
                  @switch (m.kind) {
                    @case ('card') {
                      <pc-trade-card [m]="m" [chat]="c" (pay)="trade.open('pay', $event)" (makeInvoice)="trade.open('invoice', { order: $event })"
                                     (orderScheme)="trade.open('order', { scheme: $event })" (claim)="trade.open('claim', { invoiceId: $event })" (track)="orderTrack.open($event)" />
                    }
                    @case ('image') {
                      <a [href]="m.mediaUrl ?? m.localPreview" target="_blank" rel="noopener">
                        <img class="msg-img" [src]="m.localPreview ?? m.mediaUrl" [alt]="m.body ?? 'Photo'" (error)="reload(m)" loading="lazy" />
                      </a>
                    }
                    @case ('document') {
                      <a class="doc" [href]="m.mediaUrl" target="_blank" rel="noopener" (click)="!m.mediaUrl && $event.preventDefault()">
                        <span class="doc-icon" aria-hidden="true">{{ ext(m) }}</span>
                        <span>{{ m.payload?.fileName ?? 'Document' }}<br /><span class="muted small">{{ (m.payload?.size ?? 0) / 1024 | number: '1.0-0' }} KB</span></span>
                      </a>
                    }
                    @case ('voice') { @if (m.mediaUrl && isApp) { <pc-voice-note [src]="m.mediaUrl" [durationMs]="m.payload?.durationMs" /> } @else if (m.mediaUrl) { <audio controls preload="none" [src]="m.mediaUrl"></audio> } }
                    @case ('location') {
                      <a [href]="'https://maps.google.com/?q=' + m.payload?.lat + ',' + m.payload?.lng" target="_blank" rel="noopener">📍 Open location</a>
                    }
                  }
                  @if (m.body) { <p class="text">{{ m.body }}</p> }
                }
                <span class="meta">
                  @if (chats.isStarred(m)) { <span title="Starred">★</span> }
                  @if (m.expiresAt) { <span title="Disappearing message">⏱</span> }
                  <time>{{ m.createdAt | date: 'h:mm a' }}</time>
                  @if (isMine(m)) {
                    @switch (tick(m)) {
                      @case ('pending') { <span class="tick" title="Waiting to send">@if (isApp) {<pc-icon name="clock" [size]="13" />} @else {{{ m.status === 'uploading' ? '⇡' : '🕓' }}}</span> }
                      @case ('failed') { <button class="link danger" (click)="chats.retry(m)" [title]="m.error ?? ''">Not sent. Retry</button> }
                      @case ('sent') { <span class="tick" title="Sent">@if (isApp) {<pc-icon name="check" [size]="15" />} @else {✓}</span> }
                      @case ('delivered') { <span class="tick" title="Delivered">@if (isApp) {<pc-icon name="checks" [size]="17" />} @else {✓✓}</span> }
                      @case ('read') { <span class="tick read" title="Read">@if (isApp) {<pc-icon name="checks" [size]="17" />} @else {✓✓}</span> }
                    }
                  }
                </span>
                @if (!m.deleted && !isApp) {
                  <span class="bubble-actions">
                    @if (m.seq) {
                      <button class="link" (click)="replyTo.set(m)">Reply</button>
                      <button class="link" (click)="chats.toggleStar(m)">{{ chats.isStarred(m) ? 'Unstar' : 'Star' }}</button>
                      @if (!m.isBusinessRecord) { <button class="link" (click)="fwd.open(m)">Forward</button> }
                    }
                    <button class="link" (click)="remove(m, false)">Delete for me</button>
                    @if (isMine(m) && canDeleteForAll(m)) { <button class="link" (click)="remove(m, true)">Delete for everyone</button> }
                    @if (!isMine(m) && m.seq && c.kind === 'business') { <button class="link" (click)="reportSeqs.set([m.seq]); report.open()">Report</button> }
                    @if (m.seq && c.kind === 'business' && (m.kind === 'image' || m.kind === 'voice' || m.kind === 'text')) {
                      <button class="link" (click)="ai.open(m.seq)">Convert to order</button>
                    }
                  </span>
                }
              </div>
            </div>
          }
        }
      </div>

      <pc-forward-dialog #fwd />
      <pc-order-track-dialog #orderTrack />
      <pc-trade-dialog #trade [chat]="c" />
      <pc-order-draft-dialog #ai [chat]="c" [distributor]="isDistributor()" />
      @if (showLedger() && c.kind === 'business') { <pc-ledger-panel [chat]="c" (closed)="showLedger.set(false)" (pay)="trade.open('pay')" /> }
      @if (showInfo() && c.kind === 'group') { <pc-group-info [chat]="c" (closed)="showInfo.set(false)" /> }
      <pc-report-dialog #report [chat]="c" [seqs]="reportSeqs()" [canBlock]="isManager() && c.blockState !== 'blocked_by_us'"
                        (done)="notice.set($event)" />
      @if (notice()) { <p class="conn-banner notice" role="status">{{ notice() }} <button class="link" (click)="notice.set(null)">Close</button></p> }

      @if (c.kind === 'group' && c.adminOnlySend && c.myRole !== 'admin') {
        <footer class="composer blocked-bar" role="status">Only admins can send messages in this group.</footer>
      } @else if (c.blockState || c.suspended) {
        <footer class="composer blocked-bar" role="status">
          @if (c.suspended) { This chat is paused because a business in it is suspended. }
          @else if (c.blockState === 'blocked_by_us') {
            You blocked {{ c.title }}. Neither side can send messages.
            @if (isManager()) { <button class="link" (click)="chats.unblockChat(c)">Unblock</button> }
          } @else { {{ c.title }} isn't accepting messages from your business. }
        </footer>
      } @else {
      @if (isApp) {
        @if (selected(); as m) {
          <div class="sheet-scrim" data-back (click)="selected.set(null)"></div>
          <div class="sheet" role="dialog" aria-label="Message options" (click)="selected.set(null)">
            <p class="sheet-quote">{{ previewText(m) }}</p>
            @if (m.seq) { <button class="sheet-row" (click)="startReply(m)"><pc-icon name="reply" [size]="22" />Reply</button> }
            @if (m.seq && c.kind === 'business' && (m.kind === 'image' || m.kind === 'voice' || m.kind === 'text')) { <button class="sheet-row strong" (click)="ai.open(m.seq)"><pc-icon name="box" [size]="22" />Convert to order</button> }
            @if (m.body) { <button class="sheet-row" (click)="copy(m.body!)"><pc-icon name="file" [size]="22" />Copy</button> }
            @if (m.seq && !m.isBusinessRecord) { <button class="sheet-row" (click)="fwd.open(m)"><pc-icon name="forward" [size]="22" />Forward</button> }
            @if (m.seq) { <button class="sheet-row" (click)="chats.toggleStar(m)"><pc-icon name="star" [size]="22" />{{ chats.isStarred(m) ? 'Remove star' : 'Star' }}</button> }
            <button class="sheet-row" (click)="remove(m, false)"><pc-icon name="trash" [size]="22" />Delete for me</button>
            @if (isMine(m) && canDeleteForAll(m)) { <button class="sheet-row danger" (click)="remove(m, true)"><pc-icon name="trash" [size]="22" />Delete for everyone</button> }
            @if (!isMine(m) && m.seq && c.kind === 'business') { <button class="sheet-row danger" (click)="reportSeqs.set([m.seq]); report.open()"><pc-icon name="flag" [size]="22" />Report</button> }
          </div>
        }
        @if (attachOpen()) {
          <div class="sheet-scrim clear" data-back (click)="attachOpen.set(false)"></div>
          <div class="attach-sheet" role="menu" aria-label="Attach" (click)="attachOpen.set(false)">
            <label class="att" data-tone="blue"><span><pc-icon name="image" [size]="26" /></span>Gallery<input type="file" class="sr-only" accept="image/*" (change)="attach($event)" /></label>
            <label class="att" data-tone="plum"><span><pc-icon name="file" [size]="26" /></span>Document<input type="file" class="sr-only" accept="application/pdf,.xlsx,.docx" (change)="attach($event)" /></label>
            @if (c.kind === 'business' && isDistributor()) {
              <button class="att" data-tone="green" (click)="trade.open('invoice')"><span><pc-icon name="receipt" [size]="26" /></span>Send bill</button>
              <button class="att" data-tone="amber" (click)="ai.open()"><span><pc-icon name="camera" [size]="26" /></span>Photo order</button>
              <button class="att" data-tone="teal" (click)="trade.open('payment')"><span><pc-icon name="wallet" [size]="26" /></span>Payment</button>
              <button class="att" data-tone="red" (click)="trade.open('scheme')"><span><pc-icon name="tag" [size]="26" /></span>Scheme</button>
            }
            @if (c.kind === 'business' && !isDistributor()) {
              <button class="att" data-tone="green" (click)="trade.open('order')"><span><pc-icon name="box" [size]="26" /></span>Type order</button>
              <button class="att" data-tone="teal" (click)="trade.open('pay')"><span><pc-icon name="rupee" [size]="26" /></span>Pay by UPI</button>
              <button class="att" data-tone="amber" (click)="trade.open('payment')"><span><pc-icon name="wallet" [size]="26" /></span>Report paid</button>
              <button class="att" data-tone="red" (click)="trade.open('claim')"><span><pc-icon name="undo" [size]="26" /></span>Return</button>
            }
          </div>
        }
        @if (c.kind === 'business' && !draft && !recording() && !replyTo()) {
          <div class="quick-row">
            @if (isDistributor()) {
              <button class="chip" (click)="trade.open('invoice')"><pc-icon name="receipt" [size]="18" />Send bill</button>
              <button class="chip" (click)="trade.open('payment')"><pc-icon name="wallet" [size]="18" />Payment received</button>
              <button class="chip" (click)="showLedger.set(true)"><pc-icon name="book" [size]="18" />Ledger</button>
            } @else {
              <button class="chip" (click)="ai.open()"><pc-icon name="camera" [size]="18" />Photo order</button>
              <a class="chip" routerLink="/catalog" [queryParams]="{ d: c.otherBusinessId, voice: 1 }"><pc-icon name="mic" [size]="18" />Speak order</a>
              <a class="chip" routerLink="/catalog" [queryParams]="{ d: c.otherBusinessId }"><pc-icon name="box" [size]="18" />Catalog</a>
              <button class="chip" (click)="trade.open('pay')"><pc-icon name="rupee" [size]="18" />Pay</button>
              <button class="chip" (click)="showLedger.set(true)"><pc-icon name="book" [size]="18" />Ledger</button>
            }
          </div>
        }
        <footer class="composer app-composer">
          @if (recording()) {
            <div class="msg-pill rec"><button type="button" class="icon-btn" (click)="stopRecord(false)" aria-label="Discard voice message"><pc-icon name="trash" [size]="22" /></button>
              <i class="rec-dot"></i><span class="rec-time">0:{{ recordSecs() < 10 ? '0' : '' }}{{ recordSecs() }}</span><span class="muted">Recording…</span></div>
            <button type="button" class="round-btn" (click)="stopRecord(true)" aria-label="Stop and send voice message"><pc-icon name="send" [size]="22" /></button>
          } @else {
            <div class="msg-pill">
              @if (replyTo(); as r) { <div class="reply-bar"><span><b>{{ nameOf(r.senderUserId) }}</b>{{ previewText(r) }}</span><button class="icon-btn" data-back (click)="replyTo.set(null)" aria-label="Cancel reply"><pc-icon name="close" [size]="18" /></button></div> }
              <textarea #box rows="1" [(ngModel)]="draft" (ngModelChange)="chats.typed(c.id)" placeholder="Message" aria-label="Message"></textarea>
              <button type="button" class="icon-btn" (click)="attachOpen.set(!attachOpen())" [attr.aria-expanded]="attachOpen()" aria-label="Attach"><pc-icon name="paperclip" [size]="23" /></button>
              @if (!draft) { <label class="icon-btn" aria-label="Take a photo"><pc-icon name="camera" [size]="23" /><input type="file" class="sr-only" accept="image/*" capture="environment" (change)="attach($event)" /></label> }
            </div>
            @if (draft.trim() || !canRecord) { <button type="button" class="round-btn" [disabled]="!draft.trim()" (mousedown)="$event.preventDefault()" (click)="send()" aria-label="Send"><pc-icon name="send" [size]="22" /></button> }
            @else { <button type="button" class="round-btn" (click)="toggleRecord()" aria-label="Record a voice message"><pc-icon name="mic" [size]="24" /></button> }
          }
        </footer>
      } @else {
      <footer class="composer">
        @if (replyTo(); as r) {
          <div class="reply-bar"><span>Replying to: {{ previewText(r) }}</span><button class="link" (click)="replyTo.set(null)">Cancel</button></div>
        }
        <div class="composer-row">
          @if (c.kind === 'business') {
            <details class="trade-menu">
              <summary class="btn trade-btn" aria-label="Orders, invoices and payments"><pc-icon name="plus" [size]="18" />{{ isDistributor() ? 'Bill' : 'Order' }}</summary>
              <div class="menu up" (click)="$any($event.currentTarget).closest('details').open = false">
                @if (isDistributor()) {
                  <button class="menu-item" (click)="trade.open('invoice')"><pc-icon name="receipt" [size]="18" /><span>Send invoice<small>Bill against an order or on its own</small></span></button>
                  <button class="menu-item" (click)="ai.open()"><pc-icon name="camera" [size]="18" /><span>Enter order from photo or list<small>Read a chemist's handwritten list</small></span></button>
                  <button class="menu-item" (click)="trade.open('payment')"><pc-icon name="wallet" [size]="18" /><span>Record payment received<small>Cash, cheque, NEFT or UPI</small></span></button>
                  <button class="menu-item" (click)="trade.open('scheme')"><pc-icon name="tag" [size]="18" /><span>Send scheme<small>Offer, PTR and validity</small></span></button>
                  <a class="menu-item" routerLink="/account-book" [queryParams]="{ chat: c.id }"><pc-icon name="book" [size]="18" /><span>Bills and receipts<small>Statement, pending bills, last payment</small></span></a>
                } @else {
                  <button class="menu-item" (click)="trade.open('order')"><pc-icon name="box" [size]="18" /><span>Place order<small>Pick items and quantities</small></span></button>
                  <a class="menu-item" [routerLink]="['/catalog']" [queryParams]="{ d: c.otherBusinessId, voice: 1 }"><pc-icon name="mic" [size]="18" /><span>Order by voice<small>Say the medicines and quantities</small></span></a>
                  <a class="menu-item" [routerLink]="['/catalog']" [queryParams]="{ d: c.otherBusinessId }"><pc-icon name="box" [size]="18" /><span>Browse catalog<small>Items with stock and your rate</small></span></a>
                  <button class="menu-item" (click)="ai.open()"><pc-icon name="camera" [size]="18" /><span>Order from photo or list<small>Snap your handwritten list</small></span></button>
                  <button class="menu-item" (click)="trade.open('pay')"><pc-icon name="rupee" [size]="18" /><span>Pay outstanding<small>Opens your UPI app</small></span></button>
                  <button class="menu-item" (click)="trade.open('payment')"><pc-icon name="wallet" [size]="18" /><span>Report a payment<small>Already paid by cash, cheque or NEFT</small></span></button>
                  <button class="menu-item" (click)="trade.open('claim')"><pc-icon name="undo" [size]="18" /><span>Raise claim<small>Expiry, breakage or short supply</small></span></button>
                  <a class="menu-item" routerLink="/account-book" [queryParams]="{ chat: c.id }"><pc-icon name="book" [size]="18" /><span>Bills and receipts<small>Last bill, pending bills, statement</small></span></a>
                }
              </div>
            </details>
          }
          <label class="icon-btn attach-btn" title="Attach photo, PDF or Excel" aria-label="Attach a file">
            <pc-icon name="paperclip" />
            <input type="file" class="sr-only" accept="image/*,application/pdf,.xlsx,.docx" (change)="attach($event)" />
          </label>
          <textarea rows="1" [(ngModel)]="draft" (ngModelChange)="chats.typed(c.id)" (keydown.enter)="onEnter($event)"
                    placeholder="Type a message" aria-label="Message"></textarea>
          @if (canRecord) {
            <button type="button" class="icon-btn" [class.recording]="recording()" (click)="toggleRecord()" [attr.aria-pressed]="recording()"
                    [title]="recording() ? 'Stop and send' : 'Record a voice message'" [attr.aria-label]="recording() ? 'Stop and send voice message' : 'Record a voice message'">
              <pc-icon [name]="recording() ? 'send' : 'mic'" [size]="19" />@if (recording()) { <span class="small">{{ recordSecs() }}s</span> }</button>
            @if (recording()) { <button type="button" class="icon-btn" (click)="stopRecord(false)" title="Discard" aria-label="Discard voice message"><pc-icon name="trash" [size]="18" /></button> }
          }
          <button class="send-btn" [disabled]="!draft.trim()" (click)="send()" aria-label="Send" title="Send"><pc-icon name="send" [size]="18" /></button>
        </div>
      </footer>
      }
      }
    }
  `,
})
export class ConversationComponent implements OnChanges, OnDestroy, AfterViewChecked {
  protected readonly hue = avatarHue;
  protected readonly initials = initials;
  protected readonly chats = inject(ChatStore);
  protected readonly status = inject(StatusStore);
  protected readonly calls = inject(CallStore);
  protected readonly callLen = callDuration;
  private readonly me = inject(MeStore);
  readonly id = input.required<string>();
  protected readonly isApp = !!native();
  /** Message whose actions are showing (phone app: press and hold). */
  protected readonly selected = signal<ChatMessage | null>(null);
  protected readonly attachOpen = signal(false);
  @ViewChild('box') private box?: ElementRef<HTMLTextAreaElement>;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected closeMenus(): void { this.host.nativeElement.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(d => (d.open = false)); }
  protected openInfo(): void { if (this.chat()?.kind === 'group') this.showInfo.set(true); else if (this.chat()?.kind === 'business') this.showLedger.set(true); }
  protected startReply(m: ChatMessage): void { this.replyTo.set(m); setTimeout(() => this.box?.nativeElement.focus()); }
  protected copy(text: string): void { void navigator.clipboard?.writeText(text).catch(() => { /* clipboard not allowed */ }); }

  @ViewChild('scroller') private scroller?: ElementRef<HTMLDivElement>;

  protected readonly chat = computed(() => this.chats.chats().get(this.id()));
  protected readonly messages = computed(() => (this.chats.messages().get(this.id()) ?? []).filter(m => !m.expiresAt || new Date(m.expiresAt) > new Date()));
  protected readonly replyTo = signal<ChatMessage | null>(null);
  protected readonly reportSeqs = signal<number[]>([]);
  protected readonly showInfo = signal(false);
  protected readonly showLedger = signal(false);
  /** "Outgoing voice call", "Missed voice call"… from my side of the call. */
  protected callLabel(m: ChatMessage): string {
    const st = m.payload?.status;
    const mine = this.isMine(m);
    if (st === 'ended') return mine ? 'Outgoing voice call' : 'Incoming voice call';
    if (st === 'failed') return 'Call dropped';
    if (st === 'declined') return mine ? 'Call declined' : 'You declined the call';
    if (st === 'busy') return mine ? 'They were busy' : 'Missed call while you were busy';
    return mine ? 'No answer' : 'Missed voice call';
  }

  protected readonly isDistributor = computed(() =>
    this.me.me()?.memberships.find(m => m.businessId === this.chat()?.myBusinessId)?.kind === 'distributor');
  protected readonly nameFn = (id: string) => this.nameOf(id);
  protected readonly notice = signal<string | null>(null);
  /** Only owners and admins act for the business (block / unblock). */
  protected readonly isManager = computed(() => {
    const role = this.me.me()?.memberships.find(m => m.businessId === this.chat()?.myBusinessId)?.role;
    return role === 'owner' || role === 'admin';
  });
  protected readonly canLoadOlder = signal(true);
  protected readonly systemText = systemText;
  protected draft = '';
  private stickToBottom = true;
  private lastCount = 0;

  protected readonly statusLine = computed(() => {
    const c = this.chat();
    if (!c) return '';
    const typing = this.chats.typing().get(c.id);
    if (typing) return `${this.nameOf(typing.userId)} is typing…`;
    if (c.kind === 'group') {
      const names = c.members.filter(m => m.userId !== this.me.me()?.id).slice(0, 6).map(m => m.displayName ?? 'Member');
      return names.length ? `You, ${names.join(', ')}${c.memberCount > names.length + 1 ? ' and others' : ''}` : `${c.memberCount} members`;
    }
    const others = c.members.filter(m => m.businessId !== c.myBusinessId);
    const presence = others.map(o => this.chats.presence().get(o.userId)).filter(p => p && !p.hidden);
    const online = others.filter(o => this.chats.presence().get(o.userId)?.online);
    if (online.length) return `Online: ${online.map(o => o.displayName ?? 'Team member').join(', ')}`;
    const last = presence.map(p => p!.lastSeenAt).filter(Boolean).sort().pop();
    return last ? `Last seen ${new Date(last).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : `${others.length} team member${others.length === 1 ? '' : 's'}`;
  });

  ngOnChanges(): void {
    this.stopRecord(false);
    this.showInfo.set(false);
    this.selected.set(null);
    this.attachOpen.set(false);
    this.showLedger.set(false);
    this.replyTo.set(null);
    this.canLoadOlder.set(true);
    this.stickToBottom = true;
    void this.chats.open(this.id());
  }

  ngOnDestroy(): void { this.resize?.disconnect(); this.stopRecord(false); this.chats.close(this.id()); }

  // ---------------- voice messages ----------------
  protected readonly canRecord = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  protected readonly recording = signal(false);
  protected readonly recordSecs = signal(0);
  private recorder?: MediaRecorder;
  private recordTimer?: ReturnType<typeof setInterval>;
  private keepRecording = false;
  /** Goes up when a recording is abandoned, so a late microphone permission can't start one in another chat. */
  private recordRun = 0;

  protected async toggleRecord(): Promise<void> {
    if (this.recording()) { this.stopRecord(true); return; }
    const chatId = this.id();
    const run = ++this.recordRun;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { this.notice.set(this.isApp ? 'Allow the microphone for PharmaConnect in your phone settings to record a voice message.' : 'Allow microphone access in the browser to record a voice message.'); return; }
    if (run !== this.recordRun) { stream.getTracks().forEach(t => t.stop()); return; }
    const type = ['audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    const started = Date.now();
    rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      if (!this.keepRecording || !chunks.length) return;
      this.chats.sendVoice(chatId, new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' }), Date.now() - started);
      this.stickToBottom = true;
    };
    this.recorder = rec;
    rec.start();
    this.recordSecs.set(0);
    this.recording.set(true);
    // One minute: the longest voice note that can also be turned into an order.
    this.recordTimer = setInterval(() => { this.recordSecs.update(s => s + 1); if (this.recordSecs() >= 60) this.stopRecord(true); }, 1000);
  }

  protected stopRecord(send: boolean): void {
    this.recordRun++;
    clearInterval(this.recordTimer);
    this.keepRecording = send;
    if (this.recorder?.state === 'recording') this.recorder.stop();
    this.recorder = undefined;
    this.recording.set(false);
  }

  /** Keeps the newest message in view when the keyboard, a reply or the quick buttons change the height. */
  private resize?: ResizeObserver;
  private watched?: HTMLElement;

  ngAfterViewChecked(): void {
    const el = this.scroller?.nativeElement;
    if (this.isApp && el && el !== this.watched) {
      this.resize?.disconnect();
      this.watched = el;
      let height = el.clientHeight;
      let end = true;
      el.addEventListener('scroll', () => { if (el.clientHeight === height) end = this.stickToBottom; }, { passive: true });
      this.resize = new ResizeObserver(() => { height = el.clientHeight; if (end) el.scrollTop = el.scrollHeight; });
      this.resize.observe(el);
    }
    const count = this.messages().length;
    if (el && count !== this.lastCount) {
      if (this.stickToBottom) el.scrollTop = el.scrollHeight;
      this.lastCount = count;
      this.chats.markRead(this.id());
    }
  }

  protected onScroll(): void {
    const el = this.scroller!.nativeElement;
    this.stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  protected async older(): Promise<void> {
    this.stickToBottom = false;
    this.canLoadOlder.set(await this.chats.loadOlder(this.id()));
  }

  protected onEnter(e: Event): void {
    const k = e as KeyboardEvent;
    if (k.shiftKey) return; // Shift+Enter = new line
    k.preventDefault();
    this.send();
  }

  protected send(): void {
    const text = this.draft.trim();
    if (!text) return;
    this.chats.sendText(this.id(), text, this.replyTo()?.seq);
    this.draft = '';
    this.replyTo.set(null);
    this.stickToBottom = true;
  }

  protected attach(e: Event): void {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.chats.sendFile(this.id(), file, this.draft.trim() || undefined);
    this.draft = '';
    input.value = '';
    this.stickToBottom = true;
  }

  protected async remove(m: ChatMessage, forEveryone: boolean): Promise<void> {
    if (forEveryone && !confirm('Delete this message for everyone in the chat?')) return;
    await this.chats.deleteMessage(m, forEveryone);
  }

  protected async block(): Promise<void> {
    const c = this.chat()!;
    if (!confirm(`Block ${c.title}? Nobody in either business will be able to send messages in this chat until you unblock.`)) return;
    await this.chats.blockBusiness(c);
  }

  protected async mute(value: string): Promise<void> { await this.chats.setMute(this.id(), Number(value)); }
  protected reload(m: ChatMessage): void { if (!m.localPreview) void this.chats.freshMediaUrl(m); }

  protected isMine(m: ChatMessage): boolean { return m.senderUserId === this.me.me()?.id; }
  protected tick(m: ChatMessage) { return this.chats.tickFor(m, this.chat()!); }
  protected canDeleteForAll(m: ChatMessage): boolean { return !!m.seq && !m.isBusinessRecord && Date.now() - new Date(m.createdAt).getTime() < 3_600_000; }
  protected previewText(m: ChatMessage): string { return preview(m, this.nameFn); }
  protected ext(m: ChatMessage): string { return (m.payload?.fileName?.split('.').pop() ?? 'file').slice(0, 4).toUpperCase(); }

  protected newDay(i: number): boolean {
    const list = this.messages();
    return i === 0 || new Date(list[i].createdAt).toDateString() !== new Date(list[i - 1].createdAt).toDateString();
  }

  protected showSender(i: number): boolean {
    const list = this.messages();
    return i === 0 || list[i - 1].senderUserId !== list[i].senderUserId || list[i - 1].kind === 'system';
  }

  protected senderName(m: ChatMessage): string { return this.nameOf(m.senderUserId); }

  protected quoted(seq: number): string {
    const q = this.messages().find(m => m.seq === seq);
    return q ? `${this.nameOf(q.senderUserId)}: ${preview(q, this.nameFn)}` : 'Earlier message';
  }

  protected nameOf(userId: string): string {
    if (userId === this.me.me()?.id) return 'You';
    return this.chat()?.members.find(m => m.userId === userId)?.displayName ?? 'Team member';
  }
}
