export {};

declare global {
  interface Window {
    /** Only inside her app for the phone. Who fills it in: `app/www/helen-app.js`. */
    HelenApp?: HelenApp;
  }

  /** `part`: only while the app is open. `ask`: he has not been asked yet. */
  type HelenAppSwitch = { on: boolean; allowed: 'yes' | 'part' | 'no' | 'ask' };
  /** Only what this phone can do: what is missing, it cannot. */
  interface HelenAppStatus {
    /** It has a key of its own for her server. */
    key: boolean;
    /** What has not got there yet for lack of connection. */
    waiting: number;
    places: HelenAppSwitch;
    steps?: HelenAppSwitch;
    /** `id`: which of his Bluetooth devices is the car. */
    car?: HelenAppSwitch & { id?: string };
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
    status(): Promise<HelenAppStatus>;
    /** Asks him for the permission if it is missing. */
    turn(what: 'places' | 'steps' | 'car', on: boolean): Promise<HelenAppStatus>;
    /** One of /api/devices. The app keeps it where a page cannot read it. */
    setKey(key: string): Promise<void>;
    /** The places it says when he gets to. */
    watch(places: Array<{ id: string; name: string; lat: number; lon: number; radius: number }>): Promise<void>;
    /** Android: the Bluetooth devices he has linked. */
    cars(): Promise<Array<{ id: string; name: string }>>;
    setCar(id: string): Promise<HelenAppStatus>;
    /** The page of the app in the settings of the phone. */
    openSettings(): Promise<void>;
  }
}
