/* Page wiring for the APR exposer. Logic lives in apr.js. No network; offers stay in localStorage. */
(function () {
  "use strict";
  var A = window.Apr;
  var KEY = "omsme-apr-v1";
  var LOCALE = { INR: "en-IN", PHP: "en-PH" };
  var SYM = { INR: "₹", PHP: "₱" };
  var MAX_OFFERS = 4;
  var MODE_LABEL = { flat: "Flat rate", emi: "Installment", reducing: "Reducing rate" };
  var FIELDS = ["name", "principal", "fees", "n", "freq", "mode", "flatRate", "flatPer", "emi", "reducingRate"];

  var EXAMPLE = {
    cur: "INR", sel: 0,
    offers: [
      { name: "NBFC — “12% flat”", principal: "500000", fees: "10000", n: "36", freq: "monthly", mode: "flat", flatRate: "12", flatPer: "year", emi: "", reducingRate: "" },
      { name: "Bank — 16% reducing", principal: "500000", fees: "5000", n: "36", freq: "monthly", mode: "reducing", flatRate: "", flatPer: "year", emi: "", reducingRate: "16" },
      { name: "Supplier finance — EMI only", principal: "500000", fees: "", n: "36", freq: "monthly", mode: "emi", flatRate: "", flatPer: "year", emi: "18500", reducingRate: "" }
    ]
  };

  function blankOffer(num) {
    return { name: "Offer " + num, principal: "", fees: "", n: "", freq: "monthly", mode: "flat", flatRate: "", flatPer: "year", emi: "", reducingRate: "" };
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // Stored state is untrusted: keep only known fields, as strings, within the offer limit.
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && Array.isArray(s.offers) && s.offers.length) {
        return {
          cur: SYM[s.cur] ? s.cur : "INR",
          sel: Number.isInteger(s.sel) ? s.sel : 0,
          offers: s.offers.slice(0, MAX_OFFERS).map(function (raw, k) {
            var o = blankOffer(k + 1);
            FIELDS.forEach(function (f) { if (raw && typeof raw[f] === "string") o[f] = raw[f]; });
            return o;
          })
        };
      }
    } catch (e) { /* storage blocked or corrupt: fall back to the example */ }
    return clone(EXAMPLE);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ } }

  var state = load();

  function money(p) {
    return new Intl.NumberFormat(LOCALE[state.cur], { style: "currency", currency: state.cur })
      .format(A.toDecimalString(p, 2)); // exact decimal string, no float
  }
  function pct(x) {
    if (!isFinite(x) || x > 1e7) return "over 10 million %";
    return new Intl.NumberFormat(LOCALE[state.cur], { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(x) + "%";
  }
  function label(k) { return state.offers[k].name.trim() || "Offer " + (k + 1); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }
  function add(parent) {
    for (var k = 1; k < arguments.length; k++) if (arguments[k]) parent.appendChild(arguments[k]);
    return parent;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  var $offers = document.getElementById("offers");
  var $compare = document.getElementById("compare");
  var $verdict = document.getElementById("verdict");
  var $amort = document.getElementById("amort");
  var $amPick = document.getElementById("am-pick");
  var $amNote = document.getElementById("am-note");
  var $add = document.getElementById("add");

  /* ---------- offer cards (inputs) ---------- */

  function field(idx, key, text, hint, opts) {
    var id = "o" + idx + "-" + key, o = opts || {};
    var wrap = el("div", "field");
    var lab = el("label", null, text);
    lab.htmlFor = id;
    if (hint) add(lab, document.createTextNode(" "), el("span", "hint", hint));
    var box = el("div", "inp" + (o.pre ? " has-pre" : "") + (o.suf ? " has-suf" : ""));
    var input;
    if (o.options) {
      input = el("select");
      o.options.forEach(function (pair) {
        var opt = el("option", null, pair[1]);
        opt.value = pair[0];
        input.appendChild(opt);
      });
    } else {
      input = el("input");
      input.type = "text";
      input.inputMode = o.whole ? "numeric" : "decimal";
      input.autocomplete = "off";
    }
    input.id = id;
    input.value = state.offers[idx][key];
    input.dataset.idx = idx;
    input.dataset.k = key;
    add(box, o.pre ? el("span", "pre cursym", SYM[state.cur]) : null, input, o.suf ? el("span", "suf", o.suf) : null);
    return add(wrap, lab, box);
  }

  function offerCard(idx) {
    var o = state.offers[idx];
    var card = el("section", "card offer");
    card.dataset.card = idx;

    var name = el("input", "oname");
    name.type = "text";
    name.value = o.name;
    name.maxLength = 60;
    name.setAttribute("aria-label", "Name of offer " + (idx + 1));
    name.dataset.idx = idx;
    name.dataset.k = "name";
    var rm = el("button", "btn ghost rm", "Remove");
    rm.type = "button";
    rm.dataset.rm = idx;
    rm.hidden = state.offers.length < 2;
    add(card, add(el("div", "ohead"), name, rm));

    add(card, add(el("div", "row2"),
      field(idx, "principal", "Amount borrowed", null, { pre: true }),
      field(idx, "fees", "Upfront fees & charges", "total", { pre: true })));
    add(card, add(el("div", "row2"),
      field(idx, "n", "Number of installments", null, { whole: true }),
      field(idx, "freq", "Repaid", null, { options: Object.keys(A.FREQ).map(function (f) { return [f, A.FREQ[f].adverb]; }) })));

    var seg = el("div", "seg");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "How the lender quoted it");
    A.MODES.forEach(function (m) {
      var b = el("button", null, MODE_LABEL[m]);
      b.type = "button";
      b.dataset.mode = m;
      b.dataset.idx = idx;
      b.setAttribute("aria-pressed", o.mode === m ? "true" : "false");
      seg.appendChild(b);
    });
    add(card, add(el("div", "field"), el("label", null, "The lender quoted a…"), seg));

    var flat = add(el("div", "row2"),
      field(idx, "flatRate", "Flat rate", null, { suf: "%" }),
      field(idx, "flatPer", "Per", null, { options: [["year", "year"], ["month", "month"]] }));
    flat.dataset.show = "flat";
    var emi = field(idx, "emi", "Installment amount", "each", { pre: true });
    emi.dataset.show = "emi";
    var red = field(idx, "reducingRate", "Reducing-balance rate", "a year", { suf: "%" });
    red.dataset.show = "reducing";
    [flat, emi, red].forEach(function (n) { n.hidden = n.dataset.show !== o.mode; });
    add(card, flat, emi, red);

    var res = el("div", "mres");
    res.dataset.res = idx;
    res.setAttribute("aria-live", "polite");
    return add(card, res);
  }

  function renderOffers() {
    clear($offers);
    state.offers.forEach(function (_, idx) { $offers.appendChild(offerCard(idx)); });
    $add.disabled = state.offers.length >= MAX_OFFERS;
    refresh();
  }

  /* ---------- results ---------- */

  function quoted(r) {
    if (r.mode === "flat") return pct(r.flatPct) + " flat a year";
    if (r.mode === "emi") return money(r.installment) + " " + A.FREQ[r.freq].adverb;
    return pct(r.aprNominal) + " reducing a year";
  }

  function fillCard(idx, r, isBest) {
    var card = $offers.querySelector('[data-card="' + idx + '"]');
    var res = card.querySelector("[data-res]");
    card.classList.toggle("best", isBest);
    clear(res);
    if (r.errors.length) {
      var box = el("div", "note errs"), ul = el("ul");
      r.errors.forEach(function (e) { ul.appendChild(el("li", null, e)); });
      res.appendChild(add(box, ul));
      return;
    }
    var withFees = r.fees > 0n;
    add(res, add(el("div", "k", "True APR on a reducing balance" + (withFees ? ", fees included" : "")),
      isBest ? el("span", "badge", "Lowest cost") : null));
    res.appendChild(el("div", "mrate", pct(r.aprFeesNominal)));

    var line;
    if (r.mode === "flat") {
      line = "Quoted as " + pct(r.flatPct) + " flat a year.";
      if (r.flatPct > 0) line += " The real rate is " + (r.aprFeesNominal / r.flatPct).toFixed(1) + "× the quote.";
    } else if (r.mode === "emi") {
      line = "A flat-rate lender would call this " + pct(r.flatPct) + " a year.";
    } else {
      line = "Quoted as " + pct(r.aprNominal) + " reducing" + (withFees ? "; the fees lift it." : ".") +
        " A flat-rate lender would call this " + pct(r.flatPct) + ".";
    }
    res.appendChild(el("p", null, line));
    res.appendChild(el("p", null, money(r.installment) + " " + A.FREQ[r.freq].adverb + " × " + r.n +
      " · interest " + money(r.totalInterest) + (withFees ? " + fees " + money(r.fees) : "") +
      " · effective annual rate " + pct(r.aprFeesEffective)));
  }

  var ROWS = [
    ["Quoted as", quoted],
    ["Amount borrowed", function (r) { return money(r.principal); }],
    ["Upfront fees & charges", function (r) { return money(r.fees); }],
    ["Cash you actually receive", function (r) { return money(r.net); }],
    ["Installments", function (r) { return money(r.installment) + " × " + r.n + " " + A.FREQ[r.freq].adverb; }],
    ["Total repaid", function (r) { return money(r.totalRepaid); }],
    ["Total interest", function (r) { return money(r.totalInterest); }],
    ["Total cost of credit (interest + fees)", function (r) { return money(r.totalCost); }],
    ["Flat-rate equivalent, a year", function (r) { return pct(r.flatPct); }],
    ["True reducing rate, a year (before fees)", function (r) { return pct(r.aprNominal); }],
    ["APR, fees included", function (r) { return pct(r.aprFeesNominal); }, "total"],
    ["Effective annual rate, fees included", function (r) { return pct(r.aprFeesEffective); }]
  ];

  function renderCompare(results, cmp) {
    clear($compare);
    var cap = el("caption", "sr", "Cost of each offer, side by side");
    var hr = add(el("tr"), el("th"));
    results.forEach(function (r, k) {
      var th = el("th", "num", label(k));
      th.scope = "col";
      if (cmp.best === k) th.appendChild(el("span", "badge", "Lowest cost"));
      hr.appendChild(th);
    });
    var body = el("tbody");
    ROWS.forEach(function (row) {
      var tr = el("tr", row[2] || null);
      var th = el("th", null, row[0]);
      th.scope = "row";
      tr.appendChild(th);
      results.forEach(function (r, k) {
        tr.appendChild(el("td", "num" + (cmp.best === k && row[2] ? " best" : ""), r.errors.length ? "—" : row[1](r)));
      });
      body.appendChild(tr);
    });
    add($compare, cap, add(el("thead"), hr), body);

    var text = "";
    if (cmp.valid === 0) text = "Fill in an offer above to see its true cost.";
    else if (cmp.best === null) text = "Add a second offer to compare — a bank quote on a reducing rate makes a good yardstick.";
    else {
      var b = results[cmp.best], worst = cmp.best;
      results.forEach(function (r, k) { if (!r.errors.length && r.aprFeesEffective > results[worst].aprFeesEffective) worst = k; });
      text = label(cmp.best) + " costs least: " + pct(b.aprFeesNominal) + " APR, fees included.";
      if (worst !== cmp.best) {
        text += cmp.sameTerms
          ? " " + label(worst) + " would cost " + money(results[worst].totalCost - b.totalCost) + " more for the same amount and term."
          : " These offers differ in amount or term, so compare the rates, not the totals.";
      }
    }
    $verdict.textContent = text;
  }

  function renderAmort(results) {
    clear($amPick); clear($amort);
    var valid = [];
    results.forEach(function (r, k) { if (!r.errors.length) valid.push(k); });
    if (!valid.length) { $amNote.textContent = "Nothing to show yet — complete an offer above."; return; }
    if (valid.indexOf(state.sel) < 0) state.sel = valid[0];
    valid.forEach(function (k) {
      var b = el("button", null, label(k));
      b.type = "button";
      b.dataset.sel = k;
      b.setAttribute("aria-pressed", k === state.sel ? "true" : "false");
      $amPick.appendChild(b);
    });

    var r = results[state.sel], unit = A.FREQ[r.freq].unit;
    $amNote.textContent = "Interest each " + unit.toLowerCase() + " is charged on the opening balance at " +
      pct(r.periodRate * 100) + " a " + unit.toLowerCase() + " (" + pct(r.aprNominal) + " a year, before fees). " +
      (r.mode === "reducing" ? "The last installment clears the balance." : "This is the reducing-balance loan your installments really amount to.");

    var hr = el("tr");
    [unit, "Opening balance", "Installment", "Interest", "Principal", "Closing balance"].forEach(function (h, k) {
      var th = el("th", k ? "num" : null, h);
      th.scope = "col";
      hr.appendChild(th);
    });
    var body = el("tbody");
    r.schedule.forEach(function (row) {
      var tr = add(el("tr"), el("td", null, String(row.k)));
      [row.opening, row.payment, row.interest, row.principal, row.closing].forEach(function (v) { tr.appendChild(el("td", "num", money(v))); });
      body.appendChild(tr);
    });
    var foot = add(el("tr"), el("th", null, "Total"), el("td"),
      el("td", "num", money(r.totalRepaid)), el("td", "num", money(r.totalInterest)), el("td", "num", money(r.principal)), el("td"));
    foot.firstChild.scope = "row";
    add($amort, el("caption", "sr", "Amortization table for " + label(state.sel)), add(el("thead"), hr), body, add(el("tfoot"), foot));
  }

  function refresh() {
    var results = state.offers.map(A.compute);
    var cmp = A.compare(results);
    results.forEach(function (r, k) { fillCard(k, r, cmp.best === k); });
    renderCompare(results, cmp);
    renderAmort(results);
    save();
  }

  /* ---------- events ---------- */

  $offers.addEventListener("input", function (e) {
    var t = e.target;
    if (!t.dataset || t.dataset.k == null) return;
    state.offers[+t.dataset.idx][t.dataset.k] = t.value;
    refresh();
  });

  $offers.addEventListener("click", function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    if (t.dataset.rm != null) {
      state.offers.splice(+t.dataset.rm, 1);
      state.sel = 0;
      renderOffers();
    } else if (t.dataset.mode) {
      var idx = +t.dataset.idx, card = t.closest("[data-card]");
      state.offers[idx].mode = t.dataset.mode;
      card.querySelectorAll("[data-mode]").forEach(function (b) { b.setAttribute("aria-pressed", b === t ? "true" : "false"); });
      card.querySelectorAll("[data-show]").forEach(function (n) { n.hidden = n.dataset.show !== t.dataset.mode; });
      refresh();
    }
  });

  $amPick.addEventListener("click", function (e) {
    var t = e.target.closest("[data-sel]");
    if (!t) return;
    state.sel = +t.dataset.sel;
    refresh();
  });

  $add.addEventListener("click", function () {
    if (state.offers.length >= MAX_OFFERS) return;
    state.offers.push(blankOffer(state.offers.length + 1));
    renderOffers();
    var name = $offers.querySelector('[data-card="' + (state.offers.length - 1) + '"] .oname');
    if (name) name.focus();
  });

  var curBtns = document.querySelectorAll("[data-cur]");
  function paintCur() {
    curBtns.forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.cur === state.cur ? "true" : "false"); });
    document.querySelectorAll(".cursym").forEach(function (s) { s.textContent = SYM[state.cur]; });
  }
  curBtns.forEach(function (b) {
    b.addEventListener("click", function () { state.cur = b.dataset.cur; paintCur(); refresh(); });
  });

  document.getElementById("print").addEventListener("click", function () { window.print(); });
  document.getElementById("reset").addEventListener("click", function () {
    var cur = state.cur;
    state = clone(EXAMPLE);
    state.cur = cur;
    renderOffers();
  });

  paintCur();
  renderOffers();
})();
