import { expect, test } from '@playwright/test';

test('login page loads with empty fields and no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    // A logged-out /api/auth/me request intentionally returns 401 and browsers log it.
    if (message.type() === 'error' && !message.text().includes('401')) errors.push(message.text());
  });
  await page.goto('/');
  await expect(page.locator('#login-username')).toBeVisible();
  await expect(page.locator('#login-username')).toHaveValue('');
  await expect(page.locator('#login-password')).toHaveValue('');
  await expect(page.getByRole('button', { name: '登录' })).toBeVisible();
  await expect(page.locator('text=注册')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/e2e-login.png', fullPage: false });
  expect(errors).toEqual([]);
});
