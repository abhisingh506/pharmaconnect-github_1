import { HttpClient } from '@angular/common/http';
import { Injectable, NgZone, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { Chat, callDuration } from './chat/chat.models';
import { ChatStore } from './chat/chat.store';

export type CallPhase = 'idle' | 'outgoing' | 'incoming' | 'connecting' | 'active' | 'ended';

export interface CallState {
  phase: CallPhase;
  callId: string;
  chatId: string;
  peerName: string;
  peerDetail?: string;
  startedAt?: number;
  muted: boolean;
  /** Shown for a moment after the call: "Call ended, 3:42", "No answer", "Busy". */
  endText?: string;
}

interface Incoming { callId: string; chatId: string; callerUserId: string; callerName: string; callerBusinessName?: string; sdp: string; }
interface IceConfig { iceServers: { urls: string[]; username?: string; credential?: string }[]; ttlSeconds: number; hasRelay: boolean; }

const IDLE: CallState = { phase: 'idle', callId: '', chatId: '', peerName: '', muted: false };

/**
 * One-to-one voice calls over WebRTC. Signalling goes through the chat hub: the caller sends one offer, the callee one answer,
 * each with all its network candidates already inside (we wait for ICE gathering), so no candidate trickling is needed.
 * The TURN relay from /calls/ice carries the audio when a network blocks direct connections.
 */
@Injectable({ providedIn: 'root' })
export class CallStore {
  private readonly http = inject(HttpClient);
  private readonly chats = inject(ChatStore);
  private readonly zone = inject(NgZone);

  readonly state = signal<CallState>(IDLE);
  readonly elapsed = signal(0);
  readonly busy = computed(() => this.state().phase !== 'idle' && this.state().phase !== 'ended');

  private pc?: RTCPeerConnection;
  private local?: MediaStream;
  private remoteAudio?: HTMLAudioElement;
  private pendingOffer?: Incoming;
  private clock?: ReturnType<typeof setInterval>;
  private titleTimer?: ReturnType<typeof setInterval>;
  private readonly tone = new Tone();
  private wired = false;
  private dropTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    // After the chat connection comes back, tell the server which connection this call now lives on.
    effect(() => {
      this.chats.connectedAt();
      untracked(() => {
        const s = this.state();
        if (s.callId && (s.phase === 'active' || s.phase === 'connecting')) void this.chats.invokeHub('CallResume', s.callId).catch(() => {});
      });
    });
  }

  /** Called once by the shell: listen for call events on the chat connection. */
  init(): void {
    if (this.wired) return;
    this.wired = true;
    const run = (fn: (...a: any[]) => void) => (...a: any[]) => this.zone.run(() => fn(...a));
    this.chats.onHub('callIncoming', run((c: Incoming) => this.onIncoming(c)));
    this.chats.onHub('callAccepted', run((a: { callId: string; sdp: string; calleeName: string; calleeBusinessName?: string }) => void this.onAccepted(a)));
    this.chats.onHub('callTaken', run((t: { callId: string; onConnection: string }) => this.onTaken(t)));
    this.chats.onHub('callEnded', run((e: { callId: string; status: string; reason: string; durationSecs?: number }) => this.onEnded(e)));
    // Browsers only allow sound after the person has clicked somewhere; unlock the ringtone on the first click.
    document.addEventListener('pointerdown', () => this.tone.unlock(), { once: true });
  }

  // ---------------- outgoing ----------------
  async call(chat: Chat): Promise<void> {
    if (this.busy()) return;
    // Ask once, on a click, so incoming calls can show a notification when this tab is in the background.
    if ('Notification' in window && Notification.permission === 'default') void Notification.requestPermission().catch(() => {});
    const callId = crypto.randomUUID();
    this.state.set({ ...IDLE, phase: 'outgoing', callId, chatId: chat.id, peerName: chat.title, peerDetail: 'Calling…' });
    try {
      await this.prepare();
      const offer = await this.pc!.createOffer();
      await this.pc!.setLocalDescription(offer);
      await gathered(this.pc!);
      const r = await this.chats.invokeHub<{ callId: string; status: string; reason?: string }>('CallStart', chat.id, callId, this.pc!.localDescription!.sdp);
      if (r.status === 'busy') { this.finish(r.reason ?? 'Busy on another call'); return; }
      if (this.state().callId === callId && this.state().phase === 'outgoing') {
        this.patch({ peerDetail: 'Ringing…' });
        this.tone.ringback();
      }
    } catch (e) {
      this.finish(this.explain(e));
    }
  }

  private async onAccepted(a: { callId: string; sdp: string; calleeName: string; calleeBusinessName?: string }): Promise<void> {
    const s = this.state();
    if (s.callId !== a.callId || !this.pc) return;
    this.tone.stop();
    this.patch({ phase: 'connecting', peerDetail: a.calleeName ? `${a.calleeName} answered. Connecting…` : 'Connecting…' });
    try { await this.pc.setRemoteDescription({ type: 'answer', sdp: a.sdp }); }
    catch { this.hangup('failed'); }
  }

  // ---------------- incoming ----------------
  private onIncoming(c: Incoming): void {
    if (this.busy()) { void this.chats.invokeHub('CallDecline', c.callId, 'busy').catch(() => {}); return; }
    this.pendingOffer = c;
    this.state.set({
      ...IDLE, phase: 'incoming', callId: c.callId, chatId: c.chatId,
      peerName: c.callerBusinessName ?? c.callerName, peerDetail: c.callerBusinessName ? `${c.callerName} is calling` : 'Voice call',
    });
    this.tone.ring();
    this.flashTitle(`📞 ${c.callerBusinessName ?? c.callerName} is calling`);
    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try { new Notification('Incoming voice call', { body: `${c.callerName}${c.callerBusinessName ? ', ' + c.callerBusinessName : ''}`, tag: c.callId }); } catch { /* ignore */ }
    }
  }

  async accept(): Promise<void> {
    const offer = this.pendingOffer;
    if (!offer || this.state().phase !== 'incoming') return;
    this.tone.stop();
    this.stopTitle();
    this.patch({ phase: 'connecting', peerDetail: 'Connecting…' });
    try {
      await this.prepare();
      await this.pc!.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
      const answer = await this.pc!.createAnswer();
      await this.pc!.setLocalDescription(answer);
      await gathered(this.pc!);
      await this.chats.invokeHub('CallAccept', offer.callId, this.pc!.localDescription!.sdp);
    } catch (e) {
      const msg = this.explain(e);
      void this.chats.invokeHub('CallDecline', offer.callId, 'failed').catch(() => {});
      this.finish(msg);
    }
  }

  decline(): void {
    const s = this.state();
    if (s.phase !== 'incoming') return;
    void this.chats.invokeHub('CallDecline', s.callId, 'declined').catch(() => {});
    this.finish('Call declined');
  }

  private onTaken(t: { callId: string; onConnection: string }): void {
    const s = this.state();
    if (s.callId === t.callId && s.phase === 'incoming' && t.onConnection !== this.chats.connectionId) this.finish('Answered on another device or by a team member');
  }

  // ---------------- during the call ----------------
  toggleMute(): void {
    const muted = !this.state().muted;
    this.local?.getAudioTracks().forEach(t => (t.enabled = !muted));
    this.patch({ muted });
  }

  hangup(reason: 'hangup' | 'failed' | 'cancelled' = 'hangup'): void {
    const s = this.state();
    if (!s.callId || s.phase === 'idle' || s.phase === 'ended') return;
    void this.chats.invokeHub('CallEnd', s.callId, reason).catch(() => {});
    const secs = this.elapsed();
    this.finish(reason === 'failed' ? "Couldn't connect. One of you may be on a network that blocks calls."
      : s.phase === 'active' ? `Call ended, ${callDuration(secs)}` : 'Call cancelled');
  }

  private onEnded(e: { callId: string; status: string; reason: string; durationSecs?: number }): void {
    const s = this.state();
    if (s.callId !== e.callId || s.phase === 'ended' || s.phase === 'idle') return;
    const text = e.status === 'ended' ? `Call ended${e.durationSecs ? ', ' + callDuration(e.durationSecs) : ''}`
      : e.status === 'declined' ? 'Call declined'
      : e.status === 'busy' ? 'Busy on another call'
      : e.status === 'failed' ? "Call couldn't connect"
      : e.reason === 'no_answer' ? 'No answer'
      : s.phase === 'incoming' ? 'Missed call' : 'Call ended';
    this.finish(text);
  }

  // ---------------- plumbing ----------------
  private async prepare(): Promise<void> {
    const ice = await firstValueFrom(this.http.get<IceConfig>(`${environment.apiUrl}/api/v1/calls/ice`));
    this.local = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    const pc = new RTCPeerConnection({ iceServers: ice.iceServers });
    this.pc = pc;
    this.local.getTracks().forEach(t => pc.addTrack(t, this.local!));
    this.remoteAudio ??= Object.assign(new Audio(), { autoplay: true });
    pc.ontrack = ev => { this.remoteAudio!.srcObject = ev.streams[0] ?? new MediaStream([ev.track]); void this.remoteAudio!.play().catch(() => {}); };
    pc.onconnectionstatechange = () => this.zone.run(() => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'connected') {
        clearTimeout(this.dropTimer);
        if (this.state().phase !== 'active') this.startClock();
        else this.patch({ peerDetail: undefined });
      } else if (pc.connectionState === 'disconnected' && this.state().phase === 'active') {
        // Audio dropped (network switch, other side closed the tab): give it a few seconds to recover.
        this.patch({ peerDetail: 'Reconnecting…' });
        clearTimeout(this.dropTimer);
        this.dropTimer = setTimeout(() => this.zone.run(() => { if (pc === this.pc && pc.connectionState !== 'connected') this.hangup('failed'); }), 12000);
      } else if (pc.connectionState === 'failed') this.hangup('failed');
    });
  }

  private startClock(): void {
    this.tone.stop();
    this.elapsed.set(0);
    this.patch({ phase: 'active', startedAt: Date.now(), peerDetail: undefined });
    clearInterval(this.clock);
    this.clock = setInterval(() => this.zone.run(() => this.elapsed.set(Math.floor((Date.now() - (this.state().startedAt ?? Date.now())) / 1000))), 1000);
  }

  private finish(endText: string): void {
    clearTimeout(this.dropTimer);
    this.tone.stop();
    this.stopTitle();
    clearInterval(this.clock);
    this.pc?.getSenders().forEach(s => s.track?.stop());
    this.pc?.close();
    this.pc = undefined;
    this.local?.getTracks().forEach(t => t.stop());
    this.local = undefined;
    if (this.remoteAudio) this.remoteAudio.srcObject = null;
    this.pendingOffer = undefined;
    const callId = this.state().callId;
    this.patch({ phase: 'ended', endText, muted: false });
    setTimeout(() => { if (this.state().callId === callId && this.state().phase === 'ended') this.state.set(IDLE); }, 3000);
  }

  private explain(e: unknown): string {
    const name = (e as { name?: string })?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'Allow microphone access in the browser to make calls.';
    if (name === 'NotFoundError') return 'No microphone found on this device.';
    const msg = (e as { message?: string })?.message ?? '';
    // Hub errors arrive as "... HubException: code: message"
    const m = /HubException: [a-z_]+: (.+)$/.exec(msg);
    return m ? m[1] : msg || "The call couldn't be started.";
  }

  private patch(p: Partial<CallState>): void { this.state.update(s => ({ ...s, ...p })); }

  private flashTitle(text: string): void {
    const original = document.title;
    let on = false;
    this.stopTitle();
    this.titleTimer = setInterval(() => { document.title = (on = !on) ? text : original; }, 1000);
    (this as { originalTitle?: string }).originalTitle = original;
  }
  private stopTitle(): void {
    clearInterval(this.titleTimer);
    const original = (this as { originalTitle?: string }).originalTitle;
    if (original) document.title = original;
  }
}

/** Resolves once ICE gathering has finished (or after a short cap), so the SDP carries every candidate. */
function gathered(pc: RTCPeerConnection, ms = 2500): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(resolve => {
    const t = setTimeout(resolve, ms);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); } });
  });
}

/** Ringtone and ringback drawn with Web Audio, so there are no sound files to host. */
class Tone {
  private ctx?: AudioContext;
  private timer?: ReturnType<typeof setInterval>;

  unlock(): void {
    try { this.ctx ??= new AudioContext(); void this.ctx.resume(); } catch { /* no audio */ }
  }

  /** Incoming: two short warbling bursts every 3 seconds. */
  ring(): void { this.loop(3000, () => { this.beep(880, 0, .35); this.beep(660, .4, .35); }); }
  /** Outgoing: the Indian ringback, two 400 ms tones every 2 seconds. */
  ringback(): void { this.loop(2000, () => { this.beep(425, 0, .4, .05); this.beep(425, .6, .4, .05); }); }

  stop(): void { clearInterval(this.timer); this.timer = undefined; }

  private loop(every: number, play: () => void): void {
    this.stop();
    this.unlock();
    play();
    this.timer = setInterval(play, every);
  }

  private beep(freq: number, at: number, length: number, volume = .12): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0, ctx.currentTime + at);
    gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + at + .02);
    gain.gain.linearRampToValueAtTime(0, ctx.currentTime + at + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(ctx.currentTime + at);
    osc.stop(ctx.currentTime + at + length + .05);
  }
}
