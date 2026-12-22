/**
 * What the phone app can do that a browser can't. The web build never sets this; the mobile project (../mobile) sets it before the app
 * starts, so the web project needs no mobile packages.
 */
export interface NativeApp {
  platform: 'android' | 'ios';
  deviceName: string;
  version: string;
  /** The refresh token, kept in the phone's secure storage. */
  readToken(): Promise<string | null>;
  saveToken(token: string | null): Promise<void>;
  /** Opens the phone's print screen, which also saves as PDF. */
  print(title: string, html: string): Promise<void>;
  shareFile(name: string, text: string): Promise<void>;
  /** Returns the text of the QR, or null if the person closed the scanner. */
  scanQr(): Promise<string | null>;
  /** Asks for notification permission and reports the push token now and whenever it changes. */
  startPush(onToken: (token: string) => void): Promise<void>;
}

let app: NativeApp | null = null;
export function setNative(n: NativeApp): void { app = n; }
export function native(): NativeApp | null { return app; }
