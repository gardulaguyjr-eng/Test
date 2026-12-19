import { expect, test, type Page } from '@playwright/test';
import { totp } from '@boho/auth';

// Fiktive Seed-Daten (keine echten BOHO-Daten); Passwort ist das feste CI-Testpasswort des Test-Harness.
const PASSWORD = 'Testpasswort-nur-fuer-CI-2026';
const OWNER = 'owner@demo-bistro.example.com';
const HOST = 'host@demo-bistro.example.com';

async function credentials(page: Page, email: string, password = PASSWORD) {
  await page.goto('/fr');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Se connecter' }).click();
}

test.describe.configure({ mode: 'serial' });

test('[AUTH-002] [I18N-003] falsches Passwort zeigt eine übersetzte Fehlermeldung', async ({ page }) => {
  await credentials(page, HOST, 'falsches-Passwort-123');
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
  await expect(page.getByRole('main').getByRole('alert')).not.toContainText('AUTH_');
});

test('[AUTH-007] [AUTH-006] [AUD-004] Owner richtet 2FA ein, sieht Benutzer und prüft das Audit-Log', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'Einrichtung nur einmal je Datenbank möglich');
  await credentials(page, OWNER);
  const secret = (await page.getByTestId('mfa-secret').textContent())!.trim();
  await page.getByLabel(/code à 6 chiffres/i).fill(totp(secret));
  await page.getByRole('button', { name: /activer/i }).click();
  await expect(page.getByTestId('recovery-codes').locator('li')).toHaveCount(10);
  await page.getByRole('button', { name: /continuer/i }).click();

  await expect(page).toHaveURL(/\/fr\/overview$/);
  await expect(page.getByRole('banner')).toContainText('Bistro Démo');
  await expect(page.getByTestId('permissions')).toContainText('user.manage');

  await page.getByRole('link', { name: 'Utilisateurs' }).click();
  await expect(page.getByRole('cell', { name: HOST })).toBeVisible();

  await page.getByRole('link', { name: "Journal d'audit" }).click();
  await expect(page.getByRole('cell', { name: 'auth.mfa.enabled' }).first()).toBeVisible();
  await page.getByRole('button', { name: /vérifier/i }).click();
  await expect(page.getByRole('status').filter({ hasText: /intacte/i })).toBeVisible();

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
});

test('[PERM-001] [I18N-001] [ARC-013] [NFR-013] Host sieht nur erlaubte Bereiche; Sprachwechsel auf Deutsch', async ({ page }) => {
  await credentials(page, HOST);
  await expect(page).toHaveURL(/\/fr\/overview$/);
  const nav = page.getByRole('navigation');
  await expect(nav.getByRole('link', { name: 'Sessions' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Utilisateurs' })).toHaveCount(0);
  await expect(nav.getByRole('link', { name: "Journal d'audit" })).toHaveCount(0);

  await page.goto('/fr/users');
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();

  await page.goto('/fr/overview');
  await page.getByRole('banner').getByLabel('Langue').selectOption('de');
  await expect(page).toHaveURL(/\/de\/overview$/);
  await expect(page.getByRole('heading', { name: 'Übersicht' })).toBeVisible();
});

test('[AUTH-012] Sitzungen anzeigen und überall abmelden', async ({ page }) => {
  await credentials(page, HOST);
  await page.getByRole('link', { name: 'Sessions' }).click();
  await expect(page.getByText('Cette session')).toBeVisible();
  await page.getByRole('button', { name: /partout/i }).click();
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
  await page.goto('/fr/overview');
  await expect(page.getByRole('button', { name: 'Se connecter' })).toBeVisible();
});
