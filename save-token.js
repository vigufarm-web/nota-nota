const sessionKey = "dana-kebun-nota-save-token";
const prefix = "dana-kebun-token-perangkat-v1:";
const utf8 = new TextEncoder();
const decode = new TextDecoder();
const encode64 = bytes => btoa(String.fromCharCode(...bytes));
const decode64 = value => Uint8Array.from(atob(value), character => character.charCodeAt(0));

async function deviceKey(password, salt) {
  const base = await crypto.subtle.importKey("raw", utf8.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 600000 },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export function createSaveTokenStore(onChange) {
  let sessionToken = "";
  let deviceToken = "";
  let owner = null;
  let generation = 0;
  try { sessionToken = sessionStorage.getItem(sessionKey) ?? ""; }
  catch { /* A token entered in this tab can still be kept in memory. */ }

  function session(value) {
    sessionToken = value;
    try {
      if (value) sessionStorage.setItem(sessionKey, value);
      else sessionStorage.removeItem(sessionKey);
    } catch { /* The tab can use the in-memory token. */ }
  }
  function lock() {
    generation++;
    owner = null;
    deviceToken = "";
  }
  function rememberedValue(id) {
    try { return localStorage.getItem(id); }
    catch { return null; }
  }
  function token() { return sessionToken || deviceToken; }

  window.addEventListener("storage", event => {
    if (event.storageArea !== localStorage || !owner || (event.key !== owner.id && event.key !== null)) return;
    const saved = rememberedValue(owner.id);
    if (saved === owner.saved) return;
    owner.saved = saved;
    if (deviceToken && sessionToken === deviceToken) session("");
    deviceToken = "";
    onChange();
  });

  return {
    token, lock,
    state: () => ({
      mode: sessionToken ? "tab" : deviceToken ? "device" : "",
      stored: Boolean(owner?.saved),
    }),
    async unlock(uid, password) {
      lock();
      const attempt = generation;
      const id = prefix + uid;
      const saved = rememberedValue(id);
      let parsed;
      try { parsed = saved && JSON.parse(saved); }
      catch { /* A damaged saved value can be replaced or removed by the owner. */ }
      let salt = crypto.getRandomValues(new Uint8Array(16));
      try {
        const storedSalt = parsed?.v === 1 ? decode64(parsed.salt) : null;
        if (storedSalt?.length === 16) salt = storedSalt;
      } catch { /* Use a fresh salt when the saved value is invalid. */ }
      const secretKey = await deviceKey(password, salt);
      let opened = "";
      if (parsed?.v === 1) {
        try {
          const plain = await crypto.subtle.decrypt({
            name: "AES-GCM", iv: decode64(parsed.iv), additionalData: utf8.encode(id),
          }, secretKey, decode64(parsed.data));
          const candidate = decode.decode(plain);
          if (candidate.startsWith("github_pat_")) opened = candidate;
        } catch { /* A password change or damaged copy requires a replacement token. */ }
      }
      if (generation !== attempt) return;
      const current = rememberedValue(id);
      owner = { id, saved: current, salt, secretKey };
      deviceToken = current === saved ? opened : "";
    },
    setSession(value) {
      session(value);
      onChange();
    },
    async remember(value = token()) {
      if (!owner) throw new Error("Masuk sebagai admin utama untuk mengingat token.");
      if (!value) throw new Error("Pasang token simpan sebelum mengingatnya.");
      const current = owner;
      const previous = current.saved;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt({
        name: "AES-GCM", iv, additionalData: utf8.encode(current.id),
      }, current.secretKey, utf8.encode(value));
      if (owner !== current) throw new Error("Sesi sudah berubah. Masuk kembali untuk mengingat token.");
      if (rememberedValue(current.id) !== previous) throw new Error("Token perangkat baru saja berubah. Coba lagi.");
      const saved = JSON.stringify({ v: 1, salt: encode64(current.salt), iv: encode64(iv), data: encode64(new Uint8Array(sealed)) });
      try { localStorage.setItem(current.id, saved); }
      catch { throw new Error("Browser ini tidak mengizinkan penyimpanan token perangkat."); }
      current.saved = saved;
      deviceToken = value;
      session("");
      onChange();
    },
    clear() {
      if (owner) {
        try { localStorage.removeItem(owner.id); }
        catch { if (owner.saved) throw new Error("Token tersimpan belum dapat dihapus di browser ini."); }
        owner.saved = null;
      }
      deviceToken = "";
      session("");
      onChange();
    },
  };
}
