# BOHO OS – Datenmodell

Stand: 2026-12-19 · Status: **Entwurf** · Das Prisma-Schema entsteht in Phase 1 und
wächst je Phase über versionierte Migrationen. Dieses Dokument wird mit jeder
Migration aktualisiert.

## 1. Modellregeln (DB)

| ID | Prio | Regel | Phase |
|---|---|---|---|
| DB-001 | MUST | Primärschlüssel `id` als UUIDv7 (zeitlich sortierbar, auf Geräten offline erzeugbar). | 1 |
| DB-002 | MUST | `tenantId` in jeder betrieblichen Tabelle, als erste Spalte in zusammengesetzten Indizes. Ausnahmen: globaler Permission-Katalog, Allergen-Katalog, Systemrollen-Vorlagen. | 1 |
| DB-003 | MUST | Zeitpunkte als `timestamptz` (UTC). Fachliche Tageszuordnung über `businessDate` (Datum), berechnet in der Standort-Zeitzone mit Tagesgrenze (GEN-003). | 1 |
| DB-004 | MUST | Geldbeträge als Ganzzahl in Cent: `Int` für Einzelbeträge, `BigInt` für Summen und Salden. Keine Fließkommazahlen für Geld, Mengen oder Steuersätze. | 1 |
| DB-005 | MUST | Steuersätze und Prozentwerte als ganzzahlige Basispunkte (1 % = 100). | 1 |
| DB-006 | MUST | Lager- und Rezeptmengen als `Decimal(14,4)`; verkaufte Mengen als `Int` bzw. Bruchteil über Zähler/Nenner beim Teilen. | 1/6 |
| DB-007 | MUST | Finanz- und Ledger-Tabellen sind **append-only**: Die Anwendungsrolle hat kein `UPDATE`/`DELETE`; zusätzlich lehnen Trigger Änderungen ab. Liste: §3.6, §3.7, AuditLog, DomainEvent, StockMovement, TimeEntry. | 1/3 |
| DB-008 | MUST | Veränderliche Objekte haben `version Int` für optimistische Sperren. | 1 |
| DB-009 | MUST | Standardfelder: `createdAt`, `createdBy`, `updatedAt`, `updatedBy`; offline erzeugbare Datensätze zusätzlich `sourceDeviceId`, `sourceEventId` (eindeutig). | 1 |
| DB-010 | MUST | Schemaänderungen nur über versionierte Prisma-Migrationen; destruktive Änderungen nur nach Expand/Contract-Muster und mit vorherigem Backup (OPS-004). | 1 |
| DB-011 | MUST | Stammdaten werden archiviert (`archivedAt`), nicht gelöscht, sobald sie referenziert sind. | 1 |
| DB-012 | MUST | Übersetzbare Felder als JSON-Spalte `{ "fr": …, "de": …, "en": …, "lb": … }`, validiert mit Zod. | 1 |
| DB-013 | MUST | Belege speichern **Snapshots** (Name, Preis, Steuersatz, Kundendaten) zum Ausstellungszeitpunkt, damit spätere Stammdatenänderungen sie nie verändern. | 3 |
| DB-014 | MUST | Sensible Felder (Gesundheitsdaten, TOTP-Geheimnisse, Gutscheincodes) werden auf Anwendungsebene verschlüsselt gespeichert (SEC-009). | 1/3/4 |
| DB-015 | MUST | Row-Level-Security-Policies auf allen Tabellen mit `tenantId` (SEC-024). | 1 |
| DB-016 | MUST | Salden (Gutschein, Anzahlung, Lager, Kasse) sind immer aus Bewegungen berechenbar; zwischengespeicherte Salden sind nur Cache und werden in Tests gegen die Bewegungen geprüft. | 3 |
| DB-017 | MUST | Bridge-Schema (SQLite) ist eine Teilmenge des Cloud-Modells für den laufenden Betrieb; Feldnamen und IDs sind identisch. | 2 |

## 2. Übersicht der Domänen

```mermaid
flowchart LR
  ORG[Organisation\nTenant, Location, Area, Setting] --> IAM[Identität & Rechte\nUser, Employee, Role, Device, Session]
  ORG --> CAT[Katalog\nProduct, Modifier, PriceList, TaxClass]
  ORG --> FLR[Tischplan\nTable, TableCombination]
  CAT --> ORD[Bestellung\nOrder, OrderLine, KitchenTicket, PrintJob]
  FLR --> ORD
  ORD --> FIN[Finanzen\nInvoice, Payment, CashSession, ZReport]
  FIN --> LED[Ledger\nVoucher, Deposit]
  ORG --> RSV[Reservierung\nService, Reservation, Waitlist]
  RSV --> GST[Gäste & Datenschutz\nGuest, Consent, DSR]
  RSV --> ORD
  ORG --> EVT[Events\nEventRequest, EventOffer]
  CAT --> STK[Lager\nIngredient, Recipe, StockMovement]
  STK --> PLN[Produktion\nProductionTask]
  ALL[(DomainEvent-Journal\nAuditLog)]
```

## 3. Entitäten

Felder in Kurzform; Standardfelder (DB-009) und `tenantId` sind nicht wiederholt.

### 3.1 Organisation

| Entität | Wichtige Felder |
|---|---|
| Tenant | name, legalName, vatNumber, rcsNumber, address, currency (`EUR`), defaultLocale, status |
| Location | name, address, timezone (`Europe/Luxembourg`), businessDayCutoff |
| Area | locationId, name (i18n), type (INDOOR/VERANDA/TERRACE/GARDEN/OTHER), capacity, weatherDependent, isOpen |
| Setting | locationId?, key, value (JSON, Zod-Schema je key), validFrom |
| NumberSequence | locationId, documentType, prefix, nextValue, **issuer** (BRIDGE/CLOUD), issuerId (Bridge-Device-ID oder null) |
| NumberAllocation | sequenceId, value, documentType, documentId, allocatedAt – lückenloser Nachweis |

### 3.2 Identität, Rechte, Geräte

| Entität | Wichtige Felder |
|---|---|
| User | email, passwordHash, totpSecretEnc, totpEnabled, recoveryCodesHash[], status, failedAttempts, lockedUntil, locale |
| Membership | userId, locationIds[], active, validUntil (für TEMPORARY_STAFF) |
| Employee | userId?, displayName, pinHash, pinFailedAttempts, pinLockedUntil, active |
| Role | key, name (i18n), isSystemTemplate |
| Permission (global) | key, description (i18n) |
| RolePermission | roleId, permissionKey, constraints (JSON, z. B. `{ "maxDiscountBp": 1000 }`) |
| MembershipRole | membershipId, roleId |
| Device | locationId, type (POS/KDS/BRIDGE/ADMIN), name, publicKey, status, pairedAt, lastSeenAt, revokedAt, appVersion |
| Session | userId?, employeeId?, deviceId?, refreshTokenHash, familyId, expiresAt, revokedAt, ipTruncated |
| AuditLog | siehe SECURITY.md AUD-001 |

### 3.3 Katalog, Preise, Steuern

| Entität | Wichtige Felder |
|---|---|
| TaxClass | key, name (i18n), isTaxable |
| TaxRate | taxClassId, saleContext (DINE_IN/TAKEAWAY/ANY), rateBp, validFrom, validTo |
| Category | parentId?, name (i18n), sortOrder, color |
| Product | categoryId, type (SIMPLE/MENU/GIFT_VOUCHER/DEPOSIT/OPEN_ITEM), name (i18n), kitchenName, sku, barcode?, taxClassId, defaultCourseId?, productionStationId?, allergenKeys[], labelKeys[], costPriceCents?, archivedAt |
| ProductVariant | productId, name (i18n), sku |
| PriceList | name, saleArea?, saleContext, schedule (JSON: Wochentage/Zeiten), priority, validFrom, validTo |
| PriceListItem | priceListId, productId, variantId?, priceCents (brutto) |
| ModifierGroup | name (i18n), minSelect, maxSelect, required |
| ModifierOption | groupId, name (i18n), priceDeltaCents, productId?, allergenKeys[] |
| ProductModifierGroup | productId, groupId, sortOrder |
| MenuSlot | menuProductId, name (i18n), courseId?, minSelect, maxSelect, allowedProductIds[], priceRule (JSON) |
| ProductAvailability | productId, locationId, schedule, soldOut, soldOutAt, soldOutBy |
| PosLayout | locationId?, deviceId?, pages (JSON: Kacheln, Farben, Reihenfolge) |
| Allergen (global) | key, name (i18n) |

### 3.4 Tischplan

| Entität | Wichtige Felder |
|---|---|
| Table | locationId, areaId, name, seatsMin, seatsMax, shape, x, y, width, height, rotation, accessible, strollerOk, priority, onlineBookable, active |
| TableCombination | areaId, name, tableIds[], seatsMin, seatsMax, onlineBookable |
| TableState (Bridge führend) | tableId, status (FREE/OCCUPIED/RESERVED/CLEANING), orderId?, mergeGroupId?, version |

### 3.5 Bestellung, Küche, Druck

| Entität | Wichtige Felder |
|---|---|
| Order | locationId, orderNo (Tageszähler), type (TABLE/COUNTER/TAKEAWAY), tableIds[], guestCount, reservationId?, guestId?, ownerEmployeeId, status (OPEN/CLOSED/VOID), businessDate, allergyNote?, version |
| OrderLine | orderId, productId, variantId?, nameSnapshot (i18n), unitPriceCents, quantity, seatNo?, courseId?, status (DRAFT/HELD/SENT/VOIDED/RETURNED), taxClassId, saleContext, note?, discount (JSON)?, priceOverrideBy? |
| OrderLineModifier | orderLineId, optionId, nameSnapshot, priceDeltaCents |
| Course | name (i18n), sortOrder |
| ProductionStation | locationId, name, type (KITCHEN/COLD/BAR/DESSERT/PASS/OTHER), output (PRINTER/KDS/BOTH) |
| Printer | locationId, name, host, port, model, codePage, paperWidthMm, fallbackPrinterId?, active |
| StationRoute | stationId, printerId, areaId? (Bereichs-Ausnahme), mode (SINGLE/COLLECTIVE) |
| KitchenTicket | orderId, stationId, ticketNo, kind (NEW/ADDITION/VOID/REPRINT), courseId?, status (OPEN/IN_PROGRESS/READY/SERVED) |
| KitchenTicketItem | ticketId, orderLineId, quantity, status |
| PrintJob | printerId, kind (TICKET/RECEIPT/PROVISIONAL/REPORT/TEST/DRAWER), refId, payloadHash, attempts, status, lastError, idempotencyKey |

### 3.6 Rechnungen, Zahlungen, Kasse (append-only)

| Entität | Wichtige Felder |
|---|---|
| Invoice | locationId, sequenceId, number, type (RECEIPT/INVOICE/CREDIT_NOTE), orderId?, correctsInvoiceId?, customerSnapshot?, linesSnapshot, taxSummary, totalGrossCents, totalNetCents, totalTaxCents, issuedAt, issuedByEmployeeId, issuerDeviceId, businessDate, trainingMode=false, documentHash, pdfObjectKey? |
| InvoiceDuplicate | invoiceId, duplicateNo, createdAt, createdBy |
| ProvisionalBill | orderId, counter, printedAt, snapshot (kein Rechnungsbeleg) |
| Payment | invoiceId?, orderId?, method (CASH/CARD/CARD_MANUAL/VOUCHER/DEPOSIT/TRANSFER/EXTERNAL), amountCents, tipCents, status, provider?, providerRef?, idempotencyKey, cashSessionId?, employeeId |
| PaymentStatusChange | paymentId, fromStatus, toStatus, source (POS/WEBHOOK/POLL/MANUAL), at |
| Refund | paymentId, creditNoteId?, amountCents, method, providerRef?, status, reason, createdBy |
| ProviderEvent | provider, providerEventId (eindeutig), type, payloadRedacted, receivedAt, processedAt |
| CashRegister | locationId, name, drawerPrinterId? |
| CashSession | registerId, mode (SHARED/WALLET), holderEmployeeId?, openedBy, openedAt, openingFloatCents, closedBy?, closedAt?, countedCents?, expectedCents?, differenceCents? |
| CashMovement | cashSessionId, type (SALE/REFUND/PAY_IN/PAY_OUT/TIP_OUT/DRAWER_OPEN_NO_SALE/CORRECTION), amountCents, reason?, refId?, employeeId |
| CashCount | cashSessionId, denominations (JSON), totalCents, countedBy |
| ZReport | locationId, businessDate, zNo, snapshot (JSON), generatedAt, generatedBy, documentHash |

Eine **Schließung** ist kein `UPDATE` der Sitzung, sondern ein `CashSessionClosing`-Datensatz;
die Spalten oben werden in der Lesesicht zusammengeführt (Umsetzung in Phase 3 festgelegt).

### 3.7 Gutscheine und Anzahlungen (Ledger, append-only)

| Entität | Wichtige Felder |
|---|---|
| Voucher | codeEnc, codeHash (eindeutig, für Suche), codeLast4, type (FIXED/OPEN), validUntil, purposeType (SINGLE/MULTI, TAX-008), buyerGuestId?, recipientName?, recipientEmail?, message?, soldVia (POS/ONLINE/IMPORT), saleInvoiceId? |
| VoucherEntry | voucherId, type (ISSUE/REDEEM/REVERSE_REDEEM/EXTEND/CANCEL/REFUND/EXPIRE/IMPORT/BLOCK/UNBLOCK), amountCents (±), newValidUntil?, invoiceId?, paymentId?, idempotencyKey, reason?, createdBy |
| DepositRule | name, conditions (JSON: Personen, Tage, Services, Experiences), amountType (FIXED/PER_PERSON/FULL), amountCents, dueHours, refundPolicyTextId, priority |
| Deposit | reservationId? / eventId?, reference (eindeutig), requiredCents, dueAt |
| DepositEntry | depositId, type (REQUESTED/PAID/APPLIED/REFUNDED/FORFEITED/NO_SHOW_FEE/CANCELLED), amountCents (±), paymentId?, invoiceId?, reason?, createdBy |

Status von Gutschein und Anzahlung ist **abgeleitet** aus den Einträgen (DB-016).

### 3.8 Reservierung, Gäste, Datenschutz

| Entität | Wichtige Felder |
|---|---|
| Service | locationId, name (i18n), weekdays[], startTime, endTime, lastArrivalTime, slotMinutes, maxCovers, pacing (JSON), maxPartyOnline, leadMinutes, horizonDays, overbooking (JSON) |
| DurationRule | serviceId?, partyFrom, partyTo, minutes |
| Closure | locationId, areaId?, tableId?, from, to, reason, type (CLOSED/BLOCKED) |
| Experience | name (i18n), description (i18n), priceCents?, depositRuleId?, availability (JSON) |
| Reservation | locationId, guestId, partySize, children?, startAt, endAt, serviceId, areaPreference?, needs[] (WHEELCHAIR/STROLLER/HIGH_CHAIR), status, source, experienceId?, guestNote?, internalNote?, allergyNote? (operativ), tags[], manageTokenHash, holdExpiresAt?, version |
| ReservationTable | reservationId, tableId, assignedBy (AUTO/MANUAL) |
| WaitlistEntry | locationId, guestId, partySize, desiredFrom, desiredTo, status, offeredAt?, offerExpiresAt? |
| Guest | firstName, lastName, phoneE164?, email?, locale, birthday?, company?, address?, vatNumber?, tags[], internalNotes?, guestNotes?, status (ACTIVE/BLOCKED/RESTRICTED/ANONYMIZED), mergedIntoId? |
| GuestHealth | guestId, allergiesEnc, healthNotesEnc, consentId – getrennte Tabelle, Zugriff nur mit `guest.sensitive.view` |
| GuestStats (Sicht) | aus Reservierungen, Bestellungen, Rechnungen berechnet |
| ConsentText | purpose, locale, version, text |
| Consent | guestId, purpose (MARKETING_EMAIL/MARKETING_SMS/HEALTH_DATA/…), granted, consentTextId, source, ipTruncated?, at – append-only |
| DataSubjectRequest | guestId?, type (ACCESS/EXPORT/RECTIFY/ERASE/RESTRICT/OBJECT), status, receivedAt, dueAt, handledBy, completedAt |
| RetentionPolicy | dataCategory, retentionDays, action (ANONYMIZE/DELETE) |
| ErasureRecord | subjectRef (Hash), performedAt – zur erneuten Anwendung nach Wiederherstellung (DR-006) |

### 3.9 Benachrichtigungen

| Entität | Wichtige Felder |
|---|---|
| NotificationTemplate | key, channel (EMAIL/SMS), locale, version, subject?, body, status (DRAFT/ACTIVE/RETIRED) |
| Notification | templateId, templateVersion, channel, recipientHash, status, provider, providerRef?, attempts, scheduledAt, sentAt?, error? |

### 3.10 Events, Lager, Produktion, Zeiten

| Entität | Wichtige Felder |
|---|---|
| EventRequest | guestId, date, startTime, endTime, adults, children, areaIds[], private, status |
| EventOffer | eventRequestId, version, minimumSpendCents, roomFeeCents, items (JSON), deadlines (JSON), status, sentAt?, acceptedAt?, acceptanceProof (JSON) – nach Versand unveränderlich |
| EventGuestChoice | eventRequestId, guestLabel, choices (JSON), allergyNote? |
| Ingredient | name (i18n), baseUnit, category, minStock?, defaultSupplierId? |
| UnitConversion | ingredientId?, fromUnit, toUnit, factor (Decimal) |
| Supplier | name, contact, orderEmail |
| SupplierPrice | supplierId, ingredientId, packUnit, packQty, priceCents, validFrom |
| StockLocation | locationId, name |
| StockMovement | ingredientId, stockLocationId, type (RECEIPT/CONSUMPTION/WASTE/BREAKAGE/STAFF_MEAL/COUNT_ADJUST/TRANSFER/PRODUCTION), qty (±), unitCostCents, reason?, refType?, refId?, userId – append-only |
| InventoryCount / InventoryCountLine | Inventur mit Soll/Ist |
| Recipe / RecipeLine | productId? / modifierOptionId? / isSubRecipe, yieldQty, yieldUnit, lossBp; Zeilen: ingredientId oder subRecipeId, qty, unit |
| PurchaseOrder / PurchaseOrderLine / GoodsReceipt | Bestellung, Wareneingang |
| ProductionTask | stationId, type (GENERAL/MISE/THAW/SOUS_VIDE/REGEN), recipeId?, qty, unit, dueAt, assigneeId?, status, details (JSON), doneBy?, doneAt? |
| Shift | employeeId, plannedStart, plannedEnd |
| TimeEntry | employeeId, type (IN/OUT/BREAK_START/BREAK_END), at, deviceId, correctsEntryId?, reason? – append-only |

### 3.11 Synchronisation

| Entität | Wichtige Felder |
|---|---|
| DomainEvent | locationId, eventId (UUIDv7, eindeutig), originDeviceId, locationSeq (von der Bridge vergeben), type, schemaVersion, payload, occurredAt, receivedAt, appliedAt?, result – append-only; dient als Sync-Journal und Bestellverlauf |
| SyncConflict | eventId, resourceType, resourceId, expectedVersion, actualVersion, status (OPEN/RESOLVED), resolution, resolvedBy |
| BridgeCursor | bridgeDeviceId, lastAckedLocationSeq, lastPulledVersion |

## 4. Kern-ER-Diagramm (Kasse)

```mermaid
erDiagram
  LOCATION ||--o{ AREA : hat
  AREA ||--o{ TABLE : enthaelt
  ORDER }o--o{ TABLE : belegt
  ORDER ||--o{ ORDER_LINE : enthaelt
  ORDER_LINE ||--o{ ORDER_LINE_MODIFIER : hat
  PRODUCT ||--o{ ORDER_LINE : "verkauft als"
  PRODUCT }o--|| TAX_CLASS : nutzt
  TAX_CLASS ||--o{ TAX_RATE : "gueltig ab"
  ORDER ||--o{ KITCHEN_TICKET : erzeugt
  KITCHEN_TICKET ||--o{ PRINT_JOB : druckt
  ORDER ||--o{ INVOICE : "abgerechnet in"
  INVOICE ||--o| INVOICE : korrigiert
  INVOICE ||--o{ PAYMENT : "bezahlt durch"
  PAYMENT ||--o{ REFUND : erstattet
  NUMBER_SEQUENCE ||--o{ INVOICE : nummeriert
  CASH_SESSION ||--o{ CASH_MOVEMENT : bucht
  VOUCHER ||--o{ VOUCHER_ENTRY : bucht
  DEPOSIT ||--o{ DEPOSIT_ENTRY : bucht
  RESERVATION ||--o| ORDER : "wird zu"
```

## 5. Offene Modellierungspunkte

| Punkt | Vorschlag | Frage |
|---|---|---|
| Beleg pro Teilrechnung oder pro Zahlung | pro Teilrechnung ein Beleg, mehrere Zahlungen je Beleg | Q-LEG-12 |
| Trinkgeld als Zahlungsfeld oder Belegposition | Feld `tipCents` an der Zahlung | Q-LEG-08 |
| Bridge-Datenzugriff (Prisma SQLite oder SQL-Schicht) | Prisma, wenn die gemeinsame Schemaquelle praktikabel ist | DEC-005 |
| Kellner-Portemonnaie | `CashSession.mode = WALLET` vorbereitet, Umsetzung nach Antwort | Q-OPS-05 |

## 6. Umsetzungsstand Phase 1 und Abweichungen

Quelle der Wahrheit ist `packages/database/prisma/schema.prisma` mit den Migrationen
`20261219000000_init` (Tabellen) und `20261219000100_security` (Rollenrechte, CHECKs, RLS, Trigger).

| Tabelle | Zweck | Mandantenbezug / Schutz |
|---|---|---|
| `tenants`, `locations` | Mandant und Standort | RLS über `app.tenant_id`; Standort mit Zeitzone und Geschäftstag-Grenze |
| `users` | Anmeldekonto (global, E-Mail eindeutig) | sichtbar für die Anwendung nur über eine Mitgliedschaft im aktuellen Mandanten; spaltenweise Rechte; Anlegen nur mit sicheren Startwerten (RLS-INSERT-Policy) |
| `memberships` | Benutzer ↔ Mandant, `active`, `expiresAt` (TEMPORARY_STAFF) | RLS |
| `employees` | Mitarbeiter für PIN-Wechsel, optional mit Mitgliedschaft | RLS; PIN als Argon2id-Hash |
| `roles`, `role_permissions`, `role_assignments` | Rollen, Permissions (Schlüssel aus Code-Katalog), Zuweisung an Mitgliedschaft **oder** Mitarbeiter, optional je Standort | RLS; zusammengesetzte Fremdschlüssel `(tenantId, id)` verhindern Bezüge über Mandanten hinweg |
| `devices`, `device_pairing_codes` | Gerät mit Ed25519-Schlüssel, Kopplungscode (gehasht, 10 min) | RLS |
| `sessions` | Web-, Mitarbeiter- und Plattformsitzungen; Refresh-Token gehasht, Zähler für Rotation | RLS; CHECK erzwingt genau einen passenden Prinzipal |
| `recovery_codes`, `password_reset_tokens` | 2FA-Wiederherstellung, Passwort-Reset (gehasht) | nur Systemrolle |
| `audit_logs` | Audit-Log mit Hash-Kette je `chain` (`<tenantId|platform>:<source>`) | append-only (Trigger gegen UPDATE/DELETE/TRUNCATE), RLS für Lesen |
| `settings` | versionierte Einstellungen (`validFrom`) | append-only, RLS |

Abweichungen vom Entwurf in §3.2 (begründet im DECISION_LOG):

- **Permission (global)** ist keine Tabelle, sondern der Code-Katalog `packages/permissions` (DEC-044).
- **MembershipRole** heißt `RoleAssignment` und kann auch Mitarbeitern zugeordnet werden (DEC-045).
- **User.recoveryCodesHash[]** ist die eigene Tabelle `recovery_codes` (einzeln verbrauchbar, nur Systemrolle).
- **Membership.locationIds[]** entfällt; der Standortbezug liegt an der Rollenzuweisung (`role_assignments.locationId`).
- **Session.familyId** entfällt; die Sitzung selbst ist die Familie (Refresh-Token `<sessionId>.<Zähler>.<Zufall>`), Wiederverwendung widerruft die Sitzung.
- **NumberSequence/NumberAllocation, Area** und alle fachlichen Tabellen folgen mit ihren Phasen (Phase 2/3); Phase 1 legt keine leeren Tabellen auf Vorrat an.
- `users` und `tenants` haben bewusst keine `tenantId` (global bzw. selbst der Mandant) – Ausnahme zu DB-002, Schutz über RLS-Policies.

## 7. Umsetzungsstand Phase 2 – Modul 2.2 Katalog

Migration `20261220000000_catalog` (additiv, keine Änderung bestehender Tabellen). Alle Tabellen haben
`tenantId`, RLS (`tenant_isolation`) und zusammengesetzte Fremdschlüssel `(tenantId, id)`.

| Tabelle | Zweck | Schutz / Regeln |
|---|---|---|
| `tax_classes`, `tax_rates` | Steuerklasse, Satz in Basispunkten je Verkaufsart mit `validFrom`/`validTo` (Datum) | Sätze unveränderlich: `boho_app` darf nur `archivedAt`/`archivedBy` ändern; Überschneidung aktiver Sätze gleicher Verkaufsart wird in der API abgelehnt; CHECK 0–10 000 bp |
| `categories` | Kategoriebaum | Zyklen in der API abgelehnt; CHECK kein Selbstbezug |
| `courses`, `product_labels` | Gänge, Kennzeichnungen (vegan …) | `product_labels.key` je Mandant eindeutig |
| `modifier_groups`, `modifier_options` | Auswahlgruppen mit min/max, Optionen mit Aufpreis, Allergenen, optionalem Artikel | CHECK min ≤ max; entfernte Optionen werden archiviert |
| `products`, `product_variants` | Artikel (SIMPLE/OPEN_ITEM/MENU), Varianten | SKU und Barcode je Mandant eindeutig (SKU auch über Varianten, API); CHECK Menüregel genau bei MENU |
| `product_modifier_groups`, `menu_slots`, `menu_slot_options` | Zuordnungen, Menü-Slots mit Aufpreisen | Konfiguration wird beim Speichern ersetzt (Slots archiviert) |
| `price_lists`, `price_list_items` | Preislisten mit Bereichen, Verkaufsart, Zeitfenstern, Zeitraum, Priorität; Bruttopreise | Preise nicht änderbar, nur ersetzen (Audit `price.changed` mit Differenz); Teilindizes: ein Preis je Liste/Artikel/Variante; CHECK Preis ≥ 0 |
| `product_availability` | „ausverkauft“ je Artikel und Standort | eindeutig je Artikel/Standort |
| `pos_layouts` | Tastenlayout je Mandant, Standort oder Gerät (Seiten mit Kacheln als JSON) | Gerät muss aktive Kasse sein (API) |

Abweichungen vom Entwurf in §3.3:

- `TaxClass.isTaxable` entfällt; steuerfrei ist ein Satz von 0 bp.
- `Product.type` kennt in Phase 2 nur `SIMPLE`, `OPEN_ITEM`, `MENU`; `GIFT_VOUCHER`/`DEPOSIT` folgen mit Phase 3/4.
- `Product.productionStationId` (CAT-013) ist mit Modul 2.3 umgesetzt (§8).
- `PriceList.saleArea` heißt `areaIds[]` (mehrere Bereiche, leer = alle); `schedule` heißt `windows`.
  Bereiche sind mit Modul 2.3 umgesetzt; die API prüft, dass die Bereiche aktiv sind und zum Mandanten gehören.
- `ModifierGroup.required` entfällt; Pflicht bedeutet `minSelect ≥ 1`.
- `MenuSlot.allowedProductIds[]`/`priceRule` sind normalisiert: `menu_slot_options` (mit Aufpreis), Preisregel am Menüartikel (`menuPriceRule`, `menuTaxSplit`).
- `ProductAvailability.schedule` liegt am Artikel (`availabilityWindows`, `availableFrom`/`availableTo`).
- `Allergen (global)` ist keine Tabelle, sondern der Code-Katalog der 14 EU-Hauptallergene (`ALLERGEN_KEYS`) mit Übersetzungen.

## 8. Umsetzungsstand Phase 2 – Modul 2.3 Tischplan und Stationen

Migration `20261221000000_floor_stations` (additiv; neue Tabellen und zwei optionale Spalten
`products.productionStationId`, `pos_layouts.areaId`). Alle Tabellen haben `tenantId` und RLS.

| Tabelle | Zweck | Schutz / Regeln |
|---|---|---|
| `areas` | Bereich je Standort: Typ, Kapazität, wetterabhängig, Plangröße | CHECK Kapazität und Plangröße; Archivieren nur ohne aktive Tische (API) |
| `tables` | Tisch: Plätze min/max, Form, Position, Größe, Drehung, barrierefrei, Kinderwagen, Priorität, online buchbar, aktiv | FK `(tenantId, areaId, locationId)` → Tisch und Bereich am selben Standort; Teilindex: Name je Standort eindeutig (ohne Groß-/Kleinschreibung, nur aktive); CHECK Plätze und Geometrie |
| `table_combinations`, `table_combination_tables` | Feste Kombination mit eigener Platzspanne | Tische aktiv, gleicher Standort, ohne Doppelte (API); Teilindex Name je Standort; Zuordnungen werden beim Speichern ersetzt |
| `production_stations` | Station: Typ, Ausgabe (Drucker/KDS/beides), Einzel- oder Sammelbon | `key` je Mandant eindeutig |
| `printers` | Netzwerkdrucker: Host, Port, Codepage, Papierbreite, Ersatzdrucker | CHECK Port, Papierbreite 58/80, nicht eigener Ersatz; Ersatz nur gleicher Standort und ohne Kreis (API); Archivieren nur ohne Routen/Ersatzbezug |
| `station_routes` | Station → Drucker, optional je Bereich | je Standort höchstens eine Standardroute und eine je Bereich (API); Drucker und Bereich am selben Standort |

Abweichungen vom Entwurf in §3.4:

- `ProductionStation` ist mandantenweit statt je Standort: Artikel sind mandantenweit, die Zuordnung
  Artikel → Station bleibt dadurch eindeutig; der Standort ergibt sich aus dem Drucker der Route.
- `StationRoute` hat kein eigenes `locationId`; es folgt aus dem Drucker (Redundanz vermieden).
- Der Live-Status der Tische (TBL-005) ist kein Feld am Tisch, sondern entsteht mit den Bestellungen
  (Modul 2.7/2.10).

## 9. Umsetzungsstand Phase 2 – Modul 2.4–2.5 Uploads, Import und Export

Migration `20261222000000_files_imports` (additiv; neue Tabellen und eine optionale Spalte
`products.imageFileId`). Alle Tabellen haben `tenantId` und RLS; die Systemrolle hat keinen Zugriff.

| Tabelle | Zweck | Schutz / Regeln |
|---|---|---|
| `files` | Hochgeladene Datei: Zweck (Produktbild, Logo), Status (`CLEAN`, `REJECTED`), MIME-Typ, Größe, SHA-256, Speicherschlüssel, Prüfmotor und Signatur | CHECK MIME nur PNG/JPEG/WebP, Größe > 0, SHA-256 hexadezimal, Speicherschlüssel nur bei `CLEAN`; eindeutiger Hash je Mandant und Zweck; kein Löschen, nur Archivieren (nicht solange ein Artikel die Datei nutzt) |
| `import_runs` | Importlauf: Format, Dateiname, Hash der Quelldatei, Zusammenfassung (JSON), Hash des Plans, Status (`PREVIEWED`, `APPLIED`, `DISCARDED`), übernommen von/um | CHECK Format `csv`/`xlsx`, `appliedAt` genau bei `APPLIED`; kein Löschen |
| `import_rows` | Ergebnis je Zeile: Schlüssel (SKU), Aktion, Fehler, Änderungen | nur Einfügen und Lesen (unveränderliches Protokoll); Zeilennummer ≥ 2 |

Die Quelldatei eines Imports liegt im `ObjectStorage` unter `<tenantId>/imports/<id>.<format>`; Bilder unter
`<tenantId>/<id>.<ext>`. Abgelehnte Dateien werden nicht gespeichert, nur ihr Nachweis.


## 10. Umsetzungsstand Phase 2 – Modul 2.9 Abgleich Bridge ↔ Cloud

Migration `20261223000000_sync` (additiv; neue Tabellen sowie zwei neue Spalten mit Standardwert:
`printers.statusQuery` (Vorab-Statusabfrage, PRT-022), `production_stations.locale` (Bonsprache, K-28)).
Alle Tabellen haben `tenantId` und RLS; die Systemrolle hat keinen Zugriff.

| Tabelle | Zweck | Schutz / Regeln |
|---|---|---|
| `master_data_versions` | Stammdatenstand je Standort: Version und SHA-256 des Inhalts | Version ≥ 1; steigt nur bei geändertem Inhalt |
| `domain_events` | Von der Bridge angenommene Befehle mit `locationSeq`, `eventId`, Befehlstyp, Bestellung, Handelndem, Freigebendem, Gerät, Befehl (JSON), Geräte- und Annahmezeit | append-only per Trigger (auch für den Eigentümer); eindeutig je (`tenantId`, `eventId`) und (`tenantId`, `locationId`, `locationSeq`) |
| `sync_cursors` | Letzte übernommene Nummer je Standort und Strom (`journal`, `audit`) | wird in der Upload-Transaktion gesperrt (`FOR UPDATE`) |
| `sync_conflicts` | Abweichung mit Strom, Stelle, Details; Klärung mit Person, Zeitpunkt und Begründung | eindeutig je (Standort, Strom, Stelle); Klärung nur vollständig |
| `bridge_heartbeats` | Letztes Lebenszeichen je Bridge: Zeit der Bridge, Version, Journal-Stand, Quittung, Audit-Rückstand, Stammdatenversion, Druckerzustand | eine Zeile je Gerät |
| `orders` | Bestellsicht aus `domain_events`: Nummer, Art, Status, Tische, Gäste, Verantwortlicher, Zeiten, Positionen, Summe, Zustand (JSON) | jederzeit neu aufbaubar; keine Rechnung (Phase 3) |

Abweichung vom Datenmodell (§ Bestellungen): Positionen werden in Phase 2 nicht als eigene Tabelle gespiegelt,
sondern stehen im Zustand (`orders.state`). Auswertungen nach Artikel kommen mit den Rechnungen in Phase 3.

## 11. Umsetzungsstand Phase 3 – Modul 3.3 Belege auf der Bridge

- **Bridge-SQLite, Migration 2:** Tabelle `invoices` (invoice_id, type, number UNIQUE, sequence_id + sequence_no
  UNIQUE, training, business_date, order_id, corrects_id → invoices, total_gross_cents, hash UNIQUE,
  previous_hash, snapshot JSON, location_seq → journal, issued_at). Trigger verhindern UPDATE/DELETE.
  `print_jobs.kind` erweitert um RECEIPT und DRAWER (Tabelle neu aufgebaut, alle Zeilen übernommen).
- **Zustand:** `LocationState.register` mit Teilbelegen, Belegindex, Nummernkreisen (nächste Nummer, letzter
  Prüfwert) und Kassensitzungen. Quelle der Wahrheit bleibt das Journal; die Cloud-Tabellen folgen mit 3.4.

## 12. Umsetzungsstand Phase 3 – Modul 3.4 Finanzdaten in der Cloud

| Tabelle | Inhalt | Schutz |
|---|---|---|
| `number_sequences` | Nummernkreis je Standort und Belegart, Präfix | Präfix je Standort eindeutig, ein aktiver Kreis je Art; nur Archivieren erlaubt |
| `cash_registers` | Kasse mit Geräten und Bon-/Schubladendrucker | archivieren statt löschen |
| `invoices` | Beleg mit Snapshot, Nummer, Folge, Prüfwert, Vorgänger-Prüfwert | append-only; Nummer, Folge und Prüfwert eindeutig; CHECK auf Nummerierung, Summen, Gutschrift |
| `payments`, `payment_status_changes` | Zahlung bei Erfassung; Statuswechsel je Status einmal | append-only |
| `refunds` | Erstattung zu einer Gutschrift | append-only |
| `cash_session_events`, `cash_movements` | Öffnen/Abschließen mit Zählung; Bewegungen | append-only; CHECK Differenz = gezählt − erwartet |

## 13. Umsetzungsstand Phase 3 – Modul 3.5 Kartenzahlung

| Tabelle | Inhalt | Schutz |
|---|---|---|
| `cash_registers.terminalId` | Terminal-Kennung beim Anbieter (keine Kartendaten) | – |
| `card_payment_attempts` | Kartenzahlung oder -erstattung; ID = Zahlungs-ID der Kasse (Idempotenzschlüssel); Anbieter-ID, Betrag, Trinkgeld, Status, Terminalreferenz, Fehlercode | Status nur vorwärts, Betrag, Art und Anbieter unveränderlich (Trigger); kein Löschen; Anbieter-ID je Mandant eindeutig |
| `payment_webhook_events` | jedes Webhook-Ereignis einmal, mit Ergebnis (angewendet/ignoriert/unbekannt) und geschwärzter Nutzlast | append-only; Ereignis-ID je Mandant und Anbieter eindeutig |

Kartennummern, Ablaufdatum und Prüfnummer werden nirgends gespeichert (PAY-001).

Alle Finanzzeilen sind aus `domain_events` reproduzierbar (`GET /finance/integrity`, Abschnitt Nachbildung).
Z-Berichte und Geschäftstage entstehen mit Modul 3.9.

## 14. Umsetzungsstand Phase 3 – Modul 3.6a Gutscheine

| Tabelle | Inhalt | Schutz |
|---|---|---|
| `vouchers` | Gutschein je Mandant: HMAC des Codes (Suche), verschlüsselter Code, letzte vier Zeichen, Art (fester/frei wählbarer Wert), Zweck (Einzel-/Mehrzweck), Herkunft (Kasse/online/Import), Verkaufsbeleg, Käufer, Empfänger, Nachricht | nicht löschbar; änderbar sind nur Käufer-, Empfängerangaben und Nachricht (Berichtigung); Code-HMAC je Mandant eindeutig |
| `voucher_entries` | jede Wertänderung als eigene Buchung: Art, Betrag mit Vorzeichen, Gültigkeit, Idempotenzschlüssel, Bezug auf eine Einlösung, Standort, Beleg, Zahlung, Grund, Zeit, Benutzer | append-only; Vorzeichen je Art per CHECK; Trigger mit Zeilensperre verhindert negativen Restwert; Schlüssel je Gutschein eindeutig |

Restwert, Status und Gültigkeit stehen nirgends als Feld, sondern werden aus den Buchungen berechnet
(VOU-017). Gutscheine gelten mandantenweit; Einlösung braucht die Cloud (DEC-064).

Modul 3.6b (Migration `20261227000000_voucher_sales`, nur hinzufügend):

| Spalte | Inhalt | Schutz |
|---|---|---|
| `products.voucher` | Verkauf gibt einen Gutschein aus | CHECK: nur einfacher oder offener Artikel |
| `vouchers.saleKey` | Beleg:Position:Einheit des Kassenverkaufs, Idempotenzschlüssel der Ausgabe | CHECK: nur bei Herkunft Kasse mit Verkaufsbeleg; je Mandant eindeutig |

Offene Verkäufe stehen auf der Bridge im Kassenzustand (`voucherSales`, aus dem Journal), nicht in einer
eigenen Tabelle.

## 15. Umsetzungsstand Phase 3 – Modul 3.7 Anzahlungen

Migration `20261228000000_deposits` (nur hinzufügend):

| Tabelle | Inhalt | Schutz |
|---|---|---|
| `deposits` | Anzahlung je Mandant: Referenz `AZ-XXXX-XXXX` (eindeutig, mit Prüfzeichen), geforderter Betrag, Frist, Gastname, E-Mail, Notiz, optional Standort und später Reservierung, Idempotenzschlüssel der Anlage | RLS; Rechte: anlegen, nur Gastname, E-Mail und Notiz änderbar; kein Löschen (Trigger) |
| `deposit_entries` | jede Wertänderung als Buchung: Art (RECEIVE, APPLY, REVERSE_APPLY, REFUND, CANCEL, FORFEIT), Betrag mit Vorzeichen, Zahlungsart bei Eingang/Erstattung, externe Referenz, Idempotenzschlüssel, Bezug, Standort, Zahlung der Kasse, Grund | RLS; nur anfügen (Trigger); Vorzeichen- und Zahlungsartprüfung; Trigger verhindert negatives Guthaben; Bericht nur lesend |

Guthaben und Status stehen nirgends als Feld, sondern werden aus den Buchungen berechnet (DEP-008).
`FORFEIT` ist vorbereitet; Verfall und No-show-Gebühr folgen mit Phase 4 (DEP-007).

## 16. Umsetzungsstand Phase 3 – Modul 3.8a Firmenkunden

Migration `20261229000000_business_customers` (nur hinzufügend):

| Tabelle | Inhalt | Schutz |
|---|---|---|
| `business_customers` | Firmenkunde je Mandant: Name, bis zu 6 Adresszeilen, MwSt.-Nummer (normalisiert), Zusatzangaben der Belegvorlage (`extra`, z. B. RCS), E-Mail für den Rechnungsversand, bevorzugte Belegsprache, Notiz, Version, Archivierung | RLS; Rechte: anlegen und berichtigen, kein Löschen; Prüfungen für Name, Adresszeilen, Sprache und `extra` |

Ein ausgestellter Beleg enthält die Kundenangaben als Snapshot (`customer` im Beleg-JSON); spätere
Änderungen am Firmenkunden ändern keinen Beleg (INV-007). Die Bridge erhält nur Name, Anschrift,
MwSt.-Nummer, Zusatzangaben und Sprache aktiver Firmenkunden, nie E-Mail oder Notiz.

