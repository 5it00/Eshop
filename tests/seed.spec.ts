import { test, expect } from '@playwright/test';

test.describe('Test group', () => {
  test('seed', async ({ page }) => {
    // Every agent starts here: the EShop home page (baseURL from playwright.config.ts).
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Welcome to EShop' })).toBeVisible();
  });
});
