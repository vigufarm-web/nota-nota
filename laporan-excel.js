import { GAYA, S, unduhXlsx } from "./xlsx-tulis.js";

function tanggalExcel(value) {
  if (!value) return S.kosong();
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) ? S.tanggal(time / 86400000 + 25569) : S.teks(value);
}

function uangExcel(value) {
  return Number.isFinite(value) ? { v: value, g: GAYA.uang } : S.kosong();
}

export function buatLembarLaporan(requests, { title, description, single = false }) {
  const headings = ["Kode pengajuan", "Tanggal", "Keperluan", "Pemohon", "Divisi", "Status", "Nominal diajukan (Rp)",
    "Dana dicairkan (Rp)", "Jumlah nota", "Total nota (Rp)", "Sisa pengajuan (Rp)", "Kondisi nota", "Rincian pengajuan"];
  const totals = requests.reduce((sum, request) => {
    sum.amount += request.amount;
    sum.disbursed += request.disbursed;
    sum.spent += request.spent;
    sum.remaining += request.remaining;
    sum.missing += Number(request.missingReceipt);
    return sum;
  }, { amount: 0, disbursed: 0, spent: 0, remaining: 0, missing: 0 });

  const summary = [
    [S.judul(title)],
    [S.sub(description)],
    ["Jumlah pengajuan", "Pencairan tanpa nota", "Nominal diajukan (Rp)", "Dana dicairkan (Rp)", "Total nota (Rp)",
      "Sisa pengajuan (Rp)"].map(S.kepala),
    [S.angkaT(requests.length), S.angkaT(totals.missing), S.uangT(totals.amount), S.uangT(totals.disbursed),
      S.uangT(totals.spent), S.uangT(totals.remaining)],
    [],
    headings.map(S.kepala),
    ...requests.map(request => [
      S.teks(request.code), tanggalExcel(request.date), S.teks(request.title), S.teks(request.person), S.teks(request.unit),
      S.teks(request.status), uangExcel(request.amount), uangExcel(request.disbursed),
      { v: request.receipts.length, g: GAYA.teks }, uangExcel(request.spent), uangExcel(request.remaining),
      S.teks(request.receiptStatus), S.teks(request.notes),
    ]),
  ];
  const detail = [
    [S.judul("Detail nota Dana Kebun")],
    [S.sub(description)],
    ["Kode pengajuan", "Keperluan", "Divisi", "Tanggal nota", "Uraian nota", "Nominal nota (Rp)", "Admin penginput",
      "Terakhir diubah oleh", "File Google Drive"].map(S.kepala),
    ...requests.flatMap(request => request.receipts.map(item => [
      S.teks(request.code), S.teks(request.title), S.teks(request.unit), tanggalExcel(item.date), S.teks(item.name),
      uangExcel(Number.isSafeInteger(item.amount) && item.amount > 0 ? item.amount : null),
      S.teks(item.uploadedBy || "Belum tercatat"), S.teks(item.editedBy),
      item.driveUrl ? { ...S.teks("Buka nota"), link: item.driveUrl } : S.kosong(),
    ])),
  ];
  const hasDetails = detail.length > 3;
  if (!hasDetails) detail.push([S.catatan("Belum ada nota untuk pengajuan dalam laporan ini.")]);
  const sheets = [
    { nama: single ? "Ringkasan pengajuan" : "Rekap pengajuan", baris: summary, merges: ["A1:M1", "A2:M2"],
      bekukan: 6, filter: `A6:M${summary.length}`, lebar: [23, 21, 36, 23, 20, 21, 23, 23, 14, 21, 23, 26, 48] },
    { nama: "Detail nota", baris: detail, merges: ["A1:I1", "A2:I2"], bekukan: 3,
      filter: hasDetails ? `A3:I${detail.length}` : null,
      lebar: [23, 36, 20, 17, 44, 20, 22, 24, 21] },
  ];
  const petty = requests.filter(request => request.kind === "petty");
  if (petty.length) {
    const journal = [
      [S.judul("Mutasi kas petty cash")],
      [S.sub(description)],
      ["Kode pengajuan", "Keperluan", "Tanggal", "Uraian", "Kas masuk (Rp)", "Kas keluar (Rp)", "Saldo (Rp)",
        "Dicatat oleh"].map(S.kepala),
      ...petty.flatMap(request => request.cashEntries.map(item => [
        S.teks(request.code), S.teks(request.title), tanggalExcel(item.date), S.teks(item.description),
        uangExcel(item.incoming), uangExcel(item.outgoing), uangExcel(item.balance), S.teks(item.recordedBy),
      ])),
    ];
    const hasEntries = journal.length > 3;
    if (!hasEntries) journal.push([S.catatan("Belum ada mutasi kas pada pengajuan petty cash ini.")]);
    sheets.push({
      nama: "Mutasi kas", baris: journal, merges: ["A1:H1", "A2:H2"], bekukan: 3,
      filter: hasEntries ? `A3:H${journal.length}` : null, lebar: [23, 35, 17, 44, 23, 23, 23, 24],
    });
  }
  return sheets;
}

export function unduhLaporanExcel(filename, requests, options) {
  return unduhXlsx(filename, buatLembarLaporan(requests, options));
}
