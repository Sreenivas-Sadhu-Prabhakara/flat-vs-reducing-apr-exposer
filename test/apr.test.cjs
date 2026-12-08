"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../assets/apr.js");

const P = (units) => BigInt(Math.round(units * 100)); // test helper only: literal rupees -> paise
const base = { name: "t", principal: "100000", fees: "", n: "12", freq: "monthly" };
const flat = (o) => A.compute({ ...base, mode: "flat", flatRate: "10", flatPer: "year", ...o });
const emi = (o) => A.compute({ ...base, mode: "emi", emi: "9166.67", ...o });
const reducing = (o) => A.compute({ ...base, mode: "reducing", reducingRate: "12", ...o });
const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || "value"}: ${actual} not within ${tol} of ${expected}`);
const sum = (rows, key) => rows.reduce((s, r) => s + r[key], 0n);

test("parseMoney / parseRate: exact, half-up, commas, rejects junk", () => {
  assert.equal(A.parseMoney("1,00,000"), 10000000n);
  assert.equal(A.parseMoney("12.345"), 1235n);
  assert.equal(A.parseMoney("12.344"), 1234n);
  assert.equal(A.parseMoney(".5"), 50n);
  assert.equal(A.parseMoney(""), 0n);
  assert.equal(A.parseMoney("-5"), null);
  assert.equal(A.parseMoney("abc"), null);
  assert.equal(A.parseMoney("."), null);
  assert.equal(A.parseRate("1.5"), 15000n);
});

test("divRound rounds half away from zero; toDecimalString is exact", () => {
  assert.equal(A.divRound(5n, 2n), 3n);
  assert.equal(A.divRound(-5n, 2n), -3n);
  assert.equal(A.divRound(7n, 3n), 2n);
  assert.throws(() => A.divRound(1n, 0n), RangeError);
  assert.equal(A.toDecimalString(123456n, 2), "1234.56");
  assert.equal(A.toDecimalString(-5n, 2), "-0.05");
});

test("reducing 12% on 1,00,000 over 12 months: textbook EMI 8,884.88", () => {
  const r = reducing();
  assert.deepEqual(r.errors, []);
  assert.equal(r.installment, P(8884.88));
  assert.equal(r.schedule[0].interest, P(1000)); // 1% of the opening balance
  assert.equal(r.schedule[0].principal, P(7884.88));
  assert.equal(r.aprNominal, 12);
  near(r.aprEffective, 12.6825, 0.0001, "effective annual rate");
  near(Number(r.totalInterest) / 100, 6618.55, 0.05, "total interest");
  near(r.flatPct, 6.6185, 0.0001, "flat equivalent");
});

test("flat 10% on 1,00,000 over 12 months is really ~17.97% on a reducing balance", () => {
  const r = flat();
  assert.deepEqual(r.errors, []);
  assert.equal(r.totalInterest, P(10000));
  assert.equal(r.installment, P(9166.67));
  assert.equal(r.lastInstallment, P(9166.63)); // residue of the rounding, total stays exact
  assert.equal(r.totalRepaid, P(110000));
  assert.equal(r.flatPct, 10);
  near(r.aprNominal, 17.972, 0.001, "true APR");
  // Independent check of the solved rate: the payments discount back to the principal.
  near(A.presentValue(r.periodRate, 9166.67, 9166.63, 12), 100000, 0.005, "PV at solved rate");
  assert.ok(r.aprEffective > r.aprNominal);
});

test("flat rate quoted per month equals 12x that rate per year", () => {
  const a = flat({ flatRate: "1.5", flatPer: "month" });
  const b = flat({ flatRate: "18", flatPer: "year" });
  assert.equal(a.totalInterest, b.totalInterest);
  assert.equal(a.totalInterest, P(18000));
  assert.equal(a.aprNominal, b.aprNominal);
});

test("one installment: flat and reducing are the same thing", () => {
  const r = flat({ n: "1", flatRate: "12" });
  assert.equal(r.installment, P(101000));
  near(r.aprNominal, 12, 1e-6, "APR");
  assert.equal(reducing({ n: "1" }).installment, P(101000));
});

test("EMI mode recovers the reducing rate a bank used (round trip)", () => {
  const bank = reducing({ reducingRate: "18", n: "36", principal: "500000" });
  const back = emi({ n: "36", principal: "500000", emi: A.toDecimalString(bank.installment, 2) });
  near(back.aprNominal, 18, 0.001, "recovered rate");
});

test("upfront fees raise the APR but not the contract rate", () => {
  const a = flat(), b = flat({ fees: "2000" });
  assert.equal(b.net, P(98000));
  assert.equal(b.aprNominal, a.aprNominal);
  assert.ok(b.aprFeesNominal > a.aprFeesNominal + 3);
  assert.equal(a.aprFeesNominal, a.aprNominal);
  assert.equal(b.totalCost, P(12000));
  near(A.presentValue(b.periodRateFees, 9166.67, 9166.63, 12), 98000, 0.005, "PV on net disbursed");
});

test("'0% interest' BNPL with a fee is not free", () => {
  const r = emi({ principal: "12000", n: "3", emi: "4000", fees: "300" });
  assert.equal(r.totalInterest, 0n);
  assert.equal(r.aprNominal, 0);
  assert.ok(r.schedule.every((row) => row.interest === 0n));
  near(r.aprFeesNominal, 15.32, 0.01, "APR with fee");
});

test("daily '5-6' style advance: borrow 5,000, repay 200 a day for 30 days", () => {
  const r = emi({ principal: "5000", n: "30", freq: "daily", emi: "200" });
  assert.equal(r.totalInterest, P(1000));
  near(r.flatPct, 243.3333, 0.0001, "flat % a year"); // 20% in 30 days
  near(r.aprNominal, 444.97, 0.01, "nominal APR");
  assert.ok(r.aprEffective > 5000);
});

test("zero-rate reducing loan splits the principal evenly", () => {
  const r = reducing({ reducingRate: "0", principal: "1000", n: "3" });
  assert.equal(r.installment, P(333.33));
  assert.equal(r.lastInstallment, P(333.34));
  assert.equal(r.totalInterest, 0n);
});

test("schedule invariants hold across modes, frequencies and tenors", () => {
  const cases = [];
  for (const freq of Object.keys(A.FREQ)) {
    for (const n of ["2", "7", "24", "60", "365", "1200"]) {
      cases.push(flat({ freq, n, principal: "250000.55", flatRate: "13.75" }));
      cases.push(flat({ freq, n, principal: "250000.55", flatRate: "2.25", flatPer: "month" }));
      cases.push(reducing({ freq, n, principal: "250000.55", reducingRate: "19.5" }));
      cases.push(emi({ freq, n, principal: "250000.55", emi: A.toDecimalString(A.divRound(30000000n, BigInt(n)), 2) }));
    }
  }
  for (const r of cases) {
    assert.deepEqual(r.errors, []);
    const s = r.schedule;
    assert.equal(s.length, r.n);
    assert.equal(s[0].opening, r.principal);
    assert.equal(s[r.n - 1].closing, 0n);
    assert.equal(sum(s, "principal"), r.principal);
    assert.equal(sum(s, "interest"), r.totalInterest);
    assert.equal(sum(s, "payment"), r.totalRepaid);
    assert.equal(r.totalCost, r.totalInterest + r.fees);
    s.forEach((row, k) => {
      assert.equal(row.payment, row.interest + row.principal);
      assert.equal(row.closing, row.opening - row.principal);
      if (k > 0) assert.equal(row.opening, s[k - 1].closing);
      // On a 1200-period loan the first rows repay less than a paisa of principal, so 0 is honest there.
      assert.ok(r.n === 1200 ? row.principal >= 0n : row.principal > 0n, "balance must fall every period");
      assert.ok(row.interest >= 0n, "interest is never negative");
    });
    assert.ok(r.aprNominal >= r.flatPct, "reducing rate is never below the flat equivalent");
  }
});

test("solved-rate table: each row's interest is the opening balance times the true rate", () => {
  // 30 years of monthly installments at 2.25% flat a month — the long, steep case where rolling
  // the balance forward would drift by rupees. Every row must still be within a paisa or two.
  for (const r of [flat({ n: "365", flatRate: "2.25", flatPer: "month" }), flat(), emi({ n: "30", freq: "daily", principal: "5000", emi: "200" })]) {
    for (const row of r.schedule) {
      near(Number(row.interest), Number(row.opening) * r.periodRate, 2, `row ${row.k} interest (paise)`);
    }
  }
});

test("validation: every bad input is reported, nothing is computed", () => {
  const bad = (o, re) => { const r = A.compute({ ...base, mode: "flat", flatRate: "10", flatPer: "year", ...o }); assert.match(r.errors.join(" | "), re); assert.equal(r.schedule, undefined); };
  bad({ principal: "" }, /amount borrowed/i);
  bad({ principal: "ten" }, /not a number/);
  bad({ principal: "9999999999999999" }, /too large/);
  bad({ n: "0" }, /whole number/);
  bad({ n: "2.5" }, /whole number/);
  bad({ n: "1201" }, /up to 1200/);
  bad({ fees: "100000" }, /less than the amount borrowed/);
  bad({ freq: "yearly" }, /how often/);
  bad({ mode: "magic" }, /how the offer is quoted/);
  bad({ flatRate: "x" }, /rate is not a number/);
  bad({ flatRate: "1001" }, /over 1,000%/);
  bad({ flatPer: "decade" }, /per year or per month/);
  bad({ mode: "emi", emi: "" }, /installment amount/i);
  bad({ mode: "emi", emi: "8000" }, /less than the amount borrowed/);
  bad({ principal: "0.05", n: "1200" }, /too small/);
  bad({ principal: "0.05", n: "1200", mode: "reducing", reducingRate: "0" }, /too small/);
  assert.ok(A.compute(null).errors.length > 0);
});

test("compare: lowest effective annual rate including fees wins", () => {
  const nbfc = flat({ principal: "500000", n: "36", flatRate: "12", fees: "10000" });
  const bank = reducing({ principal: "500000", n: "36", reducingRate: "16", fees: "5000" });
  const broken = flat({ principal: "" });
  const c = A.compare([nbfc, broken, bank]);
  assert.equal(c.best, 2); // 16% reducing beats "12%" flat
  assert.equal(c.valid, 2);
  assert.equal(c.sameTerms, true);
  assert.ok(nbfc.aprFeesNominal > 22 && bank.aprFeesNominal < 17);

  assert.equal(A.compare([nbfc, broken]).best, null); // nothing to compare against
  assert.equal(A.compare([nbfc, reducing({ principal: "500000", n: "24" })]).sameTerms, false);
  // 78 weekly installments = 18 months: same term as 18 monthly ones.
  assert.equal(A.compare([reducing({ n: "18" }), reducing({ n: "78", freq: "weekly" })]).sameTerms, true);
});
