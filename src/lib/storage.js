// localStorage that can't take the app down. It throws when it is full or blocked, and an app that
// also saves to the cloud should carry on when that happens.
export const safeStorage = {
  getItem: (key) => { try { return localStorage.getItem(key) } catch { return null } },
  full: false, // the last write didn't fit, so this device is only keeping things in memory
  setItem: (key, value) => {
    try { localStorage.setItem(key, value); safeStorage.full = false } catch { safeStorage.full = true }
    return !safeStorage.full
  },
  removeItem: (key) => { try { localStorage.removeItem(key) } catch { /* nothing to do */ } },
}
