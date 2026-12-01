# What is in this zip — and what is not

## In this zip and verified (23 + 13 + 18 browser checks, 20 + 7 unit checks pass)
Datamesolution Finance 2.0 — the rebranded, offline-first personal finance app: dashboard (with the new **Income / Spent / Set aside chips**:
green, red, white, each bordered), transactions (add/edit/delete/search/filter/CSV), AI quick entry, forecasts, health score, insights,
budgets, savings goals, AI Coach (on-device, optional Claude), authentication, offline mode + sync, installable PWA.

**New in this build:** Reports now have **Weekly / Monthly / Custom range** views. Custom range lets you pick a preset (today … this year)
or exact dates, group the chart by day/week/month, compare with the previous period, see a category breakdown, highlights, biggest
expenses, and export that period to CSV. Weekly and monthly summaries and charts are kept.

## In this zip but NOT wired into the app yet (`/shared`)
An accounting library written for the business features: integer-kobo money, reporting periods, business accounting engine
(sales, credit, partial payments, reversals, overdue, interest, loans, transfers, profit, cash position), record builders with validation,
and reminder/notification rules. It runs (a smoke check gives correct revenue / owed / cash figures) but its full test suite
was lost in a sandbox reset and has not been re-run.

## NOT in this zip (needs to be built again)
Business workspaces, sales, expenses, customers, credit & loans, reminders, business reports, the workspace-aware AI assistant,
the public landing page and WhatsApp integration. These were built and tested in an earlier working session, but the working
folder was destroyed by a sandbox reset before it was zipped, so they are not in this package. Everything above "NOT in this zip"
should be considered **not delivered**.
