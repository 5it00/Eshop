# EShop: notes for Claude Code

- Online store, cash on delivery only. Plain Node.js (>= 22.13) with **no npm dependencies**: `node:http`, `node:sqlite`, `node:crypto`. Keep it dependency-free unless the user asks otherwise.
- Start: `npm start` (port 3000). Fresh data: stop the server, then `npm run reset`.
- Requirements live in Jira site drkwady.atlassian.net, project **KAN**: Epics KAN-4 (Accounts), KAN-12 (Catalog), KAN-13 (Cart), KAN-14 (Checkout & Orders), KAN-15 (Admin). Epic KAN-35 (Marketplace Sellers, stories KAN-36 to KAN-41). Stories KAN-5 to KAN-41 hold the acceptance criteria (Given/When/Then). Every route file names the stories it implements.
- Shopper-facing product queries must use `VISIBLE` from `src/db.js` (hides hidden products and products of sellers who aren't approved).
- Money is integer cents. Order statuses and allowed moves are in `src/orders.js`.
- Every POST form must include `csrfField(ctx)`. Escape all output with `h()`. Use parameterized SQL only.
- Emails go to `outbox/` as text files (see `src/mailer.js`).
- Browser testing: follow the playwright-agents-n8n skill. Use only the planner, generator and healer agents, with the Jira acceptance criteria as requirements and the base URL http://localhost:3000.
