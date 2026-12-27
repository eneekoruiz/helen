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
    /** The id of its own key for her server. Empty when it has none, or it no longer works. */
    key: string;
    /** What has not got there yet for lack of connection. */
    waiting: number;
    places: HelenAppSwitch;
    steps?: HelenAppSwitch;
    /** iPhone: they ring with the app closed. */
    timers?: HelenAppSwitch;
    /** iPhone: «pregúntale a Helen». */
    siri?: HelenAppSwitch;
    /** Android. `id`: which of his Bluetooth devices is the car. */
    car?: HelenAppSwitch & { id?: string };
    /** iPhone: his Apple Reminders. `part` is write-only: she can add, not read. */
    reminders?: HelenAppSwitch;
    /** iPhone: Health, read only. `yes` only means he has been asked; iOS never says what he granted. */
    health?: HelenAppSwitch;
    /** iPhone: HomeKit. `yes` only means he has been asked; refused looks like no houses. */
    home?: HelenAppSwitch;
  }

  /** One of his Apple lists. */
  interface HelenReminderList { id: string; title: string; source: string; writable: boolean; isDefault: boolean }
  /** A pending Apple reminder. `due`: milliseconds. `priority`: 0 none, 1 high, 5 medium, 9 low. */
  interface HelenReminder {
    id: string; title: string; listId: string; list: string; priority: number; completed: boolean;
    notes?: string; due?: number; allDay?: boolean;
  }
  /** What Health gave her. What he did not share is missing, not zero. Times in milliseconds. */
  interface HelenHealthSummary {
    at: number;
    stepsToday?: number;
    /** Today and the six days before. */
    steps7d?: number;
    /** Hours asleep since yesterday at noon. */
    sleepHours?: number;
    heartRate?: { bpm: number; at: number };
    weight?: { kg: number; at: number };
  }
  interface HelenHomeService {
    id: string; name: string; type: string;
    /** Present only where the service can be switched. `power` is the last value HomeKit knows. */
    canSwitch?: boolean; power?: boolean;
  }
  interface HelenHomeAccessory {
    id: string; name: string; room: string;
    /** Whether it answers right now; off his network it does not. */
    reachable: boolean;
    /** The first switchable service, lifted up: what «enciende la luz» means. */
    canSwitch: boolean; power?: boolean;
    services: HelenHomeService[];
  }
  interface HelenHome { id: string; name: string; primary: boolean; accessories: HelenHomeAccessory[] }

  /** What the phone can do and a page cannot. When something cannot be, it fails with a `code`. The page is newer than the app: whatever is added from now on may not be there. */
  interface HelenApp {
    phone: 'ios' | 'android';
    /** Nothing of his is left in the app. */
    leave(): Promise<void>;
    /** Nor the address: it asks for one again. */
    forget(): Promise<void>;
    /** The phone recognises him and signs, as a browser does with a passkey. All in base64url. */
    faces: {
      can(): Promise<boolean>;
      add(challenge: string, ids: string[]): Promise<{ id: string; key: string; client: string; auth: string }>;
      show(challenge: string, ids: string[]): Promise<{ id: string; client: string; auth: string; signature: string }>;
    };
    status(): Promise<HelenAppStatus>;
    /** Asks him for the permission if it is missing. */
    turn(what: 'places' | 'steps' | 'timers' | 'siri' | 'car' | 'reminders' | 'health' | 'home', on: boolean): Promise<HelenAppStatus>;
    /** One of /api/devices. The app keeps it where a page cannot read it. */
    setKey(key: string): Promise<void>;
    /** The places it says when he gets to. */
    watch(places: Array<{ id: string; name: string; lat: number; lon: number; radius: number }>): Promise<void>;
    /** iPhone: the timers there are now, in place of the ones there were. `at`: milliseconds. */
    ring(timers: Array<{ id: string; label: string; at: number }>): Promise<void>;
    /** iPhone, newer apps only: his Apple Reminders. Fails with code `off` or `denied`. */
    reminders?: {
      list(): Promise<{ lists: HelenReminderList[]; reminders: HelenReminder[] }>;
      /** `due`: milliseconds. With an hour it also rings at that hour. */
      create(what: { title: string; listId?: string; due?: number; allDay?: boolean; notes?: string }): Promise<HelenReminder>;
      complete(id: string): Promise<HelenReminder>;
      remove(id: string): Promise<{ id: string; deleted: boolean }>;
    };
    /** iPhone, newer apps only: Health, read only, never written. */
    health?: {
      summary(): Promise<HelenHealthSummary>;
    };
    /** iPhone, newer apps only: HomeKit. Only answers on his network or through a home hub. */
    home?: {
      list(): Promise<{ homes: HelenHome[] }>;
      set(id: string, on: boolean): Promise<{ id: string; name: string; power: boolean }>;
    };
    /** Android: the Bluetooth devices he has linked. */
    cars(): Promise<Array<{ id: string; name: string }>>;
    setCar(id: string): Promise<HelenAppStatus>;
    /** The page of the app in the settings of the phone. */
    openSettings(): Promise<void>;
    /** The hour and the battery: white over her blue, and like the rest of the phone over paper. */
    bars(blue: boolean): Promise<void>;
  }
}
