# KAN-17 Search products by name: test plan

> Written by the playwright-test-planner agent on 22 Dec 2026. Its browser tools were not connected in that run, so it planned from the KAN-17 acceptance criteria and the store's code and did not open the site. Results marked "(from source)" come from the code and have not been seen on the site yet. Re-run the planner in Claude Code with the playwright-test server approved to get a browser-explored plan.

Base URL: http://localhost:3000
Seed: tests/seed.spec.ts

Assumptions: fresh seed data, not signed in, each scenario starts on a new page at the home page. The tests only browse and search.

Requirements
1. Searching a word shows products whose name contains it, ignoring case.
2. No match shows "No results for '<word>'" and a link back to all products.
3. An empty search searches nothing and the shopper stays on the page.
4. Only visible products appear in results.

## Search products by name

### 1. Partial name search ignores case
Requirements: 1

Steps
1. Open the home page.
2. In the header field "Search products", type `mug` and click "Search".
3. Replace the text with `MUG` and click "Search".
4. Replace the text with `wIrElEsS` and click "Search".

Expected results
- Step 2: the URL is `/products?q=mug` and "Ceramic Mug Set (4)" is listed. It is the only product, with the count "1 product" (from source: seed data).
- Step 3: the same product is listed.
- Step 4: "Wireless Earbuds" and "Wireless Mouse" are listed. They are the only two, with the count "2 products" (from source: seed data).
- Every listed name contains the searched word, ignoring case.

Fails if: a matching product is missing, a non-matching product is listed, or case changes the results.

### 2. No match and hidden product are refused
Requirements: 2, 4

Steps
1. Open the home page.
2. Type `zzzznotaproduct` in "Search products" and click "Search".
3. Click the link back to all products in the empty-results message.
4. Type `Scented Candle` in "Search products" and click "Search".

Expected results
- Step 2: the page shows "No results for 'zzzznotaproduct'" and a link back to all products. No product cards are shown.
- Step 2: the link is labelled "See all products" (from source).
- Step 3: the URL is `/products` and products are listed. "Scented Candle" is not among those shown.
- Step 4: the page shows "No results for 'Scented Candle'" and no product cards. Scented Candle is hidden in the seed data (from source).

Fails if: the message or link is missing, or the hidden product appears.

### 3. Empty search searches nothing
Requirements: 3

Steps
1. Open the home page.
2. Leave "Search products" empty and click "Search".
3. Type three spaces in the field and click "Search".
4. Open `/products?q=mug`.
5. Clear the field and click "Search".
6. Type three spaces in the field and click "Search".

Expected results
- Step 2: the URL stays `/` and "Welcome to EShop" is still visible. No results page or "No results" message appears.
- Step 2: the browser blocks submission because the field is required (from source). Its warning bubble is native, so check the field's `validity.valueMissing` rather than looking for text.
- Step 3: the shopper ends on `/` and nothing is searched. The server does this with a redirect (from source).
- Step 5: the URL stays `/products?q=mug` and the mug result is still shown.
- Step 6: the URL stays `/products?q=mug` and the mug result is still shown. Reading the code, the likely actual result is a redirect to `/products` with all products listed (possible defect).

Fails if: any step runs a search, navigates to another page or drops the current results.

Not covered: requirement 4 for products of sellers who aren't approved (no such sample data; creating it would change data).
