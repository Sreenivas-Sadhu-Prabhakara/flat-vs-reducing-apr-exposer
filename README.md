# Flat-vs-Reducing APR Exposer

Lenders quote a **flat rate** or a comfortable **installment**, so a small business cannot
see what a loan, BNPL plan or advance really costs. This single-page tool turns the quote
into the **true reducing-balance APR**, the total interest, a full **amortization table**,
and a **side-by-side comparison** of up to four offers.

Live: <https://sreenivas-sadhu-prabhakara.github.io/flat-vs-reducing-apr-exposer/>

Part of **[Open MSME](https://sreenivas-sadhu-prabhakara.github.io/openmsme/)** — free,
open-source tools for micro and small businesses in India and the Philippines (MSME-213).

## What it does

For each offer you enter the amount borrowed, the number of installments, how often you
repay (monthly, fortnightly, weekly, daily), any upfront fees, and **one** of:

- a **flat rate** (per year or per month) — interest charged on the full amount for the whole term;
- the **installment amount** — when the lender only tells you the EMI;
- a **reducing-balance rate** — a bank-style quote, useful as the yardstick.

It then shows:

| Figure | How it is worked out |
|---|---|
| Installment and total repaid | Flat: `(principal + principal × rate × term) ÷ n`. Reducing: the level-payment formula. EMI: as entered. |
| Total interest, total cost of credit | Total repaid − principal; plus upfront fees. |
| Flat-rate equivalent | Total interest ÷ principal ÷ years — what a flat-rate lender would call the loan. |
| True reducing rate | The one rate per period at which the installments exactly repay the principal (internal rate of return), × periods a year. |
| APR, fees included | The same search against the cash you actually received (principal − upfront fees). |
| Effective annual rate | The period rate compounded over a year: `(1 + i)^m − 1`. Used to rank offers that repay at different intervals. |
| Amortization table | Every installment split into interest and principal, with opening and closing balance. |

Example: ₹1,00,000 for 12 months at “10% flat” is ₹9,166.67 a month and ₹10,000 interest —
a true reducing-balance rate of **17.97%**. A genuine 10% reducing loan would cost ₹5,499.05.

## Who it's for

Any MSME owner comparing a bank term loan, an NBFC or fintech loan, supplier finance, a BNPL
plan or a daily-collection advance — and anyone who has been quoted “only 1.5% a month”.

## The named rules it implements

The tool applies no statutory rate, cap or threshold; every number is your own input. It
computes the disclosures that these rules require lenders to give you, so you can check them.

| Where | Rule | What the tool does with it |
|---|---|---|
| India | RBI circular “Key Facts Statement (KFS) for Loans & Advances”, 15 April 2024 — APR including all charges, with APR computation and amortization schedule, for retail and MSME term loans | Computes an all-in APR and an amortization schedule from the quote |
| India | RBI “Guidelines on Digital Lending”, 2 September 2022 (and the RBI directions that carry them forward) — all-inclusive cost disclosed as an APR | Treats upfront fees as part of the cost of credit |
| Philippines | Republic Act No. 3765, Truth in Lending Act — finance charge in pesos and as a simple annual rate on the outstanding unpaid balance | Shows the finance charge and the rate on the outstanding balance |
| Philippines | BSP Circular No. 730, series of 2011 — effective interest rate by discounted cash flow on net proceeds | Uses the same discounted-cash-flow method; shows nominal APR and compounded effective annual rate |

Which lenders and loans each rule covers, and exactly how a disclosure must annualise the
rate (nominal or compounded), change over time — **check current rules**. The page shows both.

## Install and run

It is a static page: no build step, no dependencies, no network calls.

```sh
git clone https://github.com/Sreenivas-Sadhu-Prabhakara/flat-vs-reducing-apr-exposer.git
cd flat-vs-reducing-apr-exposer
python3 -m http.server 20213      # then open http://localhost:20213/
node --test                       # runs test/apr.test.cjs against assets/apr.js
```

Layout: `index.html` (page) · `assets/apr.js` (pure logic, also a CommonJS module) ·
`assets/app.js` (page wiring) · `test/apr.test.cjs` (tests) · shared Open MSME styles in `assets/`.

Offers are saved only in your browser's local storage. Nothing leaves your machine.

## Scope and accuracy

- **Money is integer paise/centavos (BigInt)** — never binary floats. Only the rate search
  uses floating point, because a rate is not money; its result is quantised before it
  touches any currency figure.
- **Assumes** equal, evenly spaced installments, the first one a full period after
  disbursal; a year of 12 months / 26 fortnights / 52 weeks / 365 daily installments;
  upfront fees deducted on day one. A flat-rate total is split into equal installments
  rounded to the paisa, the last one absorbing the rounding.
- **Flat-rate and EMI quotes:** the balance after each installment is the value of the
  remaining installments at the true rate, so a row's interest can differ from
  “opening balance × rate” by a paisa or two. **Reducing-rate quotes** roll the balance forward
  at the entered rate and the last installment clears it.
- **Does NOT model:** moratoriums, balloon or bullet payments, advance installments,
  security deposits, floating rates, daily-reducing vs monthly-reducing conventions,
  prepayment or late charges, GST on interest or fees as a separate line (include it in
  the fees you enter), step-up or seasonal schedules, or fees charged later in the term.
- **Does NOT** produce a Key Facts Statement or a Truth in Lending disclosure, check whether
  a lender is regulated, or judge whether a rate is lawful. It does not convert currencies.
- Decisions made for this build: up to four offers; up to 1,200 installments; offers are
  ranked by effective annual rate including fees; the headline figure is the nominal APR
  because that is the number a bank's “reducing rate” quote is comparable with.

It is a check on a quote, not financial or legal advice. Ask the lender for the written
APR or effective interest rate and the repayment schedule before you sign.

MIT licensed.
