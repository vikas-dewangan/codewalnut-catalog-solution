import { test, expect } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

async function loginAs(page, username, password) {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'SearchHub Catalog' })).toBeVisible();
  await page.fill('#username', username);
  await page.fill('#password', password);
  await page.getByRole('button', { name: 'Sign In' }).click();
  await expect(page.locator('.navbar-brand')).toContainText('SearchHub Catalog');
}

test('viewer login, search, and pagination', async ({ page }) => {
  await loginAs(page, 'viewer', 'ViewerDemo123!');
  await expect(page.locator('.role-badge')).toHaveText('VIEWER');

  await page.fill('#searchQuery', 'alpha');
  await page.selectOption('#categorySelect', 'TOOLS');

  const rows = page.locator('table tbody tr');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator('td').first()).toHaveText('FIX-001');
  await expect(rows.nth(1).locator('td').first()).toHaveText('FIX-002');
  await expect(rows.nth(2).locator('td').first()).toHaveText('FIX-003');
  await expect(page.locator('table tbody')).not.toContainText('FIX-004');

  await expect(page.getByText(/3 results found/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hide' })).toHaveCount(0);
});

test('invalid credentials show error', async ({ page }) => {
  await page.goto('/');
  await page.fill('#username', 'viewer');
  await page.fill('#password', 'wrongpassword');
  await page.getByRole('button', { name: 'Sign In' }).click();

  await expect(page.getByRole('alert')).toContainText('Invalid username or password');
});

test('regex query returns zero results', async ({ page }) => {
  await loginAs(page, 'viewer', 'ViewerDemo123!');
  await page.fill('#searchQuery', '.*');

  await expect(page.getByText('No active products match your search.')).toBeVisible();
});

test('admin can hide product and subsequent search excludes it', async ({ page, request }) => {
  // Ensure clean state before test
  const loginRes = await request.post('http://localhost:8081/api/auth/login', {
    data: { username: 'admin', password: 'AdminDemo123!' },
  });
  const { accessToken } = await loginRes.json();

  try {
    await loginAs(page, 'admin', 'AdminDemo123!');
    await expect(page.locator('.role-badge')).toHaveText('ADMIN');

    await page.fill('#searchQuery', 'alpha');
    await page.selectOption('#categorySelect', 'TOOLS');

    const rows = page.locator('table tbody tr');
    await expect(rows).toHaveCount(3);
    await expect(page.getByRole('button', { name: 'Hide' })).toHaveCount(3);

    await rows.nth(0).getByRole('button', { name: 'Hide' }).click();

    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator('td').first()).toHaveText('FIX-002');
  } finally {
    // Restore FIX-001 visibility for repeatability
    await request.patch('http://localhost:8082/api/products/FIX-001/visibility', {
      headers: { Authorization: `Bearer ${accessToken}` },
      data: { active: true },
    });
  }
});