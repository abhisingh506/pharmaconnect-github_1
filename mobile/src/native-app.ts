import { FirebaseMessaging, Importance } from '@capacitor-firebase/messaging';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { CapacitorBarcodeScanner, CapacitorBarcodeScannerTypeHint } from '@capacitor/barcode-scanner';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { NativeApp } from '../web/src/app/core/native';

/** android/app/src/main/java/in/pharmaconnect/app/PharmaPlugin.java */
export interface PharmaPlugin {
  print(options: { title: string; html: string }): Promise<void>;
  /** The Play Store referrer, once: later calls give an empty string. */
  installReferrer(): Promise<{ referrer: string }>;
  info(): Promise<{ device: string; version: string; pushReady: boolean }>;
}
export const Pharma = registerPlugin<PharmaPlugin>('Pharma');

const TOKEN = 'refresh-token';

export async function createNativeApp(): Promise<NativeApp> {
  const info = await Pharma.info();
  let pushStarted = false;
  return {
    platform: Capacitor.getPlatform() === 'ios' ? 'ios' : 'android',
    deviceName: info.device,
    version: info.version,

    async readToken() {
      // After a phone transfer the stored value can no longer be decrypted: sign in again rather than fail to open.
      try { const t = await SecureStorage.get(TOKEN); return typeof t === 'string' ? t : null; } catch { return null; }
    },
    async saveToken(token) {
      if (token) await SecureStorage.set(TOKEN, token);
      else await SecureStorage.remove(TOKEN).catch(() => false);
    },

    print: (title, html) => Pharma.print({ title, html }),

    async shareFile(name, text) {
      const safe = name.replace(/[^\p{L}\p{N}._ -]/gu, '');
      const { uri } = await Filesystem.writeFile({ path: safe, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
      await Share.share({ title: safe, files: [uri] });
    },

    async scanQr() {
      try {
        const r = await CapacitorBarcodeScanner.scanBarcode({ hint: CapacitorBarcodeScannerTypeHint.QR_CODE, scanInstructions: "Point at the PharmaConnect QR on the bill" });
        return r.ScanResult || null;
      } catch (e) {
        if ((e as { code?: string }).code === 'OS-PLUG-BARC-0006') return null; // closed by the person
        throw e;
      }
    },

    async startPush(onToken) {
      if (!info.pushReady || pushStarted) return; // google-services.json isn't in this build
      pushStarted = true;
      try {
        await FirebaseMessaging.addListener('tokenReceived', e => onToken(e.token));
        // Same name as the channel the API sends to.
        await FirebaseMessaging.createChannel({ id: 'messages', name: 'Messages, orders and bills', importance: Importance.High });
        if ((await FirebaseMessaging.requestPermissions()).receive !== 'granted') return;
        onToken((await FirebaseMessaging.getToken()).token);
      } catch { pushStarted = false; /* no Play services: chats still update while the app is open */ }
    },
  };
}
