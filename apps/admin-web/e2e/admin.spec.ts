import { expect, test, type Page } from '@playwright/test';
import { totp } from '@boho/auth';

// Fiktive Seed-Daten (keine echten BOHO-Daten); Passwort ist das feste CI-Testpasswort des Test-Harness.
const PASSWORD = 'Testpasswort-nur-fuer-CI-2026';
const OWNER = 'owner@demo-bistro.example.com';
const HOST = 'host@demo-bistro.example.com';
// kleinstes gültiges PNG (1×1 Pixel), nur für den Upload-Test
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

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

test('[AUTH-007] [AUTH-006] [AUD-004] [TST-044] [TBL-002] [PRT-006] [TST-045] [TST-046] [PRT-012] [SEC-011] [GEN-008] [CAT-019] [TST-049] [OFF-009] Owner richtet 2FA ein, prüft Audit-Log, Tischplan, Drucker, Artikelbild und Import', async ({ page }, info) => {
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

  // Tischplan-Editor (TBL-002): Tisch 1 per Tastatur verschieben und gesammelt speichern
  await page.getByRole('link', { name: 'Plan de salle' }).click();
  const table1 = page.locator('[data-table="1"]');
  await expect(table1).toBeVisible();
  await expect(table1).toHaveAttribute('aria-label', /position 60\/60/);
  await table1.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('status').filter({ hasText: /non enregistrée/ })).toBeVisible();
  await page.getByRole('button', { name: 'Enregistrer le plan' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Plan enregistré.' })).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-table="1"]')).toHaveAttribute('aria-label', /position 80\/70/);

  // Neuer Tisch über das Formular; doppelter Name wird übersetzt abgelehnt
  await page.getByRole('button', { name: 'Nouvelle table' }).click();
  const tableForm = page.getByRole('form', { name: 'Table' });
  await tableForm.getByLabel('Nom de la table').fill('2');
  await tableForm.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await tableForm.getByLabel('Nom de la table').fill('E2E');
  await tableForm.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.locator('[data-table="E2E"]')).toBeVisible();

  // Drucker anlegen und als Route der Dessert-Station für die Terrasse setzen (PRT-006, PRT-021)
  await page.getByRole('link', { name: 'Stations et imprimantes' }).click();
  await page.getByRole('button', { name: 'Nouvelle imprimante' }).click();
  const pf = page.getByRole('form', { name: 'Imprimante' });
  await pf.getByLabel('Nom', { exact: true }).fill('Desserts terrasse (fictif)');
  await pf.getByLabel('Adresse IP ou nom d’hôte').fill('192.0.2.40');
  await pf.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('cell', { name: 'Desserts terrasse (fictif)' })).toBeVisible();
  await page.getByRole('row', { name: /dessert/ }).getByRole('button', { name: 'Routage' }).click();
  const rf = page.getByRole('form', { name: /Routage : Desserts/ });
  await rf.getByRole('button', { name: 'Ajouter une route' }).click();
  await rf.getByLabel('Zone').last().selectOption({ label: 'Terrasse' });
  await rf.getByLabel('Imprimante').last().selectOption({ label: 'Desserts terrasse (fictif)' });
  await rf.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('cell', { name: /Terrasse → Desserts terrasse \(fictif\)/ })).toBeVisible();

  // Testseite als Vorschau (PRT-012, PRT-016)
  await page.getByRole('row', { name: /Desserts terrasse \(fictif\)/ }).getByRole('button', { name: 'Page de test' }).click();
  await expect(page.getByTestId('test-page-preview')).toContainText('PAGE DE TEST');
  await expect(page.getByTestId('test-page-preview')).toContainText('192.0.2.40:9100');
  await page.getByRole('button', { name: 'Fermer' }).click();

  // Artikelbild hochladen (SEC-011): Inhalt wird serverseitig geprüft, Vorschau über die Datei-API
  await page.getByRole('link', { name: 'Articles' }).click();
  await page.getByRole('row', { name: /DEMO-SOUP/ }).getByRole('button', { name: 'Modifier' }).click();
  await page.getByLabel('Image', { exact: true }).setInputFiles({ name: 'soupe.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByRole('img', { name: "Image de l'article" })).toBeVisible();
  await expect.poll(() => page.getByRole('img', { name: "Image de l'article" }).evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1);
  await page.getByRole('button', { name: 'Enregistrer' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Enregistré/ })).toBeVisible();
  // ein SVG mit Bild-Endung wird abgelehnt
  await page.getByLabel('Image', { exact: true }).setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') });
  await expect(page.getByRole('main').getByRole('alert')).toContainText('PNG, JPEG, WebP');

  // Katalog exportieren, Datei mit neuem Artikel importieren, Vorschau prüfen, übernehmen (GEN-008, CAT-019)
  await page.getByRole('link', { name: 'Import / export' }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exporter en CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^catalog-\d{4}-\d{2}-\d{2}\.csv$/);
  const file = ['sku;category;name_fr;name_de;name_en;kitchen_name;tax_class;price:Standard', 'E2E-TARTE;Desserts;Tarte E2E;Kuchen E2E;Pie E2E;TARTE E2E;food;6,50', 'DEMO-SOUP;;;;;;;abc'].join('\r\n');
  await page.getByLabel('Fichier').setInputFiles({ name: 'import.csv', mimeType: 'text/csv', buffer: Buffer.from(file) });
  await expect(page.getByTestId('count-error')).toHaveText('1');
  await expect(page.getByRole('cell', { name: /price:Standard: Montant invalide/ })).toBeVisible();
  await expect(page.getByRole('button', { name: "Appliquer l'import" })).toBeDisabled();
  await page.getByRole('button', { name: 'Abandonner' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Import abandonné.' })).toBeVisible();
  await page.getByLabel('Fichier').setInputFiles({ name: 'import.csv', mimeType: 'text/csv', buffer: Buffer.from(file.replace(';abc', ';7,90')) });
  await expect(page.getByTestId('count-create')).toHaveText('1');
  await expect(page.getByTestId('count-update')).toHaveText('1');
  await page.getByRole('button', { name: "Appliquer l'import" }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Import appliqué.' })).toBeVisible();
  await page.getByRole('link', { name: 'Articles' }).click();
  await expect(page.getByRole('cell', { name: 'E2E-TARTE', exact: true })).toBeVisible();

  // Synchronisation: Übersicht der Bridges und Konfliktliste (MON-007, OFF-009)
  await page.getByRole('link', { name: 'Synchronisation' }).click();
  await expect(page.getByRole('heading', { name: 'Local Bridges' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Conflits' })).toBeVisible();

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

test('[SEC-004] Backoffice-Seiten mit Nonce-CSP ohne unsafe-inline für Skripte und ohne CSP-Verstöße', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && /Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  const res = await page.goto('/fr');
  const csp = res!.headers()['content-security-policy'] ?? '';
  const scriptSrc = csp.split(';').map((d) => d.trim()).find((d) => d.startsWith('script-src')) ?? '';
  expect(scriptSrc).toMatch(/'nonce-[A-Za-z0-9+/=]+'/);
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(res!.headers()['x-frame-options']).toBe('DENY');
  // Seite ist interaktiv (Hydration lief trotz strenger CSP)
  await page.getByLabel('E-mail').fill(HOST);
  await page.getByLabel('Mot de passe').fill(PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page).toHaveURL(/\/fr\/overview$/);
  expect(violations).toEqual([]);
});
