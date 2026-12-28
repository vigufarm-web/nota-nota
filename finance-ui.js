import { channelLabels, financeLabels, financeState, managed } from "./finance.js";

export function createFinanceUi({ service, canChange, currency, dates, today, message, detailMessage }) {
  const get = id => document.getElementById(id);
  const dialog = get("finance-dialog");
  const form = get("finance-form");
  const button = form.querySelector('[type="submit"]');
  const errorBox = form.querySelector(".error");
  let state = financeState([]);
  let draft = null;
  const rupiah = value => currency.format(value);
  const formattedDate = date => dates.format(new Date(date + "T00:00:00Z"));
  const mark = (tag, text) => Object.assign(document.createElement(tag), { textContent: text });
  function action(text, handler) {
    const el = mark("button", text);
    el.type = "button";
    el.disabled = !canChange();
    el.addEventListener("click", handler);
    return el;
  }
  function field(id, input, show, required = false) {
    get(id).hidden = !show;
    input.disabled = !show;
    input.required = show && required;
  }
  function setChoices(dropdown, choices, placeholder) {
    const value = dropdown.value;
    dropdown.replaceChildren(new Option(placeholder, ""), ...choices.map(x => new Option(x.label, x.id)));
    if (choices.some(x => x.id === value)) dropdown.value = value;
  }
  function controls() {
    if (!draft) return;
    const channel = form.elements.channel.value;
    const type = draft.type;
    const sourceNeeded = type === "deposit" || type === "repay" || channel !== "holder";
    const usesHolder = (channel === "holder" && type === "pay") || type === "return";
    field("finance-channel-row", form.elements.channel, ["allocate", "pay", "repay"].includes(type), true);
    field("finance-source-row", form.elements.source, sourceNeeded && type !== "return", true);
    field("finance-ref-row", form.elements.ref, usesHolder || type === "repay", true);
    field("finance-recipient-row", form.elements.recipient, ["allocate", "pay"].includes(type), true);
    field("finance-loan-row", form.elements.loanFor, ["allocate", "pay"].includes(type) && channel === "fund");
    get("finance-ref-label").textContent = type === "repay" ? "Talangan" : "Pencairan pemegang dana";
    get("finance-recipient-label").textContent = type === "allocate" ? "Pemegang dana" : "Penerima pembayaran";
    if (usesHolder) {
      setChoices(form.elements.ref, state.holders.filter(entry => entry.requestId === draft.requestId && entry.remaining > 0)
        .map(entry => ({ id: entry.id, label: [entry.recipient, entry.source, formattedDate(entry.date), rupiah(entry.remaining)].join(" · ") })),
      "Pilih pencairan");
    }
    if (type === "repay") {
      setChoices(form.elements.ref, state.loans.filter(entry => entry.remaining > 0)
        .map(entry => ({ id: entry.id, label: [entry.source, entry.loanFor, rupiah(entry.remaining)].join(" · ") })),
      "Pilih talangan");
    }
  }
  function open(type, record, advanceId) {
    if (!canChange()) return;
    draft = { id: crypto.randomUUID(), type, requestId: record?.id };
    form.reset();
    errorBox.textContent = "";
    form.elements.date.value = today();
    form.elements.channel.replaceChildren(...["fund", "external", "holder"]
      .filter(value => value !== "holder" || type === "pay")
      .map(value => new Option(channelLabels[value], value)));
    if (type === "repay") form.elements.channel.value = "external";
    if (record) {
      const held = state.holders.some(entry => entry.requestId === record.id && entry.remaining > 0);
      if (type === "pay" && held) form.elements.channel.value = "holder";
    }
    controls();
    if (advanceId) form.elements.ref.value = advanceId;
    get("finance-title").textContent = financeLabels[type];
    get("finance-help").textContent = {
      deposit: "Gunakan untuk saldo awal atau dana yang benar-benar masuk ke Tampungan.",
      allocate: "Pencairan ke pemegang dana dicatat sebagai perpindahan kas.",
      pay: "Isi nilai yang benar-benar dibayar kepada penerima pada sesi ini.",
      return: "Sisa dana dikembalikan ke sumber pencairannya. Talangan terkait ikut berkurang.",
      repay: "Catat uang pengganti yang benar-benar masuk kembali ke Tampungan pemberi talangan.",
    }[type];
    dialog.showModal();
  }

  get("new-deposit").addEventListener("click", () => open("deposit"));
  form.elements.channel.addEventListener("change", controls);
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!draft || !canChange() || button.disabled) return;
    const selected = new FormData(form);
    const op = { ...draft, ...Object.fromEntries(selected), amount: Number(selected.get("amount")) };
    button.disabled = true;
    errorBox.textContent = "";
    try {
      await service().saveFinance(op);
      dialog.close();
      if (op.requestId) detailMessage("Transaksi tersimpan. Saldo dan pembayaran diperbarui.");
      else message("Mutasi dana tersimpan.");
    } catch (error) {
      errorBox.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
  dialog.querySelectorAll("[data-close]").forEach(control => control.addEventListener("click", () => {
    if (!button.disabled) dialog.close();
  }));
  dialog.addEventListener("cancel", event => { if (button.disabled) event.preventDefault(); });

  function entryRow(body, item, includeBalance) {
    const row = body.insertRow();
    row.insertCell().textContent = formattedDate(item.date);
    const info = row.insertCell();
    info.append(mark("strong", financeLabels[item.type]), mark("small", [item.description, item.requestCode, item.recipient].filter(Boolean).join(" · ")));
    if (item.loanFor) info.append(mark("small", "Talangan untuk " + item.loanFor));
    if (item.actor) info.append(mark("small", item.actor));
    row.insertCell().textContent = [item.source, channelLabels[item.channel]].filter(Boolean).join(" · ");
    row.insertCell().textContent = rupiah(item.amount);
    if (includeBalance) {
      const balance = row.insertCell();
      balance.textContent = item.balance === null ? "—" : rupiah(item.balance);
      if (item.type === "repay") balance.append(mark("small", item.recipient));
    }
  }

  function render(owner) {
    get("new-deposit").hidden = !owner;
    get("new-deposit").disabled = !canChange();
    get("export-funds").disabled = !state.journal.length || !owner;
    const options = get("fund-source-list");
    options.replaceChildren(...state.balances.map(account => new Option(account.source)));
    for (const [key, amount] of Object.entries({ cash: state.totalCash, held: state.totalHeld, paid: state.totalPaid, loans: state.totalLoans })) {
      get("fund-" + key).textContent = rupiah(amount);
    }
    const accounts = get("fund-balances");
    accounts.replaceChildren();
    for (const item of state.balances) {
      const row = document.createElement("li");
      row.append(mark("strong", item.source), mark("strong", rupiah(item.balance)));
      accounts.append(row);
    }
    const outstanding = get("fund-advances");
    outstanding.replaceChildren();
    const active = state.loans.filter(item => item.remaining > 0);
    for (const item of active) {
      const row = document.createElement("li");
      const text = mark("div", item.source + " → " + item.loanFor);
      text.append(mark("small", formattedDate(item.date)));
      row.append(text, mark("strong", rupiah(item.remaining)));
      if (owner) row.append(action("Catat pengembalian", () => open("repay", null, item.id)));
      outstanding.append(row);
    }
    if (!state.balances.length) accounts.append(mark("li", "Belum ada saldo Tampungan yang dicatat."));
    if (!active.length) outstanding.append(mark("li", "Tidak ada talangan terbuka."));
    const body = get("fund-history");
    body.replaceChildren();
    for (const item of [...state.journal].reverse()) entryRow(body, item, true);
    get("fund-empty").hidden = Boolean(state.journal.length);
  }

  function renderDetail(record, owner) {
    get("finance-ledger").hidden = !managed(record);
    get("cash-summary").hidden = managed(record);
    if (!managed(record)) return;
    const info = state.requests.get(record.id);
    get("request-allocated").textContent = rupiah(info.allocated);
    get("request-paid").textContent = rupiah(info.paid);
    get("request-held").textContent = rupiah(info.held);
    get("contract-remaining-box").hidden = record.kind !== "contract";
    get("request-remaining").textContent = rupiah(record.amount - info.paid);
    const actions = get("finance-actions");
    actions.replaceChildren();
    if (owner && ["approved", "paid"].includes(record.stage)) {
      if (record.kind !== "direct") actions.append(action("Cairkan ke pemegang dana", () => open("allocate", record)));
      actions.append(action("Catat pembayaran", () => open("pay", record)));
      if (info.held) actions.append(action("Kembalikan sisa dana", () => open("return", record)));
    }
    const body = get("request-finance-rows");
    body.replaceChildren();
    const entries = state.journal.filter(item => item.requestId === record.id);
    for (const item of entries) entryRow(body, item, false);
    get("request-finance-empty").hidden = Boolean(entries.length);
  }

  return {
    setData(records, events) { state = financeState(records, events); },
    state: () => state,
    render, renderDetail, close: () => dialog.close(),
  };
}
