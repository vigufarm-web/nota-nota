"use strict";

import { canAttachReceipt, financeKinds, managed } from "./finance.js?v=20261228-nota";
import { createFinanceUi } from "./finance-ui.js";

const folderStorageKey = "dana-kebun-drive-root";
const missingReceiptFilter = "missing-receipts";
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
const cashInDialog = get("cash-in-dialog");
const editorPasswordDialog = get("editor-password-dialog");
const editorPasswordForm = get("editor-password-form");
const changePasswordDialog = get("change-password-dialog");
const changePasswordForm = get("change-password-form");
const requestForm = get("request-form");
const receiptForm = get("receipt-form");
const receiptEditForm = get("receipt-edit-form");
const cashInForm = get("cash-in-form");
const settingsForm = get("drive-settings-form");
const signInForm = get("sign-in-form");
const saveSettingsForm = get("save-settings-form");
const configuredFolder = window.danaDriveFolderUrl?.trim();
const drive = window.createDanaDrive(window.danaDriveClientId, {
  apiKey: window.danaDrivePickerKey, projectNumber: window.danaDriveProjectNumber,
});
const driveAvailable = drive.configured && location.protocol !== "file:";
let selectedId = null;
let selectedReceiptId = null;
let selectedReceiptRevision = "";
let receiptFormOpen = false;
let uploading = false;
let records = [];
let driveRoot = null;
let account = null;
let workspace = null;
let dataReady = false;
let stopData = () => {};
let stopEditors = () => {};
let requestDraftId = null;
let resetEditor = null;
const today = () => dateParts.format(new Date());
const finance = createFinanceUi({
  service: () => workspace,
  canChange: () => account?.role === "owner" && dataReady && workspace.hasToken() && !uploading,
  currency: money, dates: dateFormat, today,
  message: text => { get("notice").textContent = text; }, detailMessage,
});

function localDriveLink() {
  try {
    const saved = JSON.parse(localStorage.getItem(folderStorageKey) ?? "null");
    return configuredFolder || saved?.url || "";
  } catch {
    return configuredFolder || "";
  }
}

function settingsMessage(text, isError = false) {
  const message = get("drive-settings-message");
  message.textContent = text;
  message.classList.toggle("error", isError);
}

function renderSettings() {
  if (account?.role !== "owner") return;
  settingsForm.elements.folder.value = driveRoot?.url ?? localDriveLink();
  get("drive-connect").disabled = !dataReady || !driveAvailable;
  get("drive-connect").textContent = "Hubungkan folder";
  const status = get("drive-settings-status");
  status.textContent = driveRoot?.name || (driveRoot ? "Tautan tersimpan" : "Belum dipilih");
  status.classList.toggle("is-ready", Boolean(driveRoot));
}

function renderSaveStatus() {
  const { mode, stored } = workspace.saveStatus();
  const canSave = Boolean(mode);
  const status = get("save-status");
  status.textContent = mode === "device" ? "Token diingat di browser" : canSave ? "Token terpasang" :
    stored ? "Token tersimpan perlu dipasang ulang" : "Perlu token untuk menyimpan";
  status.classList.toggle("is-ready", canSave);
  get("remember-current-token").hidden = account?.role !== "owner" || mode !== "tab";
  get("forget-token").hidden = account?.role !== "owner" || !(stored || canSave);
  get("new-request").disabled = !dataReady || !canSave;
  get("editor-save-notice").hidden = account?.role !== "editor" || canSave;
  get("owner-save-notice").hidden = account?.role !== "owner" || canSave;
  for (const button of get("admin-list").querySelectorAll("button")) button.disabled = !canSave;
  finance.render(account?.role === "owner");
}

function renderEditorAccess(editors) {
  const list = get("admin-list");
  list.replaceChildren();
  for (const editor of editors) {
    const row = document.createElement("li");
    const toggle = element("button", editor.active ? "Nonaktifkan" : "Aktifkan");
    const reset = element("button", "Reset sandi");
    toggle.type = "button";
    reset.type = "button";
    toggle.disabled = reset.disabled = !workspace.hasToken();
    toggle.setAttribute("aria-label", `${toggle.textContent} ${editor.name}`);
    reset.setAttribute("aria-label", `Reset sandi ${editor.name}`);
    reset.addEventListener("click", () => {
      resetEditor = editor;
      get("editor-password-account").textContent = `${editor.name} · ${editor.uid}`;
      get("editor-password-value").value = "";
      get("editor-password-result").hidden = true;
      get("editor-password-copy").hidden = true;
      get("editor-password-explanation").hidden = false;
      get("editor-password-message").textContent = "";
      get("editor-password-message").classList.remove("error");
      get("editor-password-close").textContent = "Batal";
      editorPasswordForm.querySelector('button[type="submit"]').hidden = false;
      editorPasswordDialog.showModal();
    });
    toggle.addEventListener("click", async () => {
      toggle.disabled = true;
      try {
        await workspace.setEditorActive(editor.uid, !editor.active);
        get("admin-settings-message").textContent = `Akses ${editor.name} diperbarui.`;
      } catch (error) {
        get("admin-settings-message").textContent = workspaceError(error);
        toggle.disabled = false;
      }
    });
    const identity = element("div");
    identity.append(element("strong", editor.name), element("small", `${editor.uid} · ${editor.active ? "Aktif" : "Nonaktif"}`));
    const actions = element("div", "", "receipt-actions");
    actions.append(reset, toggle);
    row.append(identity, actions);
    list.append(row);
  }
}

function workspaceError(error) {
  if (error instanceof TypeError) return "Koneksi belum dapat diproses. Periksa jaringan dan coba lagi.";
  if (account?.role === "editor" && [401, 403, 404].includes(error.status)) {
    return "Akses penyimpanan belum tersedia. Hubungi OJORA.";
  }
  return error.message;
}

function showSignInMessage(message, isError = false) {
  const box = get("sign-in-message");
  box.textContent = message;
  box.classList.toggle("error", isError);
}

function showAccount(member) {
  if (member?.uid && account?.uid === member.uid && account.role === member.role) return;
  stopData();
  stopEditors();
  for (const dialog of [requestDialog, detailDialog, receiptEditDialog, cashInDialog, editorPasswordDialog, changePasswordDialog]) dialog.close();
  get("editor-password-value").value = "";
  changePasswordForm.reset();
  finance.close();
  finance.setData([], []);
  records = [];
  driveRoot = null;
  dataReady = false;
  account = member?.uid ? member : null;
  get("sign-in").hidden = Boolean(account);
  get("workspace").hidden = !account;
  get("account-bar").hidden = !account;
  get("account-name").textContent = account?.name ?? "";
  get("account-role").textContent = account ? (account.role === "owner" ? "Admin utama" : "Editor nota") : "";
  get("change-password").hidden = account?.role !== "editor";
  get("new-request").hidden = account?.role !== "owner";
  get("settings-panel").hidden = account?.role !== "owner";
  get("editor-save-notice").hidden = true;
  get("owner-save-notice").hidden = true;
  if (!account) {
    signInForm.querySelector("button").disabled = false;
    showSignInMessage(member?.denied ? "Akun ini belum diberi akses oleh admin utama." : "", Boolean(member?.denied));
    return;
  }
  get("new-request").disabled = true;
  get("notice").textContent = "Memuat pengajuan bersama.";
  renderSettings();
  renderList();
  stopData = workspace.watchData((nextRecords, folder, entries) => {
    const folderChanged = folder?.url !== driveRoot?.url || folder?.name !== driveRoot?.name;
    if (folderChanged) driveRoot = folder ? { ...window.parseDanaDriveFolder(folder.url), name: folder.name } : null;
    records = nextRecords;
    finance.setData(records, entries);
    if (!dataReady) {
      get("notice").textContent = "";
      dataReady = true;
      renderSaveStatus();
      renderSettings();
    } else if (folderChanged) renderSettings();
    renderList();
    if (!uploading && detailDialog.open && records.some(r => r.id === selectedId)) showDetails(selectedId);
  }, error => {
    dataReady = false;
    get("new-request").disabled = true;
    get("download-recap").disabled = true;
    renderSettings();
    get("notice").textContent = workspaceError(error);
  });
  if (account.role === "owner") stopEditors = workspace.watchEditors(renderEditorAccess,
    error => { get("admin-settings-message").textContent = workspaceError(error); });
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

function isDisbursed(request) {
  return request.stage === "paid" || request.stage === "closed";
}

function isMissingReceipt(request) {
  if (managed(request)) {
    const recorded = new Set(request.receipts.map(receipt => receipt.paymentId));
    return finance.state().requests.get(request.id).payments.some(payment => !recorded.has(payment.id));
  }
  return isDisbursed(request) && request.receipts.length === 0;
}

function filteredRequests() {
  const query = get("search").value.trim().toLocaleLowerCase("id");
  const stage = get("filter").value;
  const kind = get("kind-filter").value;
  const matchesFilter = stage === missingReceiptFilter ? isMissingReceipt : request => !stage || stage === request.stage;
  return records.filter(r => matchesFilter(r) && (!kind || (r.kind || "regular") === kind) &&
    [r.code, r.title, r.person, r.unit, r.block ?? ""].some(s => s.toLocaleLowerCase("id").includes(query)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);
}

function renderList() {
  finance.render(account?.role === "owner");
  const paid = records.filter(isDisbursed);
  get("pending").textContent = records.filter(r => r.stage === "submitted").length;
  get("paid").textContent = money.format(paid.reduce((total, r) => total + disbursedTotal(r), 0));
  get("missing").textContent = paid.filter(isMissingReceipt).length;
  const filtered = filteredRequests();
  get("list-count").textContent = dataReady ? `${filtered.length} pengajuan` : "";
  const exportButton = get("download-recap");
  exportButton.disabled = !dataReady || !filtered.length || exportButton.dataset.busy === "true";
  const body = get("requests");
  body.replaceChildren();
  for (const r of filtered) {
    const line = body.insertRow();
    const first = line.insertCell();
    const category = financeKinds[r.kind];
    first.append(element("strong", r.title), element("small", category ? `${r.code} · ${category}` : r.code));
    line.insertCell().textContent = dateFormat.format(new Date(r.date + "T00:00:00Z"));
    const personCell = line.insertCell();
    personCell.append(element("span", r.person), element("small", r.unit));
    line.insertCell().textContent = money.format(r.amount);
    line.insertCell().append(badge(r.stage));
    const receiptCell = line.insertCell();
    if (isMissingReceipt(r)) receiptCell.append(element("span", r.receipts.length ? "Nota belum lengkap" : "Belum ada nota", "badge missing-receipt"));
    else receiptCell.textContent = `${r.receipts.length} nota`;
    const open = element("button", account?.role === "editor" ? "Buka nota" : "Buka");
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

function receiptTotals(request) {
  const entered = request.receipts.filter(item => Number.isSafeInteger(item.amount) && item.amount > 0);
  if (managed(request)) {
    const stats = finance.state().requests.get(request.id);
    return { available: request.amount, spent: stats.paid,
      remaining: request.kind === "contract" ? request.amount - stats.paid : stats.held,
      unpriced: request.receipts.length - entered.length };
  }
  const spent = entered.reduce((total, item) => total + item.amount, 0);
  const available = request.kind === "petty" ? disbursedTotal(request) : request.amount;
  return { available, spent, remaining: available - spent, unpriced: request.receipts.length - entered.length };
}

function disbursedTotal(request) {
  if (managed(request)) return finance.state().requests.get(request.id).allocated;
  if (!isDisbursed(request)) return 0;
  return (request.cashIns ?? []).reduce((total, item) => total + item.amount, request.amount);
}

function cashEntries(request) {
  if (managed(request)) {
    let balance = 0;
    return finance.state().journal.filter(item => item.requestId === request.id &&
      (item.type === "allocate" || item.type === "return" || item.type === "pay" && item.channel === "holder"))
      .map(item => {
        const incoming = item.type === "allocate" ? item.amount : null;
        const outgoing = incoming ? null : item.amount;
        balance += (incoming ?? 0) - (outgoing ?? 0);
        return { ...item, incoming, outgoing, balance, recordedBy: item.actor };
      });
  }
  const entries = [
    ...(request.cashIns ?? []).map(item => ({
      date: item.date, description: item.description, incoming: item.amount, recordedBy: item.recordedBy, createdAt: item.createdAt,
    })),
    ...request.receipts.map(item => ({
      date: item.date, description: item.name,
      outgoing: Number.isSafeInteger(item.amount) && item.amount > 0 ? item.amount : null,
      recordedBy: item.uploadedBy, createdAt: item.createdAt,
    })),
  ];
  entries.sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") ||
    (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
  if (isDisbursed(request)) entries.unshift({
    date: request.paidOn, description: "Pencairan awal", incoming: request.amount,
  });
  let balance = 0;
  return entries.map(item => {
    balance += (item.incoming ?? 0) - (item.outgoing ?? 0);
    return { ...item, balance };
  });
}

function renderPettyLedger(request) {
  const petty = request.kind === "petty" && !managed(request);
  get("petty-ledger").hidden = !petty;
  if (!petty) return;
  get("new-cash-in").hidden = account?.role !== "owner" || request.stage !== "paid";
  get("new-cash-in").disabled = !dataReady || !workspace.hasToken() || uploading;
  const list = get("cash-entries");
  const entries = cashEntries(request);
  get("cash-empty").hidden = Boolean(entries.length);
  list.replaceChildren();
  for (const item of entries) {
    const row = list.insertRow();
    row.insertCell().textContent = item.date ? dateFormat.format(new Date(item.date + "T00:00:00Z")) : "—";
    const label = row.insertCell();
    label.textContent = item.description;
    if (item.recordedBy) label.append(element("small", item.recordedBy));
    row.insertCell().textContent = item.incoming ? money.format(item.incoming) : "—";
    row.insertCell().textContent = item.outgoing ? money.format(item.outgoing) : "—";
    row.insertCell().textContent = money.format(item.balance);
  }
}

function receiptDriveUrl(item) {
  if (!/^[a-zA-Z0-9_-]+$/.test(item.id ?? "")) return "";
  const url = new URL(`https://drive.google.com/file/d/${item.id}/view`);
  if (item.url) {
    try {
      const key = new URL(item.url).searchParams.get("resourcekey");
      if (key) url.searchParams.set("resourcekey", key);
    } catch { /* Older entries may omit a valid Drive URL. */ }
  }
  return url.href;
}

function exportData(request) {
  const totals = receiptTotals(request);
  const missingReceipt = isMissingReceipt(request);
  let receiptStatus = missingReceipt ? "Belum ada nota" : "";
  if (totals.unpriced) receiptStatus = `${totals.unpriced} nota tanpa nominal`;
  return {
    ...request,
    status: stages[request.stage][0],
    disbursed: disbursedTotal(request),
    ...totals, missingReceipt, receiptStatus,
    cashEntries: request.kind === "petty" ? cashEntries(request) : [],
    receipts: request.receipts.map(item => ({ ...item, driveUrl: receiptDriveUrl(item) })),
  };
}

async function exportExcel(button, requests, filename, options, message) {
  if (!account || !dataReady || !requests.length) return;
  button.dataset.busy = "true";
  button.disabled = true;
  try {
    const data = requests.map(exportData);
    const { unduhLaporanExcel } = await import("./laporan-excel.js?v=20261216-kas");
    await unduhLaporanExcel(filename, data, options);
    message("Berkas Excel diunduh.");
  } catch (error) {
    message(workspaceError(error), true);
  } finally {
    delete button.dataset.busy;
    if (button.id === "download-recap") button.disabled = !dataReady || !filteredRequests().length;
    else button.disabled = !dataReady;
  }
}

function showDetails(id) {
  if (selectedId !== id || !detailDialog.open) {
    receiptFormOpen = false;
    resetReceiptForm();
    get("upload-progress").hidden = true;
    detailMessage("");
    get("petty-ledger").querySelector("details").open = false;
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
    ["Blok / lokasi", request.block],
    ["Tanggal", dateFormat.format(new Date(request.date + "T00:00:00Z"))],
    ["Nominal", money.format(request.amount)],
  ]) {
    if (!val) continue;
    const box = document.createElement("div");
    box.append(element("dt", key), element("dd", val));
    facts.append(box);
  }
  get("detail-notes").textContent = request.notes;
  get("detail-notes").hidden = !request.notes;
  const transitions = get("transitions");
  transitions.replaceChildren();
  const transitionsForRequest = stages[request.stage][1].filter(([next]) =>
    !managed(request) || request.kind !== "direct" && !(request.stage === "approved" && next === "paid"));
  for (const [next, label] of account?.role === "owner" ? transitionsForRequest : []) {
    const button = element("button", label);
    button.type = "button";
    button.disabled = !workspace.hasToken();
    button.addEventListener("click", async () => {
      if (uploading || !dataReady) return;
      button.disabled = true;
      try {
        const closingReceipt = next === "closed" ? request.receipts[0]?.id : null;
        if (next === "closed" && !closingReceipt && !managed(request)) {
          throw new Error("Tambahkan minimal satu nota sebelum menyelesaikan pengajuan.");
        }
        await workspace.setStage(id, request.stage, next, dateParts.format(new Date()));
        detailMessage("Status pengajuan diperbarui.");
      } catch (error) {
        detailMessage(workspaceError(error), true);
      } finally {
        button.disabled = false;
      }
    });
    transitions.append(button);
  }
  if (account?.role === "owner" && !request.kind) {
    const button = element("button", "Jadikan petty cash");
    button.type = "button";
    button.disabled = !workspace.hasToken();
    button.addEventListener("click", async () => {
      if (uploading || !dataReady) return;
      button.disabled = true;
      try {
        await workspace.markPetty(id);
        detailMessage("Buku kas petty cash sudah aktif.");
      } catch (error) {
        detailMessage(workspaceError(error), true);
      } finally {
        button.disabled = false;
      }
    });
    transitions.append(button);
  }
  renderPettyLedger(request);
  finance.renderDetail(request, account?.role === "owner");
  renderReceipts(request);
  if (!detailDialog.open) detailDialog.showModal();
}

function resetReceiptForm() {
  receiptForm.reset();
  delete receiptForm.elements.paymentId.dataset.requestId;
  receiptForm.elements.date.value = dateParts.format(new Date());
}

function receiptPayments(request) {
  return managed(request) ? finance.state().requests.get(request.id).payments : [];
}

function setPaymentOptions(select, request, selected) {
  const payments = receiptPayments(request);
  select.replaceChildren(new Option("Belum ditautkan ke pembayaran", ""), ...payments.map(payment =>
    new Option(`${payment.date} · ${payment.description} · ${money.format(payment.amount)}`, payment.id)));
  select.value = payments.some(payment => payment.id === selected) ? selected : "";
  select.disabled = !managed(request);
}

function showReceiptEditor(item) {
  const request = records.find(record => record.id === selectedId);
  if (!request || !workspace.hasToken()) return;
  selectedReceiptId = item.id;
  selectedReceiptRevision = item.editedAt ?? "";
  receiptEditForm.elements.name.value = item.name;
  receiptEditForm.elements.date.value = item.date ?? "";
  receiptEditForm.elements.amount.value = item.amount ?? "";
  get("receipt-edit-payment-row").hidden = !managed(request);
  setPaymentOptions(receiptEditForm.elements.paymentId, request, item.paymentId);
  receiptEditForm.querySelector(".message").textContent = "";
  receiptEditDialog.showModal();
}

function renderReceipts(request) {
  const receipts = request.receipts;
  const payments = receiptPayments(request);
  const hasToken = workspace.hasToken();
  const { available, spent, remaining, unpriced } = receiptTotals(request);
  get("cash-amount-label").textContent = request.kind === "petty" ? "Total kas masuk" : "Dana pengajuan";
  get("cash-amount").textContent = money.format(available);
  get("cash-spent").textContent = money.format(spent);
  get("cash-balance-label").textContent = remaining < 0 ? "Melebihi dana" : "Sisa dana";
  get("cash-balance").textContent = money.format(Math.abs(remaining));
  get("cash-balance-box").classList.toggle("over-budget", remaining < 0);
  get("receipt-count").textContent = `${receipts.length} nota`;
  get("receipt-warning").hidden = unpriced === 0;
  get("receipt-warning").textContent = `${unpriced} nota lama belum memiliki nominal.`;
  get("receipt-empty").hidden = Boolean(receipts.length);
  const list = get("receipt-list");
  list.replaceChildren();
  for (const item of receipts) {
    const li = document.createElement("li");
    const info = document.createElement("div");
    const link = element("a", item.name);
    const url = receiptDriveUrl(item);
    if (url) {
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    info.append(link);
    if (item.date) info.append(element("small", dateFormat.format(new Date(item.date + "T00:00:00Z"))));
    info.append(element("small", item.uploadedBy ? `Diinput oleh ${item.uploadedBy}` : "Admin belum tercatat"));
    if (item.editedBy) info.append(element("small", `Terakhir diubah oleh ${item.editedBy}`));
    if (managed(request)) {
      const payment = payments.find(entry => entry.id === item.paymentId);
      info.append(element("small", payment ? `Pembayaran · ${payment.description}` : "Belum ditautkan ke pembayaran"));
    }
    const amount = element("strong", item.amount ? money.format(item.amount) : "Nominal kosong");
    const edit = element("button", "Ubah");
    edit.type = "button";
    edit.disabled = !hasToken;
    edit.setAttribute("aria-label", `Ubah rincian ${item.name}`);
    edit.addEventListener("click", () => { if (dataReady && !uploading) showReceiptEditor(item); });
    li.append(info, amount, edit);
    list.append(li);
  }
  const paymentSelect = receiptForm.elements.paymentId;
  const paymentValue = paymentSelect.dataset.requestId === request.id ? paymentSelect.value :
    payments.length === 1 ? payments[0].id : "";
  setPaymentOptions(paymentSelect, request, paymentValue);
  paymentSelect.dataset.requestId = request.id;
  get("receipt-payment-row").hidden = !managed(request);
  const acceptsNotes = canAttachReceipt(request, account);
  receiptForm.hidden = !acceptsNotes || !receiptFormOpen;
  const toggle = get("toggle-receipt-form");
  toggle.hidden = !acceptsNotes;
  toggle.disabled = uploading;
  toggle.textContent = receiptFormOpen ? "Tutup form nota" : "＋ Tambah nota";
  toggle.setAttribute("aria-expanded", String(acceptsNotes && receiptFormOpen));
  get("drive-upload").disabled = uploading || !dataReady || !driveAvailable || !driveRoot || !hasToken;
  get("receipt-connect").hidden = !account || !driveAvailable || !driveRoot || !hasToken;
  get("receipt-save-settings").hidden = account?.role !== "owner" || hasToken;
  get("receipt-admin").textContent = account ? `Diinput oleh ${account.name}` : "";
  const driveInfo = get("drive-info");
  driveInfo.hidden = hasToken && (receiptForm.hidden || (driveAvailable && Boolean(driveRoot)));
  if (!hasToken) driveInfo.textContent = account?.role === "editor" ?
    "Minta OJORA mengaktifkan izin simpan di tab ini sebelum menambah atau merevisi nota." :
    "Pasang token melalui Mode simpan sebelum menambah nota.";
  else if (!driveRoot) driveInfo.textContent = "OJORA perlu menetapkan folder induk Google Drive sebelum nota dapat diunggah.";
  else if (!drive.configured) driveInfo.textContent = "Tautan tersimpan. Unggah aktif setelah ID klien Google dikonfigurasi.";
  else if (!driveAvailable) driveInfo.textContent = "Buka aplikasi dari alamat HTTPS atau localhost yang terdaftar untuk mengunggah.";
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

for (const dialog of [requestDialog, detailDialog, receiptEditDialog, cashInDialog]) {
  dialog.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => {
    if (!uploading) dialog.close();
  }));
  dialog.addEventListener("cancel", event => { if (uploading) event.preventDefault(); });
}

get("editor-password-close").addEventListener("click", () => editorPasswordDialog.close());
editorPasswordDialog.addEventListener("cancel", event => {
  if (get("editor-password-close").disabled) event.preventDefault();
});
editorPasswordDialog.addEventListener("close", () => {
  resetEditor = null;
  get("editor-password-value").value = "";
});
editorPasswordForm.addEventListener("submit", async event => {
  event.preventDefault();
  const submit = editorPasswordForm.querySelector('button[type="submit"]');
  if (!resetEditor || submit.disabled || submit.hidden || account?.role !== "owner") return;
  const editor = resetEditor;
  const close = get("editor-password-close");
  const message = get("editor-password-message");
  submit.disabled = close.disabled = true;
  message.classList.remove("error");
  message.textContent = "Menyimpan sandi baru.";
  try {
    const password = await workspace.resetEditorPassword(editor.uid);
    if (!editorPasswordDialog.open || resetEditor !== editor) return;
    get("editor-password-value").value = password;
    get("editor-password-result").hidden = false;
    get("editor-password-copy").hidden = false;
    get("editor-password-explanation").hidden = true;
    submit.hidden = true;
    close.textContent = "Tutup";
    message.textContent = "Sandi baru hanya ditampilkan sampai jendela ini ditutup.";
  } catch (error) {
    message.classList.add("error");
    message.textContent = workspaceError(error);
  } finally {
    submit.disabled = close.disabled = false;
  }
});
get("editor-password-copy").addEventListener("click", async () => {
  const field = get("editor-password-value");
  if (!field.value) return;
  try {
    await navigator.clipboard.writeText(field.value);
    get("editor-password-message").textContent = "Sandi sudah disalin.";
  } catch {
    field.focus();
    field.select();
    get("editor-password-message").textContent = "Salin sandi yang sudah disorot.";
  }
});

get("change-password").addEventListener("click", () => {
  if (account?.role !== "editor") return;
  changePasswordForm.reset();
  const available = workspace.hasToken();
  get("change-password-message").textContent = available ? "" : "Minta OJORA mengaktifkan izin simpan di tab ini.";
  changePasswordForm.querySelector('button[type="submit"]').disabled = !available;
  changePasswordDialog.showModal();
});
get("change-password-close").addEventListener("click", () => changePasswordDialog.close());
changePasswordDialog.addEventListener("cancel", event => {
  if (get("change-password-close").disabled) event.preventDefault();
});
changePasswordDialog.addEventListener("close", () => changePasswordForm.reset());
changePasswordForm.addEventListener("submit", async event => {
  event.preventDefault();
  const submit = changePasswordForm.querySelector('button[type="submit"]');
  if (submit.disabled || account?.role !== "editor") return;
  const { current, next, repeat } = changePasswordForm.elements;
  const message = get("change-password-message");
  if (next.value !== repeat.value) {
    message.textContent = "Ulangi sandi baru dengan isian yang sama.";
    return;
  }
  const close = get("change-password-close");
  submit.disabled = close.disabled = true;
  message.textContent = "";
  try {
    await workspace.changeEditorPassword(current.value, next.value);
    changePasswordDialog.close();
    get("notice").textContent = "Sandi akun berhasil diganti.";
  } catch (error) {
    message.textContent = workspaceError(error);
  } finally {
    current.value = "";
    submit.disabled = !workspace.hasToken();
    close.disabled = false;
  }
});

for (const [key, [label]] of Object.entries(stages)) {
  get("filter").add(new Option(label, key));
}
get("filter").add(new Option("Pencairan tanpa nota", missingReceiptFilter));
get("search").addEventListener("input", renderList);
get("filter").addEventListener("change", renderList);
get("kind-filter").addEventListener("change", renderList);
get("export-funds").addEventListener("click", async event => {
  if (!dataReady || account?.role !== "owner") return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { downloadFinance } = await import("./laporan-dana.js?v=20261228-nota");
    await downloadFinance(finance.state(), records);
    get("notice").textContent = "Rekap Dana diunduh.";
  } catch (error) {
    get("notice").textContent = workspaceError(error);
  } finally {
    finance.render(account?.role === "owner");
  }
});
get("download-recap").addEventListener("click", event => {
  const status = get("filter").selectedOptions[0].textContent;
  const query = get("search").value.trim();
  const description = query ? `${status} · Pencarian: ${query}` : status;
  exportExcel(event.currentTarget, filteredRequests(), `Rekap_Dana_Kebun_${dateParts.format(new Date())}.xlsx`,
    { title: "Rekap pengajuan Dana Kebun", description }, text => { get("notice").textContent = text; });
});
get("download-detail").addEventListener("click", event => {
  const request = records.find(item => item.id === selectedId);
  if (!request) return;
  const code = request.code.replace(/[^a-zA-Z0-9_-]/g, "-");
  exportExcel(event.currentTarget, [request], `Detail_Nota_${code}.xlsx`,
    { title: "Ringkasan pengajuan Dana Kebun", description: `${request.code} · ${request.title}`, single: true }, detailMessage);
});
signInForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!workspace) return;
  const button = signInForm.querySelector("button");
  button.disabled = true;
  showSignInMessage("Memeriksa akun.");
  try {
    await workspace.signIn(signInForm.elements.username.value, signInForm.elements.password.value, signInForm.elements.dataKey.value);
  } catch (error) {
    showSignInMessage(workspaceError(error), true);
    button.disabled = false;
  } finally {
    signInForm.elements.password.value = "";
    signInForm.elements.dataKey.value = "";
  }
});
get("sign-out").addEventListener("click", async () => {
  if (uploading) return;
  try {
    await workspace.signOut();
    location.reload();
  } catch (error) {
    get("notice").textContent = workspaceError(error);
  }
});
get("refresh-data").addEventListener("click", async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await workspace.refresh();
    get("notice").textContent = "Daftar pengajuan sudah diperbarui.";
  } catch (error) {
    get("notice").textContent = workspaceError(error);
  } finally {
    button.disabled = false;
  }
});
async function updateSaveSettings(change) {
  if (account?.role !== "owner") return;
  const buttons = [...saveSettingsForm.querySelectorAll("button")];
  if (buttons.some(button => button.disabled)) return;
  const message = get("save-settings-message");
  buttons.forEach(button => { button.disabled = true; });
  try {
    await change();
    renderSaveStatus();
    message.classList.remove("error");
    const { mode, stored } = workspace.saveStatus();
    message.textContent = mode === "device" ? "Token diingat di browser ini. Tekan Hapus token untuk melepasnya." :
      mode === "tab" ? "Token terpasang untuk tab ini." : stored ? "Token tersimpan perlu dipasang ulang." : "Token simpan sudah dihapus.";
  } catch (error) {
    message.classList.add("error");
    message.textContent = workspaceError(error);
  } finally {
    saveSettingsForm.elements.token.value = "";
    saveSettingsForm.elements.remember.checked = false;
    buttons.forEach(button => { button.disabled = false; });
  }
}
saveSettingsForm.addEventListener("submit", event => {
  event.preventDefault();
  const { token, remember } = saveSettingsForm.elements;
  updateSaveSettings(() => token.value.trim() ? workspace.setToken(token.value, remember.checked) :
    remember.checked ? workspace.rememberToken() : Promise.reject(new Error("Isi token atau pilih Hapus token.")));
});
get("remember-current-token").addEventListener("click", () => updateSaveSettings(() => workspace.rememberToken()));
get("forget-token").addEventListener("click", () => updateSaveSettings(() => workspace.clearToken()));
settingsForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (account?.role !== "owner" || !dataReady || !driveAvailable) return;
  const button = get("drive-connect");
  try {
    const root = window.parseDanaDriveFolder(settingsForm.elements.folder.value);
    const savingRoot = root.url !== driveRoot?.url;
    if (savingRoot && !workspace.hasToken()) throw new Error("Pasang token simpan GitHub untuk mengganti folder induk.");
    button.disabled = true;
    settingsMessage("Memeriksa akses folder induk.");
    const { name } = await drive.connect(root);
    if (savingRoot && account?.role === "owner") {
      await workspace.saveDrive({ url: root.url, name });
      try { localStorage.setItem(folderStorageKey, JSON.stringify({ url: root.url, name })); }
      catch { /* The shared Drive setting is already saved. */ }
    }
    settingsMessage("Folder induk terhubung. Subfolder akan dibuat saat unggah nota.");
  } catch (error) {
    settingsMessage(workspaceError(error), true);
  } finally {
    renderSettings();
  }
});
get("receipt-connect").addEventListener("click", async event => {
  if (!account || !driveAvailable || !driveRoot || !workspace.hasToken() || uploading) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await drive.connect(driveRoot);
    if (detailDialog.open) detailMessage("Google Drive terhubung. Nota siap diunggah.");
  } catch (error) {
    if (detailDialog.open) detailMessage(workspaceError(error), true);
  } finally {
    button.disabled = false;
  }
});
get("receipt-save-settings").addEventListener("click", () => {
  if (account?.role !== "owner" || uploading) return;
  detailDialog.close();
  get("save-settings").open = true;
  saveSettingsForm.elements.token.focus();
});
get("toggle-receipt-form").addEventListener("click", () => {
  if (uploading) return;
  receiptFormOpen = !receiptFormOpen;
  showDetails(selectedId);
  if (receiptFormOpen) receiptForm.elements.name.focus();
});

get("new-cash-in").addEventListener("click", () => {
  if (account?.role !== "owner" || !dataReady || !workspace.hasToken() || uploading) return;
  cashInForm.reset();
  cashInForm.elements.date.value = dateParts.format(new Date());
  cashInForm.querySelector(".message").textContent = "";
  cashInDialog.showModal();
});

cashInForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (account?.role !== "owner" || !dataReady || !workspace.hasToken()) return;
  const submit = cashInForm.querySelector('[type="submit"]');
  if (submit.disabled) return;
  const message = cashInForm.querySelector(".message");
  const input = new FormData(cashInForm);
  const requestId = selectedId;
  submit.disabled = true;
  try {
    await workspace.addCashIn(requestId, {
      id: crypto.randomUUID(),
      description: String(input.get("description")).trim(),
      date: String(input.get("date")),
      amount: Number(input.get("amount")),
      createdAt: new Date().toISOString(),
    });
    cashInDialog.close();
    if (detailDialog.open && selectedId === requestId) {
      get("petty-ledger").querySelector("details").open = true;
      detailMessage("Dana masuk tercatat. Saldo petty cash diperbarui.");
    }
  } catch (error) {
    message.textContent = workspaceError(error);
  } finally {
    submit.disabled = false;
  }
});

get("new-request").addEventListener("click", () => {
  if (account?.role !== "owner" || !dataReady) return;
  requestForm.reset();
  requestDraftId = crypto.randomUUID();
  requestForm.elements.date.value = dateParts.format(new Date());
  requestForm.querySelector(".message").textContent = "";
  renderRequestKind();
  requestDialog.showModal();
});

function renderRequestKind() {
  const direct = requestForm.elements.kind.value === "direct";
  const fields = get("direct-fields");
  fields.hidden = !direct;
  fields.disabled = !direct;
  const fund = requestForm.elements.channel.value === "fund";
  get("direct-loan-row").hidden = !fund;
  requestForm.elements.loanFor.disabled = !fund;
  requestForm.querySelector('[type="submit"]').textContent = direct ? "Simpan sebagai lunas" : "Simpan pengajuan";
}
requestForm.elements.kind.addEventListener("change", renderRequestKind);
requestForm.elements.channel.addEventListener("change", renderRequestKind);

requestForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (account?.role !== "owner" || !dataReady) return;
  const { title, person, unit, date, amount, notes, kind, block, channel, source, recipient, loanFor } =
    Object.fromEntries(new FormData(requestForm));
  const errorBox = requestForm.querySelector(".message");
  if (![title, person, unit].every(s => s.trim())) {
    errorBox.textContent = "Isi keperluan, pemohon, dan divisi.";
    return;
  }
  if (!Number.isSafeInteger(Number(amount)) || Number(amount) <= 0 || Number(amount) > 999999999999) {
    errorBox.textContent = "Masukkan nominal rupiah utuh di atas nol.";
    return;
  }
  const id = requestDraftId;
  const monthCode = date.slice(0, 7).replace("-", "");
  const code = `PD-${monthCode}-${id.slice(0, 8).toUpperCase()}`;
  const submit = requestForm.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  try {
    await workspace.addRequest({
      id, code, title: title.trim(), person: person.trim(), unit: unit.trim(), date,
      amount: Number(amount), notes: notes.trim(), block: block.trim(), kind,
      financeVersion: kind === "regular" ? undefined : 1, stage: kind === "direct" ? "approved" : "submitted",
      created: Date.now(),
    }, kind === "direct" ? { id: `${id}-payment`, channel, source, recipient, loanFor, date,
      amount: Number(amount), description: title.trim() } : undefined);
    requestDialog.close();
    get("notice").textContent = `Pengajuan ${code} tersimpan.`;
    showDetails(id);
  } catch (error) {
    errorBox.textContent = workspaceError(error);
  } finally {
    submit.disabled = false;
  }
});

receiptEditForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!account || !dataReady) return;
  const submit = receiptEditForm.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const details = receiptValues(receiptEditForm);
    if (!receiptEditForm.elements.paymentId.disabled) details.paymentId = receiptEditForm.elements.paymentId.value;
    await workspace.editReceipt(selectedId, selectedReceiptId, details, selectedReceiptRevision);
    receiptEditDialog.close();
    showDetails(selectedId);
    detailMessage("Rincian nota diperbarui.");
  } catch (error) {
    receiptEditForm.querySelector(".message").textContent = workspaceError(error);
  } finally {
    submit.disabled = false;
  }
});

receiptForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (uploading || !account || !dataReady || !driveAvailable || !driveRoot || !workspace.hasToken()) return;
  const request = records.find(r => r.id === selectedId);
  if (!canAttachReceipt(request, account)) return;
  const file = get("drive-file").files[0];
  const root = driveRoot;
  const progress = get("upload-progress");
  try {
    const details = receiptValues(receiptForm);
    if (managed(request)) details.paymentId = receiptForm.elements.paymentId.value;
    if (!file) throw new Error("Pilih file nota.");
    uploading = true;
    get("receipt-fields").disabled = true;
    get("toggle-receipt-form").disabled = true;
    get("sign-out").disabled = true;
    progress.value = 0;
    progress.hidden = false;
    detailMessage("Menyiapkan unggahan Google Drive.");
    const saved = await drive.upload(root, request, file, fraction => { progress.value = fraction; },
      findFolder => workspace.resolveReceiptFolder(request.id, root, findFolder));
    await workspace.addReceipt(saved.id, request.id, details, root.url);
    drive.clearUpload(root, request, file);
    resetReceiptForm();
    detailMessage("Nota tersimpan di Google Drive. Anda bisa menambahkan nota berikutnya.");
  } catch (error) {
    detailMessage(workspaceError(error), true);
  } finally {
    uploading = false;
    get("receipt-fields").disabled = false;
    get("sign-out").disabled = false;
    progress.hidden = true;
    if (account) showDetails(request.id);
  }
});

async function start() {
  try {
    const { connectWorkspace } = await import("./workspace.js?v=20261228-reset-sandi");
    workspace = connectWorkspace();
    workspace.watchSaveStatus(() => {
      if (account && dataReady) {
        renderSaveStatus();
        if (!uploading && detailDialog.open) showDetails(selectedId);
      }
    });
    workspace.watchMember(showAccount);
  } catch (error) {
    showSignInMessage(workspaceError(error), true);
  }
}

start();
