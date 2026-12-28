import { GAYA, S, unduhXlsx } from "./xlsx-tulis.js";
import { channelLabels, financeLabels, financeKinds } from "./finance.js";

const amount = value => Number.isFinite(value) ? { v: value, g: GAYA.uang } : S.kosong();
const noteLink = id => /^[\w-]+$/.test(id ?? "") ? "https://drive.google.com/file/d/" + id + "/view" : "";
const date = value => value ? S.tanggal(Date.parse(value + "T00:00:00Z") / 86400000 + 25569) : S.kosong();
function page(title, headers, values, widths) {
  const last = String.fromCharCode(64 + headers.length);
  const hasRows = values.length > 0;
  return { nama: title, baris: [[S.judul(title)], headers.map(S.kepala),
    ...(hasRows ? values : [[S.catatan("Belum ada transaksi.")]])],
  merges: ["A1:" + last + "1"], bekukan: 2, filter: hasRows ? "A2:" + last + (values.length + 2) : null, lebar: widths };
}

export function financeWorksheets(state, records) {
  const titles = [...state.requests.values()];
  const summary = page("Ringkasan dana", ["Tampungan", "Di pemegang dana", "Pembayaran", "Talangan terbuka"],
    [[state.totalCash, state.totalHeld, state.totalPaid, state.totalLoans].map(amount)], [24, 24, 24, 24]);
  const balances = page("Saldo Tampungan", ["Sumber", "Saldo (Rp)"],
    state.balances.map(x => [S.teks(x.source), amount(x.balance)]), [32, 24]);
  const moves = page("Mutasi dana", ["Tanggal", "Jenis", "Sumber", "Jalur", "Pengajuan", "Divisi", "Blok", "Uraian", "Penerima / tujuan",
    "Nominal (Rp)", "Saldo setelah transaksi (Rp)", "Sumber saldo", "Dicatat oleh"], state.journal.map(x => [date(x.date),
    S.teks(financeLabels[x.type]), S.teks(x.source), S.teks(channelLabels[x.channel]), S.teks(x.requestCode), S.teks(x.unit),
    S.teks(x.block), S.teks(x.description), S.teks(x.recipient), amount(x.amount),
    amount(x.balance), S.teks(x.balance === null ? "" : x.type === "repay" ? x.recipient : x.source), S.teks(x.actor)]),
  [17, 29, 23, 21, 24, 20, 16, 40, 27, 22, 27, 22, 22]);
  const holders = page("Pemegang dana", ["Tanggal", "Kode pengajuan", "Keperluan", "Sumber", "Pemegang", "Saldo dipegang (Rp)"],
    state.holders.map(x => {
      const r = state.requests.get(x.requestId).record;
      return [date(x.date), S.teks(r.code), S.teks(r.title), S.teks(x.source), S.teks(x.recipient), amount(x.remaining)];
    }), [17, 23, 34, 20, 26, 23]);
  const loans = page("Talangan", ["Tanggal", "Sumber pemberi", "Talangan untuk", "Pengajuan", "Talangan awal (Rp)", "Sudah kembali (Rp)", "Sisa (Rp)", "Status"],
    state.loans.map(x => [date(x.date), S.teks(x.source), S.teks(x.loanFor), S.teks(state.requests.get(x.requestId).record.code),
      amount(x.amount), amount(x.amount - x.remaining), amount(x.remaining),
      S.teks(x.remaining === 0 ? "Lunas" : x.remaining < x.amount ? "Kembali sebagian" : "Terbuka")]),
    [18, 23, 26, 24, 22, 22, 22, 22]);
  function requestSheet(kind) {
    return page(financeKinds[kind], ["Pengajuan", "Keperluan", "Divisi", "Blok / lokasi", "Nilai pengajuan (Rp)",
      "Dana dicairkan (Rp)", "Pembayaran (Rp)", "Di pemegang dana (Rp)", "Dikembalikan (Rp)", "Sisa kontrak (Rp)"],
      titles.filter(x => x.record.kind === kind).map(x => [S.teks(x.record.code), S.teks(x.record.title),
        S.teks(x.record.unit), S.teks(x.record.block), amount(x.record.amount), amount(x.allocated), amount(x.paid),
        amount(x.held), amount(x.returned), amount(kind === "contract" ? x.record.amount - x.paid : null)]),
      [23, 33, 20, 20, 23, 23, 23, 25, 23, 23]);
  }
  const payments = page("Pembayaran per sesi", ["Tanggal", "Pengajuan", "Jenis", "Divisi", "Blok / lokasi", "Uraian",
    "Penerima", "Jalur", "Sumber", "Pembayaran (Rp)", "Bukti Drive"], state.journal.filter(x => x.type === "pay").map(x => {
    const request = state.requests.get(x.requestId).record;
    const count = request.receipts.filter(r => r.paymentId === x.id).length;
    const item = request.receipts.find(r => r.paymentId === x.id);
    const link = noteLink(item?.id);
    return [date(x.date), S.teks(request.code), S.teks(financeKinds[request.kind]), S.teks(request.unit),
      S.teks(request.block), S.teks(x.description), S.teks(x.recipient), S.teks(channelLabels[x.channel]),
      S.teks(x.source), amount(x.amount), link ? { ...S.teks(count + " nota"), link } : S.teks("Belum ada")];
  }), [17, 24, 20, 20, 18, 36, 24, 20, 20, 22, 20]);
  const receipts = page("Bukti pembayaran", ["Pengajuan", "Pembayaran terkait", "Tanggal nota", "Uraian nota",
    "Nominal nota (Rp)", "Dicatat oleh", "Buka nota"], records.filter(x => x.financeVersion === 1).flatMap(x =>
    x.receipts.map(item => {
      const payment = state.journal.find(e => e.type === "pay" && e.id === item.paymentId);
      const link = noteLink(item.id);
      return [S.teks(x.code), S.teks(payment?.description ?? "Belum ditautkan"), date(item.date), S.teks(item.name),
        amount(item.amount), S.teks(item.uploadedBy), link ? { ...S.teks("Buka di Drive"), link } : S.kosong()];
    })), [24, 30, 17, 38, 24, 24, 23]);
  return [summary, balances, moves, holders, loans, requestSheet("contract"), requestSheet("petty"), requestSheet("fuel"), requestSheet("direct"), payments, receipts];
}

export function downloadFinance(state, records) {
  return unduhXlsx("Rekap Dana Kebun.xlsx", financeWorksheets(state, records));
}
