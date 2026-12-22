# Task: generate the KAN-17 search tests

Use only the **playwright-test-generator** agent, once per test case below, one after the other. Do not use the planner or the healer, and do not write or edit test files yourself.

- Plan: `specs/search.md` (approved by the user)
- Seed file: `tests/seed.spec.ts`
- Site: http://localhost:3000 (the store must already be running)

## Run 1
<test-suite>Search products by name</test-suite>
<test-name>Partial name search ignores case</test-name>
<test-file>tests/search/partial-name-search-ignores-case.spec.ts</test-file>
<seed-file>tests/seed.spec.ts</seed-file>
<body>Copy scenario 1 (steps and expected results) exactly from specs/search.md</body>

## Run 2
<test-suite>Search products by name</test-suite>
<test-name>No match and hidden product are refused</test-name>
<test-file>tests/search/no-match-and-hidden-product-are-refused.spec.ts</test-file>
<seed-file>tests/seed.spec.ts</seed-file>
<body>Copy scenario 2 (steps and expected results) exactly from specs/search.md</body>

## Run 3
<test-suite>Search products by name</test-suite>
<test-name>Empty search searches nothing</test-name>
<test-file>tests/search/empty-search-searches-nothing.spec.ts</test-file>
<seed-file>tests/seed.spec.ts</seed-file>
<body>Copy scenario 3 (steps and expected results) exactly from specs/search.md</body>

## After all three runs
1. Check each new file: does it perform every step and check every expected result from the plan? If something is missing, send it back to the generator with exactly what is missing.
2. Run: `npx playwright test tests/search --reporter=list`
3. Report a table: test, Passed/Failed, one-sentence note. Do not start the healer.
