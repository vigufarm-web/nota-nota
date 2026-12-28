export const financeKinds = { direct: "Nota langsung", contract: "Borongan", petty: "Petty cash", fuel: "Dana BBM" };
export const financeLabels = {
  deposit: "Dana masuk Tampungan", allocate: "Cairkan ke pemegang dana", pay: "Catat pembayaran",
  return: "Kembalikan sisa dana", repay: "Lunasi talangan",
};
export const channelLabels = { fund: "Tampungan", external: "Rekening langsung", holder: "Pemegang dana" };
export const managed = record => record?.financeVersion === 1;
export const canAttachReceipt = (record, actor) =>
  Boolean(record && actor && record.stage !== "rejected" &&
    (record.stage !== "closed" || managed(record) || actor.role === "owner"));

const cleanText = value => String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 120);
const sourceKey = value => cleanText(value).toLocaleLowerCase("id");
const requireThat = (ok, message) => { if (!ok) throw new Error(message); };
const sumBy = (entries, key) => entries.reduce((sum, entry) => sum + entry[key], 0);
const goodRupiah = amount => Number.isSafeInteger(amount) && amount > 0 && amount <= 999999999999;
const goodDate = value => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value + "T");
};

export function financeState(records, events = []) {
  const accounts = new Map();
  const holders = new Map();
  const loans = new Map();
  const requests = new Map(records.filter(managed).map(record => [record.id, {
    record, paid: 0, held: 0, allocated: 0, returned: 0, payments: [],
  }]));
  const journal = [];
  const ordered = [...events].sort((a, b) => a.date.localeCompare(b.date));
  function moveCash(label, delta) {
    const key = sourceKey(label);
    const account = accounts.get(key) ?? { source: label, balance: 0 };
    const balance = account.balance + delta;
    requireThat(Number.isSafeInteger(balance) && balance >= 0, "Saldo Tampungan tidak cukup pada tanggal transaksi.");
    account.balance = balance;
    accounts.set(key, account);
    return balance;
  }
  function loan(entry, name) {
    if (!entry.loanFor) return;
    loans.set(entry.id, { id: entry.id, date: entry.date, source: name, loanFor: entry.loanFor,
      requestId: entry.requestId, amount: entry.amount, remaining: entry.amount });
  }
  for (const entry of ordered) {
    const { amount, type, channel } = entry;
    let source = entry.source;
    let direction = channel;
    let balance = null;
    let holderName = entry.recipient;
    const request = requests.get(entry.requestId);
    if (type === "deposit") {
      balance = moveCash(source, amount);
    } else if (type === "repay") {
      const link = loans.get(entry.ref);
      requireThat(link && link.remaining >= amount, "Nominal melebihi sisa talangan pada tanggal itu.");
      if (channel === "fund") {
        requireThat(sourceKey(source) !== sourceKey(link.source), "Pilih sumber Tampungan yang berbeda untuk melunasi talangan.");
        moveCash(source, -amount);
      }
      balance = moveCash(link.source, amount);
      link.remaining -= amount;
      holderName = link.source;
    } else if (type === "allocate") {
      requireThat(request !== undefined, "Pengajuan untuk pencairan tidak ditemukan.");
      if (channel === "fund") balance = moveCash(source, -amount);
      holders.set(entry.id, { id: entry.id, requestId: entry.requestId, source, channel,
        recipient: holderName, date: entry.date, remaining: amount });
      request.allocated += amount;
      request.held += amount;
      loan(entry, source);
    } else {
      requireThat(request !== undefined, "Pengajuan untuk pembayaran atau pengembalian tidak ditemukan.");
      if (channel === "holder") {
        const link = holders.get(entry.ref);
        requireThat(link && link.requestId === entry.requestId && link.remaining >= amount,
          "Saldo pemegang dana tidak cukup pada tanggal transaksi.");
        source = link.source;
        holderName = type === "return" ? link.recipient : holderName;
        link.remaining -= amount;
        request.held -= amount;
        if (type === "return") {
          direction = link.channel;
          if (link.channel === "fund") balance = moveCash(source, amount);
          request.returned += amount;
          const outstanding = loans.get(entry.ref);
          if (outstanding) outstanding.remaining = Math.max(0, outstanding.remaining - amount);
        }
      } else if (type === "pay" && channel === "fund") {
        balance = moveCash(source, -amount);
        loan(entry, source);
      }
      if (type === "pay") {
        request.paid += amount;
        request.payments.push({ ...entry, source });
      }
    }
    if (request?.record.kind === "contract") {
      requireThat(request.paid + request.held <= request.record.amount,
        "Pembayaran dan sisa dana yang dipegang melebihi nilai borongan.");
    }
    journal.push({ ...entry, source, channel: direction, recipient: holderName, balance,
      requestCode: request?.record.code ?? "", unit: request?.record.unit ?? "", block: request?.record.block ?? "",
      kind: request?.record.kind ?? "", requestTitle: request?.record.title ?? "" });
  }
  const balances = [...accounts.values()].sort((a, b) => a.source.localeCompare(b.source, "id"));
  const held = [...holders.values()];
  const advances = [...loans.values()];
  return { balances, holders: held, loans: advances, requests, journal, totalCash: sumBy(balances, "balance"),
    totalHeld: sumBy(held, "remaining"), totalLoans: sumBy(advances, "remaining"), totalPaid: sumBy([...requests.values()], "paid") };
}

export function addFinanceEntry(document, actor, input) {
  const { id, type, requestId, ref, date, amount } = input;
  document.financeEntries ??= [];
  if (document.financeEntries.some(entry => entry.id === id)) return false;
  requireThat(id && Object.hasOwn(financeLabels, type) && goodDate(date) && goodRupiah(amount),
    "Periksa jenis transaksi, tanggal, dan nominal rupiah.");
  const request = document.records.find(record => record.id === requestId);
  const description = cleanText(input.description);
  const source = cleanText(input.source);
  const recipient = cleanText(input.recipient);
  const loanFor = cleanText(input.loanFor);
  const channel = type === "return" ? "holder" : type === "deposit" ? "external" : input.channel;
  requireThat(description, "Isi uraian transaksi.");
  if (type === "deposit" || type === "repay") {
    requireThat(!requestId && source && ["fund", "external"].includes(channel), "Isi sumber dana.");
    if (type === "repay") requireThat(ref, "Pilih talangan yang akan dilunasi.");
  } else {
    requireThat(managed(request) && ["approved", "paid"].includes(request.stage),
      "Setujui pengajuan sebelum mencatat pencairan atau pembayaran.");
    requireThat(date >= request.date, "Tanggal transaksi mendahului tanggal pengajuan.");
    requireThat(type !== "allocate" || request.kind !== "direct", "Nota langsung dicatat sebagai pembayaran.");
    requireThat(type !== "pay" || recipient, "Isi penerima pembayaran.");
    requireThat(type !== "allocate" || recipient, "Isi nama pemegang dana.");
    requireThat(["fund", "external", "holder"].includes(channel), "Pilih jalur dana.");
    requireThat(channel !== "holder" || (ref && type !== "allocate"), "Pilih pencairan pemegang dana.");
    requireThat(channel === "holder" || source, "Isi sumber dana.");
  }
  requireThat(!loanFor || (channel === "fund" && ["allocate", "pay"].includes(type)),
    "Talangan baru hanya dicatat dari saldo Tampungan.");
  if (type === "pay" && request.kind === "direct") {
    requireThat(amount === request.amount && !document.financeEntries.some(item => item.requestId === requestId && item.type === "pay"),
      "Nota langsung harus dibayar satu kali sesuai nominalnya.");
  }

  const item = { id, type, channel, requestId: requestId ?? "", ref: ref ?? "", date, amount,
    source, recipient, description, loanFor, actor: actor.name, actorUid: actor.uid };
  const next = [...document.financeEntries, item];
  financeState(document.records, next);
  document.financeEntries = next;
  if (request && (type === "allocate" || type === "pay")) {
    request.stage = request.kind === "direct" ? "closed" : "paid";
    request.paidOn ??= date;
  }
  return true;
}

export function financeClose(document, request) {
  const journal = financeState(document.records, document.financeEntries);
  const totals = journal.requests.get(request.id);
  requireThat(totals.held === 0, "Kembalikan sisa dana di pemegang kas sebelum menutup pengajuan.");
  if (request.kind === "contract") requireThat(totals.paid === request.amount, "Selesaikan pembayaran borongan sebelum menutup pengajuan.");
}
