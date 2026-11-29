---
description: Update JARVIS Finances from a pasted ChatGPT/Plaid account list (and optional credit report)
---
Dwight pasted his account list (and maybe a credit report) below. Update Finances:
1. Edit `lib/finance-import.ts`: match each account to its existing `key` by institution + last four
   (add new accounts with a new kebab-case key). Set `current`, `available`, `limit` (null if unknown),
   `last4`, `dataSource: "PLAID"` (or `"MANUAL"` for screenshots), `balanceAsOf`/`balanceUpdatedAt` =
   now in ISO, and a short `note` with the source and date. Cards/loans: `current` = amount owed.
   Never guess an APR, minimum or due date; values the paste calls outdated go in `note`, not the fields.
   Keep accounts that aren't in the paste unchanged. RBFCU Platinum Premier stays AUTHORIZED_USER.
2. Set top-level `asOf` to now and update `source`/`note`. (A different import always replaces the stored one.)
3. Credit report pasted? Update `lib/finance-credit.ts` (score, model, bureau, date, cards, late, past due).
4. Print `financeTotals(FINANCE_IMPORT.accounts)` and the plan's primary move, then run `/ship`.
5. Tell Dwight net worth, cash (and available), debt, and JARVIS's next move.

$ARGUMENTS
