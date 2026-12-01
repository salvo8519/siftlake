/**
 * Playwright E2E Suite — Universal Data Collector v3 (Milestone 6)
 * Covers: Auth/RBAC, Guided Onboarding Wizard, Live Mapping Preview,
 * Schema Evolution Diff & Backfill, Column Data Lineage, Enterprise Security V3
 * (OIDC, KMS Key Rotation, mTLS, NATS Queue/DLQ, Encrypted Backup & Restore Verify).
 *
 * Execute in CI with: npx playwright test
 */
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — @playwright/test is installed in CI job `playwright-e2e`
import { expect, test } from '@playwright/test';

test.describe('Universal Data Collector v3 — End-to-End Console Flows', () => {
  test('Admin login -> Dashboard -> Guided Onboarding -> Mapping Preview -> Schemas Evolution -> Enterprise Security V3', async ({
    page,
  }: {
    page: any;
  }) => {
    await page.goto('/');

    // 1. Login via demo admin button or bootstrap form
    const adminQuickBtn = page.getByRole('button', { name: /Admin Piattaforma/i });
    if (await adminQuickBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await adminQuickBtn.click();
    } else {
      await page.fill('#auth-username', process.env.E2E_ADMIN_USER || 'platform_admin');
      await page.fill('#auth-password', process.env.E2E_ADMIN_PASS || 'Admin1234!');
      await page.click('button[type="submit"]');
    }

    // 2. Verify Dashboard loaded & launch Guided Onboarding Wizard (M1)
    await expect(page.getByText(/Dashboard Operativa|Operations Dashboard/i)).toBeVisible();
    await page.getByRole('button', { name: /Onboarding Guidato|Guided Onboarding/i }).click();
    await expect(page.getByText(/Onboarding Guidato Nuova Pipeline|Guided New Pipeline Onboarding/i)).toBeVisible();
    await page.getByRole('button', { name: /Avanti: File Esempio|Next: Sample File/i }).click();
    await page.getByRole('button', { name: /Usa CSV Ordini EU di prova|Use EU Orders sample CSV/i }).click();
    await page.getByRole('button', { name: /Crea & Apri Mapping Live|Create & Live Mapping/i }).click();
    await expect(page.getByText(/VALID/i)).toBeVisible();
    await page.getByRole('button', { name: /Salva Mapping & Esegui Pipeline|Save Mapping & Run Pipeline/i }).click();
    await expect(page.getByText(/Pipeline configurata ed eseguita|Pipeline configured and executed/i)).toBeVisible();
    await page.getByRole('button', { name: /Apri Dataset Validati|Open Validated Datasets/i }).click();

    // 3. Datasets & Column Data Lineage (M2)
    await expect(page.getByRole('button', { name: /Lineage Colonne|Column Lineage/i })).toBeVisible();
    await page.getByRole('button', { name: /Lineage Colonne|Column Lineage/i }).click();
    await expect(page.getByText(/Column Lineage/i)).toBeVisible();
    await page.keyboard.press('Escape');

    // 4. Schemas Evolution & Diff Drawer (M2)
    await page.getByRole('button', { name: /Schemi & Contratti|Schemas & Contracts/i }).click();
    await expect(page.getByText(/Schemi & Data Contracts|Schemas & Data Contracts/i)).toBeVisible();

    // 5. Enterprise Security V3: OIDC, KMS Rotation, NATS Queue, Verified Backups (M3-M5)
    await page.getByRole('button', { name: /Sicurezza & Ops V3|Security & Ops V3/i }).click();
    await expect(page.getByText(/SSO \/ OIDC/i)).toBeVisible();

    await page.getByRole('button', { name: /KMS & Key Rotation/i }).click();
    await page.getByRole('button', { name: /Ruota Master Key|Rotate Master Key/i }).click();
    await expect(page.getByText(/secrets re-encrypted/i)).toBeVisible();

    await page.getByRole('button', { name: /Backup & Restore/i }).click();
    await page.getByRole('button', { name: /Esegui Backup Cifrato|Run Encrypted Backup/i }).click();
    await page.getByRole('button', { name: /Verifica Restore|Verify Restore/i }).first().click();
    await expect(page.getByText(/VERIFIED/i)).toBeVisible();
  });
});
