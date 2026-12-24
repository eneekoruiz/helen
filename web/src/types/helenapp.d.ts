export {};

declare global {
  interface Window {
    /** Only inside her app for the phone. Who fills it in: `app/www/helen-app.js`. */
    HelenApp?: HelenApp;
  }

  /** What the phone can do and a page cannot. When something cannot be, it fails with a `code`. */
  interface HelenApp {
    phone: 'ios' | 'android';
    /** Leaves nothing of his in the app, which asks for an address again. */
    forget(): Promise<void>;
    /** The phone recognises him and signs, as a browser does with a passkey. All in base64url. */
    faces: {
      can(): Promise<boolean>;
      add(challenge: string, ids: string[]): Promise<{ id: string; key: string; client: string; auth: string }>;
      show(challenge: string, ids: string[]): Promise<{ id: string; client: string; auth: string; signature: string }>;
    };
  }
}
