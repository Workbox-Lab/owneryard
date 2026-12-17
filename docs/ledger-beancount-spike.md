# Beancount file ledger spike (M27)

`packages/ledger-beancount` implements a `LedgerAdapter` subset by writing one
plain text file, `books.beancount`, and reading that file back. Reports are
computed in this package. Nothing in this repository runs Beancount, installs
it, or links to it. The desktop app is unchanged.

Francois decides whether to adopt it. This note is the evidence.

## What the file contains

The file uses a small set of plain-text directives this package both writes
and reads: `option`, `open`, `custom`, and a `*` transaction with metadata and
postings. Amounts in the postings are two-decimal numbers. One minor unit is
1/100, the same scale as the Bigcapital HTTP adapter. The metadata keeps the
integer minor units, the customer, the tax rate, and the lines. On load, the
postings are checked against those integers. A file this package did not write
is rejected.

Customers, invoices, payments, and expenses are idempotent on their reference.
Opening the same directory in a new process reads the same rows. An exclusive
invoice of 10 × 85000 minor units at 1500 basis points is 850000 net, 127500
tax, and 977500 total. The file shows `8500.00`, `1275.00`, and `9775.00`, and
the postings sum to zero.

## GPL boundary

Beancount is GPL-2.0. This repository stays MIT.

- Beancount is not a dependency and its source is not in the tree.
- The package does not spawn a process and does not call an external query tool.
- The parser is ours. It is not a general Beancount loader.
- The text file is data. A later, separate Beancount process could be pointed
  at a file. This package does not start that process.

`NOTICE.md` states the same boundary.

## Parity with the v0 flows (§3)

| Flow | What this adapter does | Gap |
|---|---|---|
| 3.1 Invoice by chat | Finds or creates a customer, posts an invoice, returns it after a restart, and marks it sent. The example totals above match the flow's arithmetic. | Proposals, approval, and the screen are outside the ledger. There is no post-commit call to a second system. |
| 3.2 Slip | Posts an expense with input tax and an expense account. | `attachDocument` throws. The slip file is not stored. Duplicate detection and categorisation rules are not this package. |
| 3.3 Bank reconcile | Nothing. | `importBankLines`, `listUncategorised`, `categorise`, `match`, and `createReconciliation` throw. There is no uncategorised-bank workflow. |
| 3.4 VAT201 draft | `salesTaxLiability` sums output tax and subtracts input tax, by the rate code on each line. | That is not a VAT201 field table, an evidence check, or a locked period. `lockPeriod` throws. |
| 3.5 Accountant reads | Profit and loss (income, expense, net), cash flow (payments in, expenses out), balance sheet (receivable and cash), and receivable aging. | These are the same narrow tables as the memory adapter. They are not a full set of statements, and they have not had an accountant review. |
| 3.6 Approvals inbox | Not a ledger concern. | Unchanged. |

## What is missing

- Bank import, categorisation, matching, and reconciliation.
- Document attachments.
- Period lock.
- A full chart, equity, and a cash account that is not "payments minus expenses".
- Currencies whose minor unit is not 1/100.
- Any accountant review of the postings.
- A connection to the desktop sidecar. M27 does not wire one.

## Recommendation

**No-go.** Do not adopt this as the v0 local ledger, and do not wire it in M28. The plan adopts the Beancount path only when the §3 flows have parity and an accountant has reviewed it. Bank reconciliation and period lock are missing, and that review has not happened. The file adapter can stay in the repo as a spike.
