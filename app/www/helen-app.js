// `window.HelenApp`: what her page finds when it is opened in the app. Its types are in web/src/types/helenapp.d.ts.
(() => {
  const ask = (method, options = {}) => window.Capacitor.nativePromise('Helen', method, options);
  window.HelenApp = {
    phone: window.Capacitor.getPlatform(),
    address: () => ask('address').then(({ address }) => address),
    setAddress: (address) => ask('setAddress', { address }),
    leave: () => ask('forget'),
    forget: () => ask('forget', { address: true }),
    faces: {
      can: () => ask('canFace').then(({ can }) => can),
      add: (challenge, ids) => ask('addFace', { challenge, ids }),
      show: (challenge, ids) => ask('showFace', { challenge, ids }),
    },
    status: () => ask('status'),
    turn: (what, on) => ask('turn', { what, on }),
    setKey: (key) => ask('setKey', { key }),
    watch: (places) => ask('watch', { places }),
    ring: (timers) => ask('ring', { timers }),
    still: (how) => ask('still', how),
    reminders: {
      list: () => ask('remindersList'),
      save: (what) => ask('remindersSave', what),
      complete: (id) => ask('remindersComplete', { id }),
      remove: (id) => ask('remindersDelete', { id }),
    },
    health: {
      summary: () => ask('healthSummary'),
    },
    home: {
      list: () => ask('homeList'),
      set: (id, on) => ask('homeSet', { id, on }),
    },
    cars: () => ask('cars').then(({ cars }) => cars),
    setCar: (id) => ask('setCar', { id }),
    openSettings: () => ask('openSettings'),
    bars: (blue) => window.Capacitor.nativePromise('SystemBars', 'setStyle', { style: blue ? 'DARK' : 'DEFAULT' }),
  };
})();
