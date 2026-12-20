import { expect, test } from '@playwright/test';
import { totp } from '@boho/auth';

// Fiktive Seed-Daten (Katalog „Bistro Démo“, DEC-054); keine echten BOHO-Daten.
const PASSWORD = 'Testpasswort-nur-fuer-CI-2026';
const MANAGER = 'manager@demo-bistro.example.com';

test.describe.configure({ mode: 'serial' });

test('[TST-043] [CAT-002] [CAT-009] [CAT-010] [GEN-007] Manager pflegt Artikel und prüft Preise im Backoffice', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '2FA-Einrichtung nur einmal je Datenbank möglich');
  await page.goto('/fr');
  await page.getByLabel('E-mail').fill(MANAGER);
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  const secret = (await page.getByTestId('mfa-secret').textContent())!.trim();
  await page.getByLabel(/code à 6 chiffres/i).fill(totp(secret));
  await page.getByRole('button', { name: /activer/i }).click();
  await page.getByRole('button', { name: /continuer/i }).click();

  // Artikelliste aus dem fiktiven Katalog, Suche und Allergene
  const nav = page.getByRole('navigation');
  await nav.getByRole('link', { name: 'Articles' }).click();
  await expect(page.getByRole('cell', { name: 'Burger Démo' })).toBeVisible();
  await page.getByLabel(/Rechercher/).fill('DEMO-CURRY');
  await expect(page.getByRole('cell', { name: 'Curry de légumes' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Burger Démo' })).toHaveCount(0);
  await page.getByLabel(/Rechercher/).fill('');

  // Neuen Artikel anlegen: Pflichtsprachen, Allergen, Kennzeichnung
  await page.getByRole('button', { name: 'Nouvel article' }).first().click();
  const form = page.locator('form');
  const names = form.getByRole('group', { name: 'Nom' }).first();
  await names.getByLabel('Français').fill('Tarte du jour');
  await names.getByLabel('Deutsch').fill('Tagestarte');
  await names.getByLabel('English').fill('Tart of the day');
  await form.getByLabel('Nom sur le bon cuisine').fill('TARTE');
  await form.getByLabel('SKU').fill('E2E-TART');
  await form.getByRole('checkbox', { name: 'Lait' }).check();
  await form.getByRole('checkbox', { name: 'Végétarien' }).check();
  await form.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Enregistré' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Tarte du jour' })).toBeVisible();
  await page.locator('summary', { hasText: 'Historique des modifications' }).click();
  await expect(page.getByText('product.created')).toBeVisible();

  // Preisprüfung: Happy Hour (Mittwoch 17:30 lokal) für das Bier
  await nav.getByRole('link', { name: 'Prix' }).click();
  await expect(page.getByRole('cell', { name: 'Happy Hour' })).toBeVisible();
  await page.getByLabel('Articles').selectOption({ label: 'Bière pression' });
  await page.getByLabel('Date et heure').fill('2027-03-03T17:30');
  await page.getByRole('button', { name: 'Calculer' }).click();
  await expect(page.getByText('3,00 €')).toBeVisible();
  await expect(page.getByText('19,50 %')).toBeVisible();
});
