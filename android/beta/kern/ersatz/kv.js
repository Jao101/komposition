// Grosser Speicher (Offline-Stand): eine Datei je Schlüssel statt IndexedDB
export const kvGet = async (k) => { const s = __host.kget(k); try { return s ? JSON.parse(s) : null; } catch { return null; } };
export const kvSet = async (k, v) => { try { return __host.kset(k, JSON.stringify(v)); } catch { return false; } };
export const kvDel = async (k) => __host.kset(k, "");
