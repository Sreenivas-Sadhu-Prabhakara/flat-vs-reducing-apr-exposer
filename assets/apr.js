/* Flat-vs-Reducing APR Exposer — pure logic, no DOM, no network.
   Money is BigInt paise/centavos (1/100 of the currency unit). Entered % rates are
   BigInt scaled by RS (4 decimal places). The rate *search* (an internal rate of
   return) runs in floating point because a rate is not money; every currency figure —
   interest, installment, balance — is integer minor units, rounded half away from zero.
   Works as a browser global and a CommonJS module. */
(function (root) {
  "use strict";

  var RS = 10000n;          // entered % rates carry 4 decimal places
  var Q = 10n ** 24n;       // fixed-point "one" for (1 + i)^n
  var IQ = 10n ** 18n;      // a solved period rate is quantised to 18 dp before it touches money
  var MAX_N = 1200;
  var MAX_PRINCIPAL = 10n ** 14n; // keeps Number(paise) exact inside the rate search
  var MAX_RATE = 1000n * RS;

  var FREQ = {
    monthly: { perYear: 12, unit: "Month", adverb: "monthly" },
    fortnightly: { perYear: 26, unit: "Fortnight", adverb: "fortnightly" },
    weekly: { perYear: 52, unit: "Week", adverb: "weekly" },
    daily: { perYear: 365, unit: "Day", adverb: "daily" }
  };
  var MODES = ["flat", "emi", "reducing"];

  // Parse a non-negative decimal string into a BigInt with `dp` decimal places.
  // "" -> 0n. Invalid or negative -> null. Extra digits round half-up. Commas ignored.
  function parseScaled(text, dp) {
    var t = String(text == null ? "" : text).trim().replace(/,/g, "");
    if (t === "") return 0n;
    var m = /^(\d*)(?:\.(\d*))?$/.exec(t);
    if (!m || (m[1] === "" && !m[2])) return null;
    var frac = m[2] || "";
    var v = BigInt((m[1] || "0") + (frac + "0".repeat(dp)).slice(0, dp));
    if (frac.length > dp && frac.charCodeAt(dp) >= 53) v += 1n; // '5'..'9'
    return v;
  }
  function parseMoney(t) { return parseScaled(t, 2); }
  function parseRate(t) { return parseScaled(t, 4); }

  // Integer division rounded half away from zero. d > 0.
  function divRound(n, d) {
    if (d <= 0n) throw new RangeError("divRound: divisor must be positive");
    if (n < 0n) return -divRound(-n, d);
    return (2n * n + d) / (2n * d);
  }

  // BigInt scaled by 10^dp -> exact decimal string ("-12.34").
  function toDecimalString(v, dp) {
    var neg = v < 0n, a = neg ? -v : v, s = a.toString().padStart(dp + 1, "0");
    return (neg ? "-" : "") + s.slice(0, s.length - dp) + (dp ? "." + s.slice(s.length - dp) : "");
  }

  // Level installment for a reducing-balance loan at period rate num/den, exact fixed point:
  // EMI = P * i * (1+i)^n / ((1+i)^n - 1).
  function levelInstallment(principal, num, den, n) {
    if (num === 0n) return divRound(principal, BigInt(n));
    var onePlus = Q + divRound(Q * num, den), pw = Q;
    for (var k = 0; k < n; k++) pw = divRound(pw * onePlus, Q);
    return divRound(principal * num * pw, den * (pw - Q));
  }

  // Present value of (n-1) payments of c and a final payment of cLast, at period rate i.
  function presentValue(i, c, cLast, n) {
    var v = 1 / (1 + i), d = 1, sum = 0;
    for (var k = 1; k < n; k++) { d *= v; sum += c * d; }
    return sum + cLast * d * v;
  }

  // Period rate i >= 0 at which the payments are worth exactly `amount` today (bisection).
  function solvePeriodRate(amount, c, cLast, n) {
    if (c * (n - 1) + cLast <= amount) return 0;
    var lo = 0, hi = 1;
    while (presentValue(hi, c, cLast, n) > amount && hi < 1e9) hi *= 2;
    for (var it = 0; it < 200; it++) {
      var mid = (lo + hi) / 2;
      if (mid === lo || mid === hi) break;
      if (presentValue(mid, c, cLast, n) > amount) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // Reducing-balance table at a contract rate num/den per period, the way a lender's system
  // runs it: interest = balance * rate rounded to the paisa, and the final payment is whatever
  // clears the balance plus that period's interest.
  function buildSchedule(principal, num, den, n, c) {
    var rows = [], bal = principal;
    for (var k = 1; k <= n; k++) {
      var interest = divRound(bal * num, den);
      var prin = k < n ? c - interest : bal;
      rows.push({ k: k, opening: bal, payment: prin + interest, interest: interest, principal: prin, closing: bal - prin });
      bal -= prin;
    }
    return rows;
  }

  // Table for a loan whose payments are fixed and whose rate i was solved from them.
  // The balance after each payment is the value of the payments still to come, discounted at i
  // (exact fixed point, each balance rounded to the paisa on its own). Rolling the balance
  // forward instead would compound every rounding by (1+i) per period and drift on long loans.
  function scheduleFromPayments(principal, i, n, c, cLast) {
    var v = divRound(Q * IQ, IQ + BigInt(Math.round(i * 1e18))); // 1 / (1 + i)
    var closing = new Array(n + 1), b = 0n;
    closing[n] = 0n;
    for (var k = n; k > 1; k--) {
      b = divRound((b + (k === n ? cLast : c) * Q) * v, Q);
      closing[k - 1] = divRound(b, Q);
    }
    var rows = [], bal = principal;
    for (k = 1; k <= n; k++) {
      var pay = k === n ? cLast : c, prin = bal - closing[k];
      rows.push({ k: k, opening: bal, payment: pay, interest: pay - prin, principal: prin, closing: closing[k] });
      bal = closing[k];
    }
    return rows;
  }

  function annualise(i, perYear) {
    return { nominal: i * perYear * 100, effective: (Math.pow(1 + i, perYear) - 1) * 100 };
  }

  function tooSmall(n) { return "The amount is too small to split into " + n + " installments."; }

  /* offer: { name, principal, fees, n, freq, mode, flatRate, flatPer, emi, reducingRate } — all strings.
     Returns { errors: [..] } or the full costing with the amortization schedule. */
  function compute(offer) {
    var o = offer || {}, errors = [];
    var f = FREQ[o.freq];
    if (!f) errors.push("Choose how often you repay.");
    if (MODES.indexOf(o.mode) < 0) errors.push("Choose how the offer is quoted.");

    var P = parseMoney(o.principal);
    if (P === null) errors.push("Amount borrowed is not a number.");
    else if (P <= 0n) errors.push("Enter the amount borrowed.");
    else if (P > MAX_PRINCIPAL) errors.push("Amount borrowed is too large for this tool.");

    var F = parseMoney(o.fees);
    if (F === null) errors.push("Fees and charges is not a number.");
    else if (P !== null && P > 0n && F >= P) errors.push("Upfront fees must be less than the amount borrowed.");

    var nText = String(o.n == null ? "" : o.n).trim();
    var n = /^\d+$/.test(nText) ? parseInt(nText, 10) : NaN;
    if (!(n >= 1)) errors.push("Number of installments must be a whole number, 1 or more.");
    else if (n > MAX_N) errors.push("This tool handles up to " + MAX_N + " installments.");

    var rate = null, E = null;
    if (o.mode === "flat" || o.mode === "reducing") {
      rate = parseRate(o.mode === "flat" ? o.flatRate : o.reducingRate);
      if (rate === null) errors.push("Interest rate is not a number.");
      else if (rate > MAX_RATE) errors.push("Interest rate looks wrong — over 1,000%.");
      if (o.mode === "flat" && o.flatPer !== "year" && o.flatPer !== "month") errors.push("Choose whether the flat rate is per year or per month.");
    } else if (o.mode === "emi") {
      E = parseMoney(o.emi);
      if (E === null) errors.push("Installment amount is not a number.");
      else if (E <= 0n) errors.push("Enter the installment amount.");
    }
    if (errors.length) return { errors: errors };

    var m = f.perYear, bn = BigInt(n), bm = BigInt(m);
    var c, cLast, total, schedule, i;

    if (o.mode === "reducing") {
      var num = rate, den = RS * 100n * bm;
      c = levelInstallment(P, num, den, n);
      if (c <= 0n) return { errors: [tooSmall(n)] };
      schedule = buildSchedule(P, num, den, n, c);
      cLast = schedule[n - 1].payment;
      // Extreme rate x tenor: paisa rounding compounds until the table stops making sense.
      if (schedule.some(function (r) { return r.principal < 0n; })) return { errors: ["This rate and number of installments cannot be worked out to the paisa — check the figures."] };
      total = c * (bn - 1n) + cLast;
      i = Number(rate) / Number(den);
    } else {
      if (o.mode === "flat") {
        // Flat interest is charged on the full amount for the whole term, however much has been repaid.
        var periodsPerRateYear = o.flatPer === "month" ? 12n : 1n;
        total = P + divRound(P * rate * bn * periodsPerRateYear, RS * 100n * bm);
        c = divRound(total, bn);
        cLast = total - c * (bn - 1n);
        if (c <= 0n || cLast <= 0n) return { errors: [tooSmall(n)] };
      } else {
        c = cLast = E; total = E * bn;
        if (total < P) return { errors: ["These installments add up to less than the amount borrowed — check the figures."] };
      }
      i = solvePeriodRate(Number(P), Number(c), Number(cLast), n);
      schedule = scheduleFromPayments(P, i, n, c, cLast);
    }

    var interest = total - P, net = P - F;
    var own = annualise(i, m);
    if (o.mode === "reducing") own.nominal = Number(rate) / Number(RS); // exactly as entered
    var iFees = F === 0n ? i : solvePeriodRate(Number(net), Number(c), Number(cLast), n);
    var withFees = F === 0n ? own : annualise(iFees, m);

    return {
      errors: [],
      name: String(o.name == null ? "" : o.name),
      mode: o.mode, freq: o.freq, perYear: m, n: n,
      principal: P, fees: F, net: net,
      installment: c, lastInstallment: cLast,
      totalRepaid: total, totalInterest: interest, totalCost: interest + F,
      flatPct: Number(divRound(interest * bm * 100n * RS, P * bn)) / Number(RS), // flat-rate equivalent, % a year
      periodRate: i, aprNominal: own.nominal, aprEffective: own.effective,
      periodRateFees: iFees, aprFeesNominal: withFees.nominal, aprFeesEffective: withFees.effective,
      schedule: schedule
    };
  }

  /* Rank computed offers. Cheapest = lowest effective annual rate including fees, which is
     the like-for-like figure when offers repay at different frequencies.
     sameTerms tells the UI whether totals (not just rates) are comparable. */
  function compare(results) {
    var best = null, valid = 0, sameTerms = true, first = null;
    for (var k = 0; k < results.length; k++) {
      var r = results[k];
      if (!r || r.errors.length) continue;
      valid++;
      if (first === null) first = r;
      else if (r.principal !== first.principal || r.n * first.perYear !== first.n * r.perYear) sameTerms = false;
      if (best === null || r.aprFeesEffective < results[best].aprFeesEffective) best = k;
    }
    return { best: valid >= 2 ? best : null, valid: valid, sameTerms: sameTerms };
  }

  var api = {
    RS: RS, FREQ: FREQ, MODES: MODES, MAX_N: MAX_N,
    parseMoney: parseMoney, parseRate: parseRate, divRound: divRound, toDecimalString: toDecimalString,
    levelInstallment: levelInstallment, presentValue: presentValue, solvePeriodRate: solvePeriodRate,
    buildSchedule: buildSchedule, scheduleFromPayments: scheduleFromPayments, compute: compute, compare: compare
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Apr = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
