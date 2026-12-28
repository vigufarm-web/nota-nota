import assert from "node:assert/strict";
import test from "node:test";
import { addFinanceEntry, financeClose, financeState } from "../finance.js";
import { financeWorksheets } from "../laporan-dana.js";
const owner = { name: "Admin Uji", uid: "uji" };
const date = "2026-12-28";
let sequence = 0;
const make = (id, kind, amount) => ({ id, code: id, title: id, kind, amount, date, stage:"approved", financeVersion:1, receipts:[], block:"D11", unit:"Pisang" });
const event = (document, options) => addFinanceEntry(document, owner, {
  id: String(++sequence), date, description:"Uji transaksi", source:"ALB", recipient:"Penerima Uji", channel:"fund", ...options,
});
const recalc = document => financeState(document.records, document.financeEntries);

test("borongan: 50 juta, cair 25 juta, bayar 5 dan 6 juta", () => {
  const request = make("b1","contract",50000000);
  const d = { records:[request] };
  event(d,{type:"deposit",amount:200000000});
  event(d,{id:"cair1",type:"allocate",requestId:"b1",amount:25000000});
  event(d,{type:"pay",channel:"holder",ref:"cair1",requestId:"b1",amount:5000000});
  event(d,{id:"pay2",type:"pay",channel:"holder",ref:"cair1",requestId:"b1",amount:6000000});
  assert.equal(event(d,{id:"pay2",type:"pay",channel:"holder",ref:"cair1",requestId:"b1",amount:6000000}),false);
  const now = recalc(d);
  assert.equal(now.totalCash,175000000);
  assert.equal(now.totalHeld,14000000);
  assert.equal(now.totalPaid,11000000);
  assert.equal(request.amount-now.requests.get("b1").paid,39000000);
  assert.equal(request.stage,"paid");
  assert.throws(() => financeClose(d,request),/Kembalikan/);
  assert.throws(() => event(d,{type:"pay",channel:"holder",ref:"cair1",requestId:"b1",amount:14000001}),/Saldo pemegang/);
  assert.throws(() => event(d,{type:"allocate",requestId:"b1",amount:25000001}),/melebihi nilai borongan/);
  assert.equal(recalc(d).totalCash,175000000);
  event(d,{type:"return",ref:"cair1",requestId:"b1",amount:14000000});
  event(d,{type:"pay",channel:"external",requestId:"b1",amount:39000000});
  assert.doesNotThrow(() => financeClose(d,request));
});

test("petty cash: talangan, nota, pengembalian sisa, dan pelunasan bertahap", () => {
  const d={records:[make("p1","petty",5000000)]};
  event(d,{type:"deposit",amount:200000000});
  event(d,{id:"talang1",type:"allocate",requestId:"p1",amount:5000000,loanFor:"Petty Pisang"});
  event(d,{id:"belanja1",type:"pay",channel:"holder",ref:"talang1",requestId:"p1",amount:2000000});
  d.records[0].receipts.push({ id:"nota-uji",amount:2000000,paymentId:"belanja1",date,name:"Lampiran belanja" });
  assert.equal(recalc(d).totalPaid,2000000);
  event(d,{type:"return",ref:"talang1",requestId:"p1",amount:3000000});
  assert.equal(recalc(d).totalLoans,2000000);
  assert.equal(recalc(d).totalCash,198000000);
  event(d,{type:"repay",channel:"external",ref:"talang1",source:"Pengganti Petty Pisang",amount:1000000});
  assert.equal(recalc(d).totalLoans,1000000);
  assert.throws(() => event(d,{type:"repay",ref:"talang1",amount:1000000}),/berbeda/);
  event(d,{type:"deposit",source:"Pisang",amount:4000000});
  event(d,{type:"repay",ref:"talang1",source:"Pisang",amount:1000000});
  assert.equal(recalc(d).totalLoans,0);
  assert.deepEqual(recalc(d).balances.map(x=>x.balance),[200000000,3000000]);
  assert.equal(recalc(d).totalPaid,2000000);
  const sheets=financeWorksheets(recalc(d),d.records);
  assert.deepEqual(sheets.map(x=>x.nama),["Ringkasan dana","Saldo Tampungan","Mutasi dana","Pemegang dana","Talangan","Borongan","Petty cash","Dana BBM","Nota langsung","Pembayaran per sesi","Bukti pembayaran"]);
  assert.equal(sheets[9].baris[2][9].v,2000000);
});

test("Dana BBM dicairkan dan dipakai bertahap dengan rekap sendiri", () => {
  const fuel = make("bbm1","fuel",5000000);
  const d = { records:[fuel] };
  event(d,{type:"deposit",amount:20000000});
  event(d,{id:"kas-bbm",type:"allocate",requestId:"bbm1",amount:5000000,recipient:"Pemegang BBM"});
  event(d,{type:"pay",channel:"holder",ref:"kas-bbm",requestId:"bbm1",amount:1200000});
  event(d,{type:"pay",channel:"holder",ref:"kas-bbm",requestId:"bbm1",amount:900000});
  const now = recalc(d);
  assert.equal(now.totalHeld,2900000);
  assert.equal(now.totalPaid,2100000);
  const sheet=financeWorksheets(now,d.records).find(x=>x.nama==="Dana BBM");
  assert.equal(sheet.baris[2][6].v,2100000);
  assert.equal(sheet.baris[2][7].v,2900000);
});

test("nota langsung, saldo antar sumber, serta riwayat pengajuan lama", () => {
  const direct=make("n1","direct",2500000);
  const fromFund=make("n2","direct",1500000);
  const old={id:"old",kind:"petty",amount:5000000,stage:"paid",receipts:[{amount:3000000}]};
  const d={records:[direct,fromFund,old]};
  event(d,{type:"deposit",amount:200000000});
  event(d,{type:"pay",channel:"external",requestId:"n1",amount:2500000});
  assert.equal(direct.stage,"closed");
  assert.equal(recalc(d).totalCash,200000000);
  assert.equal(recalc(d).totalPaid,2500000);
  assert.equal(recalc(d).requests.has("old"),false);
  assert.throws(() => event(d,{type:"pay",requestId:"n2",source:"Padi",amount:1500000}),/Saldo Tampungan/);
  assert.throws(() => event(d,{type:"pay",requestId:"n2",amount:1000000}),/sesuai nominal/);
  event(d,{type:"pay",requestId:"n2",amount:1500000});
  assert.equal(recalc(d).totalCash,198500000);
  assert.equal(recalc(d).totalPaid,4000000);
  assert.throws(() => event(d,{type:"pay",requestId:"n2",amount:1500000}),/Setujui/);
});

test("saldo pada tanggal transaksi dan kepemilikan pencairan diverifikasi", () => {
  const d={records:[make("p1","petty",5000000),make("b2","contract",10000000)]};
  event(d,{type:"deposit",amount:10000000,date:"2026-12-29"});
  assert.throws(() => event(d,{type:"allocate",requestId:"p1",amount:1000000}),/tanggal transaksi/);
  event(d,{type:"allocate",channel:"external",requestId:"p1",id:"abc",amount:1000000});
  assert.throws(() => event(d,{type:"pay",channel:"holder",requestId:"b2",ref:"abc",amount:1000000}),/Saldo pemegang/);
  assert.throws(() => event(d,{type:"deposit",amount:100,date:"2026-02-30"}),/tanggal/);
  assert.equal(recalc(d).totalCash,10000000);
});
