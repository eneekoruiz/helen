// `HELEN_URL`: where his Helen lives, for whoever builds the app for himself. Without it, the app asks the first time.
const url = process.env.HELEN_URL?.trim();

module.exports = {
  appId: 'app.helen.asistente',
  appName: 'Helen',
  webDir: 'www',
  // Her server knows by this that it is the app (`web/src/server/access.ts`).
  appendUserAgent: 'HelenApp/1.0',
  backgroundColor: '#2340c7',
  // What goes to the phone carries his key and his places: none of it goes to a log.
  loggingBehavior: 'none',
  // Any other address opens outside, in the browser. The page that comes in the app is for when there is none, or she cannot be reached.
  server: { ...(url ? { url } : {}), errorPath: 'index.html' },
  plugins: {
    // Her page only talks to her server, and in here too.
    CapacitorHttp: { disabled: true },
    CapacitorCookies: { disabled: true },
    // The hour and the battery in white, over her blue. Her page changes it where there is paper (`bars`).
    SystemBars: { style: 'DARK' },
  },
};
