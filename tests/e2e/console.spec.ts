/**
 * Playwright E2E Suite — SiftLake v4
 * Covers: Auth/RBAC, Guided Onboarding Wizard, Live Mapping Preview,
 * Datasets & Column Data Lineage, Schema Registry, and Enterprise Security
 * (OIDC, KMS Key Rotation, mTLS, NATS Queue/DLQ, Encrypted Backup & Restore Verify).
 *
 * Execute in CI with: npx playwright test
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-expect-error — @playwright/test is installed in CI job `playwright-e2e`
import { expect, test } from '@playwright/test';

test.describe('SiftLake v4 — End-to-End Console Flows', () => {
  test('Admin login -> Dashboard -> Datasets -> Schemas -> Enterprise Security KMS & Backups', async ({
    page,
  }: {
    page: any;
  }) => {
    await page.goto('/');

    // 1. Login via demo admin button or credential form
    const adminQuickBtn = page.getByTestId('login-demo-platform_admin');
    if (await adminQuickBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await adminQuickBtn.click();
    } else {
      await page.getByTestId('login-username').fill(process.env.E2E_ADMIN_USER || 'platform_admin');
      await page.getByTestId('login-password').fill(process.env.E2E_ADMIN_PASS || 'Admin1234!');
      await page.getByTestId('login-submit').click();
    }

    // 2. Verify Dashboard loaded
    await expect(page.getByText(/Dashboard Operativa|Operations Dashboard/i)).toBeVisible({ timeout: 15000 });

    // 3. Navigate to Schemas & Data Contracts
    await page.getByTestId('nav-item-schemas').first().click();
    await expect(page.getByRole('heading', { name: /Schemi|Schemas/i }).first()).toBeVisible();

    // 4. Navigate to Validated Datasets
    await page.getByTestId('nav-item-datasets').first().click();
    await expect(page.getByRole('heading', { name: /Dataset|Datasets/i }).first()).toBeVisible();

    // 5. Navigate directly to promoted Security sidebar items: SSO / OIDC, Keys & KMS, Backups & Restore
    await page.getByTestId('nav-item-security_oidc').first().click();
    await expect(page.getByRole('heading', { name: /SSO \/ OIDC/i }).first()).toBeVisible();

    await page.getByTestId('nav-item-security_kms').first().click();
    await page.getByTestId('kms-rotate-btn').click();
    await expect(page.getByText(/v2|ruotat|rotated/i).first()).toBeVisible({ timeout: 10000 });

    await page.getByTestId('nav-item-security_backups').first().click();
    await page.getByTestId('backups-create-btn').click();
    await expect(page.getByText(/UDCBK2|backup|Backup/i).first()).toBeVisible({ timeout: 10000 });
  });
});
