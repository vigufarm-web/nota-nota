import { bukaAmplop, kunciAmplop } from "./kunci.js";
import { addFinanceEntry, canAttachReceipt, financeClose, managed } from "./finance.js?v=20261228-nota";
import { createSaveTokenStore } from "./save-token.js?v=20261228-ingat";

const repoApi = "https://api.github.com/repos/vigufarm-web/nota-nota";
const dataUrl = `${repoApi}/contents/nota-data.enc.json`;
const alphabet = /^[a-z0-9_]{2,32}$/;

function bytesFromBase64(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}

function encodeBase64(bytes) {
  let value = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    value += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(value);
}

export async function passwordHash(password, salt = encodeBase64(crypto.getRandomValues(new Uint8Array(16)))) {
  const source = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytesFromBase64(salt), iterations: 600000 }, source, 256);
  return { salt, hash: encodeBase64(new Uint8Array(bits)) };
}

async function github(url, { token = "", method = "GET", body } = {}) {
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(url, { method, headers, body: body && JSON.stringify(body), cache: "no-store", redirect: "error" });
  if (!response.ok) {
    const messages = {
      401: "Token simpan GitHub ditolak atau sudah kedaluwarsa.",
      403: "GitHub membatasi permintaan atau menolak izin. Periksa izin Contents pada token simpan.",
      404: "Data Nota tidak ditemukan atau token simpan tidak memiliki akses ke repositori Nota.",
      409: "Data baru saja diubah dari perangkat lain. Coba simpan lagi.",
      422: "GitHub belum menerima perubahan. Coba simpan lagi.",
    };
    throw Object.assign(new Error(messages[response.status] ?? "GitHub belum dapat memproses data Nota."), { status: response.status });
  }
  return response.json();
}

async function readEnvelope(token) {
  const file = await github(`${dataUrl}?ref=main`, { token });
  const blob = file.encoding === "base64" ? file : await github(`${repoApi}/git/blobs/${file.sha}`, { token });
  return { sha: file.sha, envelope: JSON.parse(new TextDecoder().decode(bytesFromBase64(blob.content))) };
}

export function connectWorkspace() {
  let key = "";
  let member = null;
  let opened = null;
  let onSaveStatus = () => {};
  const saveToken = createSaveTokenStore(() => onSaveStatus(saveToken.state()));
  let onMember = () => {};
  let onData = () => {};
  let onEditors = () => {};
  let pending = Promise.resolve();
  let generation = 0;

  function publish(data) {
    const active = member && data.document.members[member.uid];
    if (!active?.active || active.pin.hash !== member.pin.hash || active.role !== member.role) {
      member = null;
      opened = null;
      key = "";
      saveToken.lock();
      generation++;
      onMember({ denied: true });
      throw new Error("Akses akun berubah. Masuk kembali untuk melanjutkan.");
    }
    opened = data;
    generation++;
    onData(data.document.records, data.document.folder, data.document.financeEntries ?? []);
    if (active.role === "owner") {
      onEditors(Object.entries(data.document.members).filter(([, item]) => item.role === "editor")
        .map(([uid, { name, active }]) => ({ uid, name, active })));
    }
  }

  async function refresh() {
    if (!member) return;
    const before = generation;
    const result = await readEnvelope(saveToken.token());
    if (generation !== before || result.sha === opened.sha) return;
    const document = await bukaAmplop(result.envelope, key);
    if (generation === before) publish({ ...result, document });
  }

  function mutate(change, updatedPassword) {
    const requestedBy = member?.uid;
    const work = pending.then(async () => {
      if (!member || member.uid !== requestedBy) throw new Error("Masuk kembali untuk menyimpan perubahan.");
      if (!saveToken.token()) throw new Error("Pasang token simpan GitHub sebelum mengubah data.");
      for (let attempt = 0; attempt < 3; attempt++) {
        await refresh();
        if (!member || member.uid !== requestedBy) throw new Error("Sesi login sudah berubah.");
        const actor = member;
        const base = opened;
        const document = structuredClone(base.document);
        if (change(document, member) === false) return;
        const envelope = await kunciAmplop(document, key);
        const token = saveToken.token();
        if (member !== actor) throw new Error("Sesi login sudah berubah.");
        if (!token) throw new Error("Mode simpan sudah dinonaktifkan. Pasang token sebelum melanjutkan.");
        try {
          const response = await github(dataUrl, { token, method: "PUT", body: {
            message: "Simpan data Dana Kebun", branch: "main", sha: base.sha,
            content: encodeBase64(new TextEncoder().encode(JSON.stringify(envelope))),
          } });
          if (member === actor) {
            if (updatedPassword) member.pin = updatedPassword;
            publish({ sha: response.content.sha, envelope, document });
          }
          return;
        } catch (error) {
          if (![409, 422].includes(error.status) || attempt === 2) throw error;
        }
      }
    });
    pending = work.catch(() => {});
    return work;
  }

  function findRequest(document, id) {
    const record = document.records.find(item => item.id === id);
    if (!record) throw new Error("Pengajuan tidak ditemukan.");
    return record;
  }

  function requireOwner(actor) {
    if (actor?.role !== "owner") throw new Error("Tindakan ini hanya tersedia untuk admin utama.");
  }

  function receiptDetails(document, record, details) {
    const { name, date, amount } = details;
    const paymentId = typeof details.paymentId === "string" ? details.paymentId : "";
    if (paymentId && (!managed(record) || !(document.financeEntries ?? []).some(entry =>
      entry.type === "pay" && entry.requestId === record.id && entry.id === paymentId))) {
      throw new Error("Pembayaran untuk nota ini sudah berubah. Pilih pembayaran dari pengajuan yang sama.");
    }
    return managed(record) ? { name, date, amount, paymentId } : { name, date, amount };
  }

  async function resolveReceiptFolder(requestId, root, findFolder) {
    let folderId;
    const leaseId = crypto.randomUUID();
    await mutate((document, actor) => {
      const record = findRequest(document, requestId);
      if (document.folder?.url !== root.url || !canAttachReceipt(record, actor)) {
        throw new Error("Folder atau status pengajuan sudah berubah. Buka ulang rincian pengajuan.");
      }
      folderId = record.driveFolder?.rootId === root.id ? record.driveFolder.id : null;
      if (folderId) return false;
      if (record.folderLease?.until > Date.now()) throw new Error("Subfolder sedang disiapkan dari perangkat lain. Coba ulang sebentar lagi.");
      record.folderLease = { id: leaseId, until: Date.now() + 120000 };
    });
    if (folderId) return folderId;
    try {
      folderId = await findFolder();
      await mutate((document, actor) => {
        const record = findRequest(document, requestId);
        if (record.folderLease?.id !== leaseId || document.folder?.url !== root.url || !canAttachReceipt(record, actor)) {
          throw new Error("Subfolder berubah saat disiapkan. Coba unggah kembali.");
        }
        record.driveFolder = { rootId: root.id, id: folderId };
        delete record.folderLease;
      });
      return folderId;
    } catch (error) {
      await mutate(document => {
        const record = findRequest(document, requestId);
        if (record.folderLease?.id !== leaseId) return false;
        delete record.folderLease;
      }).catch(() => {});
      throw error;
    }
  }

  return {
    watchMember(callback) { onMember = callback; onMember(null); },
    watchSaveStatus(callback) { onSaveStatus = callback; },
    watchData(callback) {
      onData = callback;
      if (opened) onData(opened.document.records, opened.document.folder, opened.document.financeEntries ?? []);
      return () => { onData = () => {}; };
    },
    watchEditors(callback) {
      onEditors = callback;
      if (opened) onEditors(Object.entries(opened.document.members).filter(([, item]) => item.role === "editor")
        .map(([uid, { name, active }]) => ({ uid, name, active })));
      return () => { onEditors = () => {}; };
    },
    async signIn(username, password, dataKey) {
      const uid = username.trim().toLowerCase();
      if (!alphabet.test(uid)) throw new Error("Masukkan username yang valid.");
      const result = await readEnvelope("");
      const document = await bukaAmplop(result.envelope, dataKey);
      const profile = Object.hasOwn(document.members, uid) ? document.members[uid] : null;
      if (!profile?.active || (await passwordHash(password, profile.pin.salt)).hash !== profile.pin.hash) {
        throw new Error("Username atau kata sandi salah, atau akses akun belum aktif.");
      }
      if (profile.role === "owner") await saveToken.unlock(uid, password);
      else saveToken.lock();
      member = { ...profile, uid };
      key = dataKey;
      opened = { ...result, document };
      generation++;
      onMember({ uid, name: profile.name, role: profile.role });
    },
    signOut() { member = null; opened = null; key = ""; saveToken.lock(); generation++; onMember(null); },
    refresh, resolveReceiptFolder,
    hasToken: () => Boolean(saveToken.token()),
    saveStatus: () => saveToken.state(),
    async setToken(value, remember = false) {
      requireOwner(member);
      const next = value.trim();
      if (next && !next.startsWith("github_pat_")) throw new Error("Gunakan fine-grained token GitHub untuk repositori Nota.");
      if (!next) { saveToken.clear(); return; }
      const actor = member;
      await readEnvelope(next);
      if (member !== actor) throw new Error("Sesi sudah berubah. Masuk kembali untuk menyiapkan mode simpan.");
      if (remember) await saveToken.remember(next);
      else saveToken.setSession(next);
    },
    rememberToken() {
      requireOwner(member);
      return saveToken.remember();
    },
    clearToken() {
      requireOwner(member);
      saveToken.clear();
    },
    saveDrive: folder => mutate((document, actor) => { requireOwner(actor); document.folder = folder; }),
    setEditorActive: (uid, active) => mutate((document, actor) => {
      requireOwner(actor);
      const target = document.members[uid];
      if (target?.role !== "editor") throw new Error("Akun admin nota tidak ditemukan.");
      target.active = active;
    }),
    async resetEditorPassword(uid) {
      requireOwner(member);
      const actor = member;
      const target = opened.document.members[uid];
      if (target?.role !== "editor") throw new Error("Akun admin nota tidak ditemukan.");
      const password = encodeBase64(crypto.getRandomValues(new Uint8Array(18)))
        .replaceAll("+", "-").replaceAll("/", "_");
      const pin = await passwordHash(password);
      if (member !== actor) throw new Error("Sesi login sudah berubah.");
      try {
        await mutate((document, active) => {
          requireOwner(active);
          const current = document.members[uid];
          if (current?.role !== "editor") throw new Error("Akun admin nota tidak ditemukan.");
          if (current.pin.hash !== target.pin.hash) throw new Error("Sandi akun sudah berubah. Buka ulang pengaturan akun.");
          current.pin = pin;
        });
      } catch (error) {
        // A write can succeed even when its response is lost. Confirm before displaying a password.
        await refresh().catch(() => {});
        if (member !== actor || opened?.document.members[uid]?.pin.hash !== pin.hash) throw error;
      }
      if (member !== actor) throw new Error("Sesi login sudah berubah.");
      return password;
    },
    async changeEditorPassword(currentPassword, newPassword) {
      if (member?.role !== "editor") throw new Error("Masuk sebagai editor untuk mengganti sandi sendiri.");
      if (!saveToken.token()) throw new Error("Minta OJORA mengaktifkan izin simpan di tab ini.");
      if (newPassword.trim().length < 8 || newPassword.length > 128) {
        throw new Error("Gunakan sandi baru sepanjang 8 sampai 128 karakter.");
      }
      if (newPassword === currentPassword) throw new Error("Gunakan sandi baru yang berbeda.");
      const actor = member;
      const dataKey = key;
      const previous = actor.pin;
      if ((await passwordHash(currentPassword, previous.salt)).hash !== previous.hash) {
        throw new Error("Sandi saat ini salah.");
      }
      const pin = await passwordHash(newPassword);
      if (member !== actor) throw new Error("Sesi login sudah berubah.");
      try {
        await mutate((document, active) => {
          if (active !== actor || active.role !== "editor" || active.pin.hash !== previous.hash) {
            throw new Error("Sandi akun sudah berubah. Masuk kembali untuk melanjutkan.");
          }
          document.members[actor.uid].pin = pin;
        }, pin);
      } catch (error) {
        const token = saveToken.token();
        if (member !== actor || !token) throw error;
        const latest = await readEnvelope(token).catch(() => null);
        const document = latest && await bukaAmplop(latest.envelope, dataKey).catch(() => null);
        const profile = document?.members[actor.uid];
        if (member !== actor || !profile?.active || profile.role !== "editor" || profile.pin.hash !== pin.hash) throw error;
        actor.pin = pin;
        publish({ ...latest, document });
      }
      if (member !== actor) throw new Error("Sesi login sudah berubah.");
    },
    addRequest: (data, payment) => mutate((document, actor) => {
      requireOwner(actor);
      if (document.records.some(item => item.id === data.id)) return false;
      document.records.push({ ...data, receipts: [] });
      if (managed(data) && data.kind === "direct") {
        if (!payment) throw new Error("Isi rincian pembayaran nota langsung.");
        addFinanceEntry(document, actor, { ...payment, requestId: data.id, type: "pay" });
      }
    }),
    saveFinance: input => mutate((document, actor) => {
      requireOwner(actor);
      return addFinanceEntry(document, actor, input);
    }),
    setStage: (id, from, stage, today) => mutate((document, actor) => {
      requireOwner(actor);
      const record = findRequest(document, id);
      if (record.stage !== from) throw new Error("Status pengajuan sudah berubah. Buka ulang rincian pengajuan.");
      if (managed(record)) {
        if (record.kind === "direct" || (from === "approved" && stage === "paid")) {
          throw new Error("Gunakan pencatatan pencairan atau pembayaran untuk memperbarui status.");
        }
        if (stage === "closed") financeClose(document, record);
      } else if (stage === "closed" && !record.receipts.length) {
        throw new Error("Tambahkan minimal satu nota sebelum menyelesaikan pengajuan.");
      }
      if (from === "approved" && stage === "paid") record.paidOn = today;
      record.stage = stage;
    }),
    markPetty: id => mutate((document, actor) => {
      requireOwner(actor);
      const record = findRequest(document, id);
      if (record.kind) return false;
      record.kind = "petty";
    }),
    addCashIn: (id, entry) => mutate((document, actor) => {
      requireOwner(actor);
      const record = findRequest(document, id);
      if (record.kind !== "petty" || record.stage !== "paid" || managed(record)) {
        throw new Error("Dana masuk hanya dapat dicatat pada petty cash yang masih terbuka dan sudah dicairkan.");
      }
      record.cashIns ??= [];
      if (record.cashIns.some(item => item.id === entry.id)) return false;
      const total = record.cashIns.reduce((sum, item) => sum + item.amount, record.amount);
      if (!Number.isSafeInteger(entry.amount) || entry.amount <= 0 || entry.amount > 999999999999 ||
          !Number.isSafeInteger(total + entry.amount) || !entry.description ||
          !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) {
        throw new Error("Periksa uraian, tanggal, dan nominal dana masuk.");
      }
      record.cashIns.push({ ...entry, recordedBy: actor.name });
    }),
    addReceipt: (id, requestId, details, rootUrl) => mutate((document, actor) => {
      const record = findRequest(document, requestId);
      if (record.receipts.some(item => item.id === id)) return false;
      if (!canAttachReceipt(record, actor)) throw new Error("Status pengajuan sudah berubah sehingga nota belum dapat dicatat.");
      if (document.folder?.url !== rootUrl) throw new Error("Folder induk berubah saat unggah. Buka ulang rincian pengajuan.");
      const receipt = receiptDetails(document, record, details);
      record.receipts.push({ id, ...receipt, uploadedBy: actor.name, uploaderUid: actor.uid, createdAt: new Date().toISOString() });
    }),
    editReceipt: (requestId, id, details, baseRevision) => mutate((document, actor) => {
      const record = findRequest(document, requestId);
      const item = record.receipts.find(receipt => receipt.id === id);
      if (!item) throw new Error("Nota tidak ditemukan.");
      if ((item.editedAt ?? "") !== baseRevision) throw new Error("Rincian nota sudah diubah. Buka ulang nota untuk melihat data terbaru.");
      const receipt = receiptDetails(document, record, { ...details, paymentId: details.paymentId ?? item.paymentId });
      Object.assign(item, receipt, { editedBy: actor.name, editorUid: actor.uid, editedAt: new Date().toISOString() });
    }),
  };
}
