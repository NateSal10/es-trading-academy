// localStorage that can't take the app down. It throws when it is full or blocked, and an app that
// also saves to the cloud should carry on when that happens.
export const safeStorage = {
  getItem: (key) => { try { return localStorage.getItem(key) } catch { return null } },
  setItem: (key, value) => { try { localStorage.setItem(key, value); return true } catch { return false } },
  removeItem: (key) => { try { localStorage.removeItem(key) } catch { /* nothing to do */ } },
}
