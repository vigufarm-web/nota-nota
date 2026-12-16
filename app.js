"use strict";

const testMode = new URLSearchParams(location.search).get("uji") === "1";
const recordStorage = testMode ? sessionStorage : localStorage;
const storageKey = "dana-kebun-v1";
const folderStorageKey = "dana-kebun-drive-root";
const stages = {
  submitted: ["Diajukan", [["approved", "Tandai disetujui"], ["rejected", "Tandai ditolak"]]],
  approved: ["Disetujui", [["paid", "Tandai dicairkan"]]],
  paid: ["Dicairkan", [["closed", "Selesaikan pengajuan"]]],
  closed: ["Selesai", [["paid", "Buka kembali"]]],
  rejected: ["Ditolak", [["submitted", "Ajukan kembali"]]],
};
const get = id => document.getElementById(id);
const money = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 });
const dateFormat = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });
const dateParts = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });
const requestDialog = get("request-dialog");
const detailDialog = get("detail-dialog");
const receiptEditDialog = get("receipt-edit-dialog");
const requestForm = get("request-form");
const receiptForm = get("receipt-form");
const receiptEditForm = get("receipt-edit-form");
const settingsForm = get("drive-settings-form");
const configuredFolder = window.danaDriveFolderUrl?.trim();
const drive = window.createDanaDrive(window.danaDriveClientId, {
  apiKey: window.danaDrivePickerKey, projectNumber: window.danaDriveProjectNumber,
});
const driveAvailable = drive.configured && location.protocol !== "file:";
let selectedId = null;
let selectedReceiptId = null;
let receiptFormOpen = false;
let uploading = false;
let storageReadable = true;
let records = readRecords();
let driveRoot = readRoot();

function readRoot() {
  try {
    const saved = JSON.parse(localStorage.getItem(folderStorageKey) ?? "null");
    const url = configuredFolder || saved?.url;
    if (!url) return null;
    const root = window.parseDanaDriveFolder(url);
    return { ...root, name: saved?.url === root.url ? saved.name : null };
  } catch {
    return null;
  }
}

function settingsMessage(text, isError = false) {
  const message = get("drive-settings-message");
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function renderSettings() {
  settingsForm.elements.folder.value = driveRoot?.url ?? configuredFolder ?? "";
  settingsForm.elements.folder.readOnly = Boolean(configuredFolder);
  get("drive-connect").textContent = driveAvailable ? "Hubungkan folder" : "Simpan folder";
  get("drive-settings-status").textContent = driveRoot?.name || (driveRoot ? "Tautan tersimpan" : "Belum dipilih");
}

function readRecords() {
  try {
    const data = JSON.parse(recordStorage.getItem(storageKey) ?? "[]");
    if (!Array.isArray(data)) throw new Error("Format data tidak valid");
    return data;
  } catch {
    storageReadable = false;
    get("notice").textContent = "Data browser gagal dibaca. Perubahan sementara diblokir.";
    return [];
  }
}

function commit(nextRecords) {
  if (!storageReadable) throw new Error("Data browser belum bisa dibaca.");
  try {
    recordStorage.setItem(storageKey, JSON.stringify(nextRecords));
  } catch {
    throw new Error("Data gagal disimpan. Periksa penyimpanan browser.");
  }
  records = nextRecords;
  renderList();
}

function update(id, transform) {
  if (!records.some(r => r.id === id)) throw new Error("Pengajuan tidak ditemukan.");
  commit(records.map(r => r.id === id ? transform(r) : r));
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function badge(stage) {
  return element("span", stages[stage][0], `badge ${stage}`);
}

function renderList() {
  const query = get("search").value.trim().toLocaleLowerCase("id");
  const stage = get("filter").value;
  const paid = records.filter(r => r.stage === "paid" || r.stage === "closed");
  get("pending").textContent = records.filter(r => r.stage === "submitted").length;
  get("paid").textContent = money.format(paid.reduce((total, r) => total + r.amount, 0));
  get("missing").textContent = paid.filter(r => r.receipts.length === 0).length;
  const filtered = records.filter(r => (!stage || stage === r.stage) &&
    [r.code, r.title, r.person, r.unit].some(s => s.toLocaleLowerCase("id").includes(query)));
  const body = get("requests");
  body.replaceChildren();
  for (const r of filtered.slice().sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created)) {
    const line = body.insertRow();
    const first = line.insertCell();
    first.append(element("strong", r.title), element("small", r.code));
    line.insertCell().textContent = dateFormat.format(new Date(r.date + "T00:00:00Z"));
    const personCell = line.insertCell();
    personCell.append(element("span", r.person), element("small", r.unit));
    line.insertCell().textContent = money.format(r.amount);
    line.insertCell().append(badge(r.stage));
    line.insertCell().textContent = r.receipts.length;
    const open = element("button", "Buka");
    open.type = "button";
    open.setAttribute("aria-label", `Buka ${r.title}`);
    open.addEventListener("click", () => showDetails(r.id));
    line.insertCell().append(open);
  }
  get("empty").hidden = Boolean(filtered.length);
  get("empty").textContent = records.length ? "Tidak ada pengajuan yang cocok." : "Belum ada pengajuan.";
}

function detailMessage(text, isError = false) {
  const box = get("detail-message");
  box.textContent = text;
  box.classList.toggle("error", isError);
}

function showDetails(id) {
  if (selectedId !== id || !detailDialog.open) {
    receiptFormOpen = false;
    resetReceiptForm();
    get("upload-progress").hidden = true;
    detailMessage("");
  }
  selectedId = id;
  const request = records.find(r => r.id === id);
  if (!request) return;
  get("detail-title").textContent = request.title;
  get("detail-code").textContent = request.code;
  get("detail-stage").replaceWith(Object.assign(badge(request.stage), { id: "detail-stage" }));
  const facts = get("detail-facts");
  facts.replaceChildren();
  for (const [key, val] of [
    ["Pemohon", request.person], ["Divisi", request.unit],
    ["Tanggal", dateFormat.format(new Date(request.date + "T00:00:00Z"))],
    ["Nominal", money.format(request.amount)],
  ]) {
    const box = document.createElement("div");
    box.append(element("dt", key), element("dd", val));
    facts.append(box);
  }
  get("detail-notes").textContent = request.notes;
  get("detail-notes").hidden = !request.notes;
  const transitions = get("transitions");
  transitions.replaceChildren();
  for (const [next, label] of stages[request.stage][1]) {
    const button = element("button", label);
    button.type = "button";
    button.addEventListener("click", () => {
      if (uploading) return;
      try {
        update(id, r => {
          if (next === "closed" && !r.receipts.length) throw new Error("Tambahkan minimal satu nota sebelum menyelesaikan pengajuan.");
          return { ...r, stage: next };
        });
        showDetails(id);
        detailMessage("Status pengajuan diperbarui.");
      } catch (error) {
        detailMessage(error.message, true);
      }
    });
    transitions.append(button);
  }
  renderReceipts(request);
  if (!detailDialog.open) detailDialog.showModal();
}

function resetReceiptForm() {
  receiptForm.reset();
  receiptForm.elements.date.value = dateParts.format(new Date());
}

function showReceiptEditor(item) {
  selectedReceiptId = item.id;
  receiptEditForm.elements.name.value = item.name;
  receiptEditForm.elements.date.value = item.date ?? "";
  receiptEditForm.elements.amount.value = item.amount ?? "";
  receiptEditForm.querySelector(".message").textContent = "";
  receiptEditDialog.showModal();
}

function renderReceipts(request) {
  const receipts = request.receipts;
  const entered = receipts.filter(item => Number.isSafeInteger(item.amount) && item.amount > 0);
  const spent = entered.reduce((total, item) => total + item.amount, 0);
  const remaining = request.amount - spent;
  get("cash-amount").textContent = money.format(request.amount);
  get("cash-spent").textContent = money.format(spent);
  get("cash-balance-label").textContent = remaining < 0 ? "Melebihi dana" : "Sisa dana";
  get("cash-balance").textContent = money.format(Math.abs(remaining));
  get("cash-balance-box").classList.toggle("over-budget", remaining < 0);
  get("receipt-count").textContent = `${receipts.length} nota`;
  get("receipt-warning").hidden = entered.length === receipts.length;
  get("receipt-warning").textContent = `${receipts.length - entered.length} nota lama belum memiliki nominal.`;
  get("receipt-empty").hidden = Boolean(receipts.length);
  const list = get("receipt-list");
  list.replaceChildren();
  for (const item of receipts) {
    const li = document.createElement("li");
    const info = document.createElement("div");
    const link = element("a", item.name);
    if (/^[a-zA-Z0-9_-]+$/.test(item.id)) {
      const url = new URL(`https://drive.google.com/file/d/${item.id}/view`);
      const resourceKey = item.url ? new URL(item.url).searchParams.get("resourcekey") : null;
      if (resourceKey) url.searchParams.set("resourcekey", resourceKey);
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    info.append(link);
    if (item.date) info.append(element("small", dateFormat.format(new Date(item.date + "T00:00:00Z"))));
    const amount = element("strong", item.amount ? money.format(item.amount) : "Nominal kosong");
    const edit = element("button", "Ubah");
    edit.type = "button";
    edit.setAttribute("aria-label", `Ubah rincian ${item.name}`);
    edit.addEventListener("click", () => { if (!uploading) showReceiptEditor(item); });
    li.append(info, amount, edit);
    list.append(li);
  }
  const acceptsNotes = request.stage !== "closed" && request.stage !== "rejected";
  receiptForm.hidden = !acceptsNotes || !receiptFormOpen;
  const toggle = get("toggle-receipt-form");
  toggle.hidden = !acceptsNotes;
  toggle.disabled = uploading;
  toggle.textContent = receiptFormOpen ? "Tutup form nota" : "＋ Tambah nota";
  toggle.setAttribute("aria-expanded", String(acceptsNotes && receiptFormOpen));
  get("drive-upload").disabled = uploading || !driveAvailable || !driveRoot;
  const driveInfo = get("drive-info");
  driveInfo.hidden = receiptForm.hidden || (driveAvailable && Boolean(driveRoot));
  if (!driveRoot) driveInfo.textContent = "Simpan satu tautan folder induk melalui pengaturan Google Drive.";
  else if (!drive.configured) driveInfo.textContent = "Tautan tersimpan. Unggah aktif setelah ID klien Google dikonfigurasi.";
  else driveInfo.textContent = "Buka aplikasi dari alamat HTTPS atau localhost yang terdaftar untuk mengunggah.";
}

function receiptValues(form) {
  const inputs = new FormData(form);
  const name = String(inputs.get("name") ?? "").trim();
  const date = String(inputs.get("date") ?? "");
  const amount = Number(inputs.get("amount"));
  if (!name) throw new Error("Isi uraian nota.");
  if (!date) throw new Error("Isi tanggal nota.");
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999999999999) {
    throw new Error("Masukkan nominal nota dalam rupiah utuh di atas nol.");
  }
  return { name, date, amount };
}

for (const dialog of [requestDialog, detailDialog, receiptEditDialog]) {
  dialog.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => {
    if (!uploading) dialog.close();
  }));
  dialog.addEventListener("cancel", event => { if (uploading) event.preventDefault(); });
}

for (const [key, [label]] of Object.entries(stages)) {
  get("filter").add(new Option(label, key));
}
get("search").addEventListener("input", renderList);
get("filter").addEventListener("change", renderList);
settingsForm.addEventListener("submit", async event => {
  event.preventDefault();
  const button = get("drive-connect");
  try {
    const root = window.parseDanaDriveFolder(settingsForm.elements.folder.value);
    button.disabled = true;
    let name = null;
    if (driveAvailable) {
      settingsMessage("Memeriksa akses folder induk.");
      name = (await drive.connect(root)).name;
    }
    localStorage.setItem(folderStorageKey, JSON.stringify({ url: root.url, name }));
    driveRoot = { ...root, name };
    renderSettings();
    settingsMessage(name ? "Folder induk terhubung. Subfolder akan dibuat saat unggah nota." :
      "Tautan folder induk tersimpan. Unggah aktif setelah Google Drive dikonfigurasi.");
  } catch (error) {
    settingsMessage(error.message, true);
  } finally {
    button.disabled = false;
  }
});
get("toggle-receipt-form").addEventListener("click", () => {
  if (uploading) return;
  receiptFormOpen = !receiptFormOpen;
  showDetails(selectedId);
  if (receiptFormOpen) receiptForm.elements.name.focus();
});

get("new-request").addEventListener("click", () => {
  requestForm.reset();
  requestForm.elements.date.value = dateParts.format(new Date());
  requestForm.querySelector(".message").textContent = "";
  requestDialog.showModal();
});

requestForm.addEventListener("submit", event => {
  event.preventDefault();
  const { title, person, unit, date, amount, notes } = Object.fromEntries(new FormData(requestForm));
  const errorBox = requestForm.querySelector(".message");
  if (![title, person, unit].every(s => s.trim())) {
    errorBox.textContent = "Isi keperluan, pemohon, dan divisi.";
    return;
  }
  if (!Number.isSafeInteger(Number(amount)) || Number(amount) <= 0) {
    errorBox.textContent = "Masukkan nominal rupiah utuh di atas nol.";
    return;
  }
  const id = self.crypto.randomUUID();
  const monthCode = date.slice(0, 7).replace("-", "");
  const code = `PD-${monthCode}-${id.slice(0, 8).toUpperCase()}`;
  try {
    commit([...records, {
      id, code, title: title.trim(), person: person.trim(), unit: unit.trim(), date,
      amount: Number(amount), notes: notes.trim(), stage: "submitted", receipts: [], created: Date.now(),
    }]);
    requestDialog.close();
    get("notice").textContent = `Pengajuan ${code} tersimpan.`;
    showDetails(id);
  } catch (error) {
    errorBox.textContent = error.message;
  }
});

receiptEditForm.addEventListener("submit", event => {
  event.preventDefault();
  try {
    const details = receiptValues(receiptEditForm);
    update(selectedId, r => ({
      ...r,
      receipts: r.receipts.map(item => item.id === selectedReceiptId ? { ...item, ...details } : item),
    }));
    receiptEditDialog.close();
    showDetails(selectedId);
    detailMessage("Rincian nota diperbarui.");
  } catch (error) {
    receiptEditForm.querySelector(".message").textContent = error.message;
  }
});

receiptForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (uploading || !driveAvailable || !driveRoot || !storageReadable) return;
  const request = records.find(r => r.id === selectedId);
  if (!request || request.stage === "closed" || request.stage === "rejected") return;
  const file = get("drive-file").files[0];
  const root = driveRoot;
  const progress = get("upload-progress");
  try {
    const details = receiptValues(receiptForm);
    if (!file) throw new Error("Pilih file nota.");
    uploading = true;
    get("receipt-fields").disabled = true;
    get("toggle-receipt-form").disabled = true;
    progress.value = 0;
    progress.hidden = false;
    detailMessage("Menyiapkan unggahan Google Drive.");
    const saved = await drive.upload(root, request, file, fraction => { progress.value = fraction; });
    update(request.id, r => {
      if (r.receipts.some(item => item.id === saved.id)) return r;
      return { ...r, receipts: [...r.receipts, { id: saved.id, ...details }] };
    });
    drive.clearUpload(root, request, file);
    resetReceiptForm();
    detailMessage("Nota tersimpan di Google Drive. Anda bisa menambahkan nota berikutnya.");
  } catch (error) {
    detailMessage(error.message, true);
  } finally {
    uploading = false;
    get("receipt-fields").disabled = false;
    progress.hidden = true;
    showDetails(request.id);
  }
});

window.addEventListener("storage", event => {
  if (event.key === folderStorageKey) {
    driveRoot = readRoot();
    renderSettings();
  } else if (event.key === storageKey && event.storageArea === recordStorage) {
    records = readRecords();
    renderList();
  } else return;
  if (!uploading && detailDialog.open && records.some(r => r.id === selectedId)) showDetails(selectedId);
});
if (testMode) document.querySelector(".top .local").textContent = "Mode uji. Pengajuan dihapus saat tab ditutup.";
renderSettings();
renderList();
