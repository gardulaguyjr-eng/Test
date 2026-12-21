import { expect, test, type Page } from '@playwright/test';

/**
 * Kassen-App gegen die Demo-Bridge (TST-051, ARC-010, OFF-003, OFF-004, POS-016, NFR-007).
 * Jeder Test koppelt ein frisches „Tablet“ (eigener Browser-Kontext, leere IndexedDB).
 */
const PINS: Record<string, string> = { Anna: '2580', Ben: '1397', Chef: '8642' };

async function pair(page: Page) {
  await page.goto('/');
  await page.getByLabel('Code de couplage').fill('demo-0001');
  await page.getByRole('button', { name: 'Coupler' }).click();
  await expect(page.getByRole('heading', { name: 'Qui travaille ?' })).toBeVisible();
}
async function login(page: Page, who: string) {
  await page.getByRole('button', { name: who, exact: true }).click();
  for (const d of PINS[who]!) await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByTestId('floor-plan')).toBeVisible();
}

test('[TST-051] [ARC-010] [POS-008] [POS-016] [NFR-007] Bestellung aufnehmen, senden, auf zweitem Tablet sehen, Storno mit Freigabe', async ({ page, browser }) => {
  await pair(page);
  await expect(page.getByTestId('status-cloud')).toHaveText('Cloud hors ligne');
  await login(page, 'Anna');
  await page.getByTestId('table-1').click();
  await expect(page.getByTestId('order-title')).toContainText('Table 1');

  // Artikel ohne Optionen: ein Tipp, eine Position
  await page.getByRole('button', { name: 'Boissons' }).click();
  await page.getByRole('button', { name: /Bière Démo/ }).click();
  // Pflicht-Modifier: „Ajouter“ erst nach Auswahl der Garstufe
  await page.getByRole('button', { name: 'Plats' }).click();
  await expect(page.getByRole('button', { name: /Tarte Démo/ })).toBeDisabled(); // ausverkauft
  await expect(page.getByRole('button', { name: /^Divers/ })).toHaveCount(0); // offene Artikel folgen (K-39)
  await page.getByRole('button', { name: /Burger Démo/ }).click();
  await expect(page.getByRole('button', { name: 'Ajouter' })).toBeDisabled();
  await page.getByRole('button', { name: 'Saignant' }).click();
  await page.getByRole('button', { name: /Fromage/ }).click();
  await page.getByRole('button', { name: 'Ajouter' }).click();
  await expect(page.getByTestId('order-line')).toHaveCount(2);
  await expect(page.getByTestId('order-total')).toHaveText('24,50\u00a0€'); // 4,50 + 18,50 + 1,50

  // Doppeltipp auf „Senden“ erzeugt genau einen Küchenbon (NFR-007)
  await page.getByRole('button', { name: 'Envoyer en cuisine' }).dblclick();
  await expect(page.getByTestId('order-line').filter({ hasText: 'Envoyé' })).toHaveCount(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByTestId('status-outbox')).toHaveText('Tout est envoyé');

  // Zweites Tablet sieht den belegten Tisch in Echtzeit (ARC-006)
  const ctx2 = await browser.newContext({ viewport: { width: 1180, height: 820 }, locale: 'fr-LU', timezoneId: 'Europe/Luxembourg' });
  const tablet2 = await ctx2.newPage();
  await pair(tablet2);
  await login(tablet2, 'Ben');
  await expect(tablet2.getByTestId('table-1')).toContainText('Occupée');
  await expect(tablet2.getByTestId('table-1')).toContainText('24,50');
  await page.getByRole('button', { name: 'Plan' }).click();
  await page.getByTestId('table-2').click();
  await expect(tablet2.getByTestId('table-2')).toContainText('Occupée');

  // Ben storniert Annas gesendete Position: Freigabe durch Chef nötig (POS-016)
  await tablet2.getByTestId('table-1').click();
  const beer = tablet2.getByTestId('order-line').filter({ hasText: 'Bière Démo' });
  await beer.getByRole('button', { name: 'Annuler' }).click();
  await tablet2.getByLabel('Motif (obligatoire)').fill('Erreur de saisie');
  await tablet2.getByRole('button', { name: 'Annuler l’article' }).click();
  await expect(tablet2.getByRole('dialog', { name: 'Validation par un responsable' })).toBeVisible();
  await tablet2.getByRole('dialog').getByRole('button', { name: 'Chef' }).click();
  for (const d of '0000') await tablet2.getByRole('dialog').getByRole('button', { name: d, exact: true }).click();
  await tablet2.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await expect(tablet2.getByRole('dialog').getByRole('alert')).toHaveText('PIN incorrect.');
  for (const d of PINS.Chef!) await tablet2.getByRole('dialog').getByRole('button', { name: d, exact: true }).click();
  await tablet2.getByRole('dialog').getByRole('button', { name: 'OK', exact: true }).click();
  await expect(tablet2.getByRole('dialog')).toHaveCount(0);
  await expect(beer).toContainText('1 annulé(s)');
  await expect(tablet2.getByTestId('order-total')).toHaveText('20,00\u00a0€');
  await page.getByRole('button', { name: 'Plan' }).click();
  await expect(page.getByTestId('table-1')).toContainText('20,00'); // Anna sieht die Änderung
  await ctx2.close();
});

test('[TST-051] [OFF-003] [OFF-004] [NFR-010] Bridge kurz weg: Befehle bleiben auf dem Gerät, überstehen Neuladen und gehen automatisch raus', async ({ page }) => {
  await pair(page);
  await login(page, 'Anna');
  await page.getByRole('button', { name: 'Terrasse' }).click();
  await page.getByTestId('table-T1').click();
  await page.getByRole('button', { name: 'Boissons' }).click();
  await expect(page.getByRole('button', { name: /Bière Démo/ })).toContainText('5,00'); // Terrassenpreis (CAT-009)

  await page.route('**/lan/v1/commands', (r) => r.abort('connectionfailed'));
  await page.getByRole('button', { name: /Bière Démo/ }).click();
  await page.getByRole('button', { name: /Bière Démo/ }).click();
  await expect(page.getByTestId('order-line')).toHaveCount(2); // sofort sichtbar (NFR-001)
  await expect(page.getByTestId('status-outbox')).toHaveText('2 en attente d’envoi');

  // Tablet lädt neu (z. B. App geschlossen): Warteschlange liegt in IndexedDB
  await page.reload();
  await login(page, 'Anna');
  await expect(page.getByTestId('status-outbox')).toHaveText('2 en attente d’envoi');
  await page.getByRole('button', { name: 'Terrasse' }).click();
  await expect(page.getByTestId('table-T1')).toContainText('10,00');
  await page.unroute('**/lan/v1/commands');
  await expect(page.getByTestId('status-outbox')).toHaveText('Tout est envoyé', { timeout: 20_000 });
  await page.getByTestId('table-T1').click();
  await expect(page.getByTestId('order-line')).toHaveCount(2);
  await expect(page.getByTestId('order-total')).toHaveText('10,00\u00a0€');
});

test('[TST-051] [I18N-001] [AUTH-013] Sprache, falscher Kopplungscode, falsche PIN, Abmelden', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Code de couplage').fill('FALSCH-1');
  await page.getByRole('button', { name: 'Coupler' }).click();
  await expect(page.getByRole('alert')).toHaveText('Code de couplage invalide ou expiré.');
  await pair(page);
  await page.getByRole('button', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { name: 'Wer arbeitet?' })).toBeVisible();
  await page.getByRole('button', { name: 'Ben', exact: true }).click();
  for (const d of '9999') await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('PIN falsch.');
  for (const d of PINS.Ben!) await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.getByTestId('status-bridge')).toHaveText('Bridge verbunden');
  await expect(page.getByRole('button', { name: 'Theke' })).toBeVisible();
  await page.getByRole('button', { name: 'Abmelden' }).click();
  await expect(page.getByRole('heading', { name: 'Wer arbeitet?' })).toBeVisible();
});
