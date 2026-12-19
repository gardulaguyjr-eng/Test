# BOHO OS – Phase 0: Vorläufiges Datenmodell

Status: konzeptionell. Das Prisma-Schema entsteht in Phase 1 und wird über
versionierte Migrationen eingeführt.

## 1. Grundregeln für alle Tabellen

| Regel | Umsetzung |
|---|---|
| Primärschlüssel | `id` UUIDv7 (zeitlich sortierbar, offline auf Geräten erzeugbar) |
| Mandant | `tenantId` in jeder betrieblichen Tabelle, in jedem Index vorn, RLS-Policy |
| Standort | `locationId`, wo standortbezogen (Tische, Kassen, Rechnungen, Drucker) |
| Zeit | `timestamptz` in UTC; `businessDate` (Datum ohne Zeit) für Geschäftstag-Zuordnung, berechnet in Europe/Luxembourg mit konfigurierbarer Tagesgrenze |
| Geld | `Int` in Cent (Einzelbeträge), `BigInt` für Summen/Ledger-Salden; Währung `char(3)` je Mandant (EUR) |
| Prozentsätze | ganzzahlige Basispunkte (z. B. 1700 = 17,00 %) |
| Mengen | `Decimal(12,3)` für Lager/Rezepte; `Int` für verkaufte Stückzahlen; Bruchteile beim Teilen über Anteile (Zähler/Nenner) |
| Versionierung | `version Int` für veränderliche Objekte (optimistische Sperre) |
| Änderungsfelder | `createdAt`, `createdBy`, `updatedAt`, `updatedBy`, `deviceId` |
| Löschen | Stammdaten: `archivedAt` (Soft-Archiv). Finanzdaten: **niemals** löschen oder ändern |
| Herkunft | `sourceDeviceId`, `sourceEventId` (Idempotenz) bei offline erzeugbaren Datensätzen |
| Übersetzungen | Tabelle `Translation` oder JSON-Spalte `{fr,de,en,lb}` je übersetzbarem Feld |

## 2. Domänen und Entitäten

### 2.1 Mandanten, Organisation, Konfiguration

| Entität | Wichtige Felder | Bemerkung |
|---|---|---|
| Tenant | id, name, legalName, vatNumber, rcsNumber, address, currency, defaultLocale, status | Mandant |
| Location | tenantId, name, address, timezone, businessDayCutoff | Standort |
| Area | tenantId, locationId, name (übersetzt), type (INDOOR/VERANDA/TERRACE/GARDEN), capacity, weatherDependent, isOpen | Bereich/Raum |
| Setting | tenantId, locationId?, key, value (JSON, Zod-validiert), validFrom | Konfiguration mit Historie |
| NumberSequence | tenantId, locationId, documentType, prefix, nextValue, deviceId? | Nummernkreis; Vergabe transaktional |
| NumberAllocation | sequenceId, value, documentId, allocatedAt, allocatedBy | Nachweis der Lückenlosigkeit |

### 2.2 Identität, Rechte, Geräte, Audit

| Entität | Wichtige Felder |
|---|---|
| User | id, email, passwordHash (Argon2id), totpSecret (verschlüsselt), status, failedAttempts, lockedUntil, locale |
| Membership | tenantId, userId, locationIds[], active |
| Employee | tenantId, userId?, firstName, lastName, pinHash, active, color |
| Role | tenantId (null = Systemvorlage), key (OWNER, MANAGER …), name |
| Permission | key (z. B. `order.cancel`), description – Systemkatalog |
| RolePermission | roleId, permissionKey, constraints (JSON, z. B. maxDiscountBp) |
| MembershipRole | membershipId, roleId |
| Device | tenantId, locationId, type (POS/KDS/BRIDGE/PRINT), name, publicKey, status, lastSeenAt, revokedAt |
| Session | userId, deviceId, refreshTokenHash, familyId, expiresAt, revokedAt, ip, userAgent |
| AuditLog | tenantId, locationId, userId, employeeId, deviceId, action, resourceType, resourceId, before (JSON), after (JSON), reason, ip, correlationId, occurredAt, prevHash, hash |

### 2.3 Artikel, Preise, Steuern

| Entität | Wichtige Felder |
|---|---|
| TaxClass | tenantId, key, name |
| TaxRate | taxClassId, rateBp, validFrom, validTo, saleContext (DINE_IN/TAKEAWAY/ANY) |
| Category | tenantId, parentId?, name (übersetzt), sortOrder, color |
| Product | tenantId, categoryId, type (SIMPLE/MENU/MODIFIER_ONLY/GIFTCARD/DEPOSIT), name, kitchenName, sku, barcode, taxClassId, defaultCourseId, productionStationId, allergens[], tags[], costPriceCents, archivedAt |
| ProductVariant | productId, name, sku, priceOverride? |
| PriceList | tenantId, name, saleArea/context, schedule (Wochentage/Zeiten), priority, validFrom/To |
| PriceListItem | priceListId, productId/variantId, priceCents (brutto) |
| ModifierGroup | tenantId, name, minSelect, maxSelect, required |
| ModifierOption | groupId, name, priceDeltaCents, productId? (wenn Beilage ein Artikel ist) |
| ProductModifierGroup | productId, groupId, sortOrder |
| MenuComponent | menuProductId, slotName, minSelect, maxSelect, allowedProductIds[], priceRule |
| ProductAvailability | productId, locationId, schedule, soldOut, soldOutAt, soldOutBy |
| ProductChange | productId, field, before, after, changedBy, at (Änderungsverlauf; zusätzlich Audit) |
| Allergen | key (14 EU + eigene), name (übersetzt) |

### 2.4 Tischplan und Reservierbarkeit

| Entität | Wichtige Felder |
|---|---|
| Table | tenantId, locationId, areaId, name, seatsMin, seatsMax, shape, x, y, width, height, rotation, accessible, strollerOk, priority, active |
| TableCombination | tenantId, areaId, name, tableIds[], seatsMin, seatsMax, onlineBookable |
| TableState (Bridge-führend) | tableId, status (FREE/OCCUPIED/RESERVED/CLEANING), currentOrderId?, mergedGroupId?, version |

### 2.5 Bestellungen, Bons, Druck

| Entität | Wichtige Felder |
|---|---|
| Order | tenantId, locationId, orderNumber, type (TABLE/COUNTER/TAKEAWAY/DELIVERY), tableIds[], guestCount, reservationId?, guestId?, openedBy, status (OPEN/CLOSED/VOID), businessDate, version |
| OrderLine | orderId, productId, variantId, nameSnapshot, unitPriceCents, quantity, seat, courseId, status (DRAFT/HELD/SENT/VOIDED/RETURNED), taxRateBpSnapshot, taxClassSnapshot, note, priceOverrideBy?, discount… |
| OrderLineModifier | lineId, optionId, nameSnapshot, priceDeltaCents |
| OrderEvent | orderId, type, payload, deviceId, employeeId, eventId (idempotent), seq, hlc, occurredAt – **append-only Journal** |
| Course | tenantId, name, sortOrder |
| ProductionStation | tenantId, locationId, name, type (KITCHEN/COLD/BAR/DESSERT/PASS) |
| Printer | tenantId, locationId, name, host, port, model, protocol (ESC_POS), fallbackPrinterId, status |
| StationPrinterRoute | stationId, printerId, mode (SINGLE/COLLECTIVE) |
| KitchenTicket | orderId, stationId, ticketNumber, kind (NEW/ADDITION/VOID/REPRINT), courseId, status (OPEN/IN_PROGRESS/READY/SERVED), createdAt |
| KitchenTicketItem | ticketId, orderLineId, quantity, status |
| PrintJob | tenantId, printerId, ticketId?/documentId?, payload (gerendert), attempts, status, lastError, idempotencyKey |

### 2.6 Rechnungen, Zahlungen, Kasse (alle append-only)

| Entität | Wichtige Felder |
|---|---|
| Invoice | tenantId, locationId, number (eindeutig je Kreis), sequenceId, type (RECEIPT/INVOICE/CREDIT_NOTE), orderId, correctsInvoiceId?, customerSnapshot (Firma, Adresse, MwSt.-Nr.), issuedAt, issuedBy, deviceId, businessDate, totals (brutto/netto/Steuer), roundingAdjustCents, documentHash, pdfObjectKey |
| InvoiceLine | invoiceId, snapshot (Name, Menge, Einzelpreis, Steuersatz, Rabatte), lineTotalCents |
| InvoiceTaxSummary | invoiceId, taxRateBp, netCents, taxCents, grossCents |
| InvoiceReprint | invoiceId, reprintedAt, reprintedBy, reason („DUPLIKAT") |
| ProvisionalBill | orderId, printedAt, content (Zwischenrechnung, ohne Nummer im Rechnungskreis) |
| Payment | tenantId, invoiceId?/orderId?, method (CASH/CARD/VOUCHER/DEPOSIT/TRANSFER/EXTERNAL), amountCents, tipCents, status, providerId, providerRef, idempotencyKey, cashSessionId?, employeeId, createdAt |
| PaymentAttempt | paymentId, providerRequest (redigiert), providerResponse (redigiert), status, at |
| Refund | paymentId, amountCents, reason, providerRef, status, createdBy |
| ProviderWebhookEvent | provider, eventId (unique), type, payload (redigiert), receivedAt, processedAt |
| CashRegister | tenantId, locationId, name, drawerPrinterId |
| CashSession | registerId, openedBy, openedAt, openingFloatCents, closedBy, closedAt, expectedCents, countedCents, differenceCents, zReportId |
| CashMovement | sessionId, type (SALE/REFUND/PAY_IN/PAY_OUT/TIP_OUT/CORRECTION), amountCents, reason, employeeId, at |
| CashCount | sessionId, denominations (JSON), totalCents, countedBy, at |
| DayClose / ZReport | tenantId, locationId, businessDate, sequenceNo, totals (JSON-Snapshot), generatedAt, generatedBy, hash |

### 2.7 Gutscheine und Anzahlungen (Ledger)

| Entität | Wichtige Felder |
|---|---|
| Voucher | tenantId, codeEncrypted + codeHash (Suche) + codeLast4 (siehe Abschnitt 4), type (FIXED/OPEN), initialValueCents, validUntil, status, buyerGuestId, recipientName, recipientEmail, message, soldVia (ONLINE/POS) |
| VoucherLedgerEntry | voucherId, type (ISSUE/REDEEM/REVERSE_REDEEM/EXTEND/CANCEL/REFUND/EXPIRE/IMPORT), amountCents (+/-), invoiceId?, paymentId?, reason, createdBy, createdAt |
| DepositRule | tenantId, conditions (Personen, Tage, Experience, Service), amountType (FIXED/PER_PERSON/FULL), amountCents, dueHours, refundPolicy |
| Deposit | tenantId, reservationId/eventId, reference (eindeutig), requiredCents, status |
| DepositLedgerEntry | depositId, type (REQUEST/PAID/APPLIED_TO_INVOICE/REFUND/FORFEIT/NO_SHOW_FEE), amountCents, paymentId?, invoiceId?, reason, createdBy |

Saldo = Summe der Ledger-Einträge; kein überschreibbares Saldo-Feld (höchstens ein
abgeleiteter Cache, der aus dem Ledger neu berechnet werden kann).

### 2.8 Reservierung, Gäste, Einwilligungen

| Entität | Wichtige Felder |
|---|---|
| Service | tenantId, locationId, name (Mittag/Abend), weekdays, start, end, lastBookingTime, slotIntervalMin, maxCovers, maxPartySizeOnline, leadTimeMin, overbookingRule |
| DurationRule | serviceId, partySizeFrom, partySizeTo, durationMin |
| ClosedPeriod / Blocking | tenantId, locationId, areaId?, tableId?, from, to, reason |
| Experience | tenantId, name (übersetzt), description, priceCents?, depositRuleId?, availability |
| Reservation | tenantId, locationId, guestId, partySize, children?, startAt, endAt, serviceId, areaPreference, status (PENDING/PENDING_DEPOSIT/CONFIRMED/ARRIVED/PARTIALLY_ARRIVED/SEATED/COMPLETED/CANCELLED/NO_SHOW/LATE), source (WIDGET/PHONE/WALK_IN/EMAIL/IMPORT/…), experienceId?, guestNote, internalNote, tags[], manageTokenHash, version |
| ReservationTable | reservationId, tableId, assignedBy (AUTO/MANUAL) |
| ReservationEvent | reservationId, type, before, after, by, at (Historie) |
| WaitlistEntry | tenantId, guestId, partySize, desiredFrom/To, status, offeredAt, expiresAt |
| Guest | tenantId, firstName, lastName, phoneE164, email, locale, birthday?, company?, address?, tags[], internalNotes, guestNotes, preferredTableIds[], status (ACTIVE/BLOCKED/ANONYMIZED), mergedIntoId? |
| GuestSensitive | guestId, allergies (verschlüsselt), healthNotes (verschlüsselt) – getrennte Tabelle, Zugriff nur mit `guest.sensitive.view`, jeder Lesezugriff protokolliert |
| GuestStats (abgeleitet) | guestId, visits, noShows, cancellations, revenueCents, avgTicketCents, favoriteProductIds |
| Consent | guestId, purpose (MARKETING_EMAIL/MARKETING_SMS/…), granted, textVersionId, source, ip?, at |
| ConsentText | tenantId, purpose, locale, version, text |
| DataSubjectRequest | tenantId, guestId, type (ACCESS/EXPORT/RECTIFY/ERASE/RESTRICT), status, handledBy, dueAt, completedAt |
| RetentionPolicy | tenantId, dataCategory, retentionDays, action (ANONYMIZE/DELETE) |

### 2.9 Benachrichtigungen

| Entität | Wichtige Felder |
|---|---|
| NotificationTemplate | tenantId, key (RESERVATION_CONFIRMED …), channel (EMAIL/SMS), locale, version, subject, body, status (DRAFT/ACTIVE) |
| Notification | tenantId, templateId+version, recipient (redigiert in Logs), channel, status, providerRef, attempts, scheduledAt, sentAt, error |

### 2.10 Gruppen und Events

| Entität | Wichtige Felder |
|---|---|
| EventRequest | tenantId, guestId/company, date, start, end, adults, children, areaIds[], private, status |
| EventOffer | requestId, version, minimumSpendCents, roomFeeCents, items (Menü/Getränkepauschalen), deadlines, status (DRAFT/SENT/ACCEPTED/REJECTED/SUPERSEDED), acceptedAt, acceptanceProof |
| EventGuestChoice | eventId, guestLabel, choices, allergies (sensibel) |
| EventBriefing / ProductionList | abgeleitet, exportierbar |

### 2.11 Lager, Rezepte, Produktion

| Entität | Wichtige Felder |
|---|---|
| Ingredient | tenantId, name, baseUnit, category, minStock, defaultSupplierId |
| Unit / UnitConversion | from, to, factor (Decimal), ingredientId? |
| Supplier | tenantId, name, contact, orderEmail |
| SupplierPrice | supplierId, ingredientId, packUnit, packQty, priceCents, validFrom |
| StockLocation | tenantId, locationId, name |
| StockMovement | tenantId, ingredientId, stockLocationId, type (RECEIPT/SALE_CONSUMPTION/WASTE/BREAKAGE/STAFF_MEAL/COUNT_ADJUST/TRANSFER/PRODUCTION), qty (+/-), unitCostCents, reason, userId, refId – append-only |
| InventoryCount / InventoryCountLine | Inventur mit Soll/Ist |
| Recipe / RecipeLine | productId oder subRecipe, yieldQty, lossPct, lines (ingredientId/subRecipeId, qty, unit) |
| PurchaseOrder / PurchaseOrderLine / GoodsReceipt | Bestellungen und Wareneingang |
| ProductionTask | tenantId, stationId, recipeId?, qty, dueAt, assigneeId, status, doneBy, doneAt, type (MISE/THAW/SOUS_VIDE/REGEN) |

### 2.12 Mitarbeiterzeiten

| Entität | Wichtige Felder |
|---|---|
| Shift | tenantId, employeeId, plannedStart/End |
| TimeEntry | employeeId, type (CLOCK_IN/CLOCK_OUT/BREAK_START/BREAK_END), at, deviceId, correctedById? (Korrektur als neuer Eintrag) |

### 2.13 Synchronisation

| Entität | Wichtige Felder |
|---|---|
| SyncEvent (Cloud) | tenantId, deviceId, eventId (unique), seq, hlc, type, payload, receivedAt, appliedAt, result |
| SyncConflict | tenantId, eventId, resourceType, resourceId, localVersion, remoteVersion, status, resolvedBy |
| DeviceCursor | deviceId, lastPulledVersion |

## 3. Kern-ER-Diagramm (Ausschnitt Kasse)

```mermaid
erDiagram
  TENANT ||--o{ LOCATION : hat
  LOCATION ||--o{ AREA : hat
  AREA ||--o{ TABLE : enthaelt
  ORDER }o--o{ TABLE : belegt
  ORDER ||--o{ ORDER_LINE : enthaelt
  ORDER ||--o{ ORDER_EVENT : protokolliert
  ORDER_LINE ||--o{ ORDER_LINE_MODIFIER : hat
  PRODUCT ||--o{ ORDER_LINE : "verkauft als"
  TAX_CLASS ||--o{ TAX_RATE : "gueltig ab"
  PRODUCT }o--|| TAX_CLASS : nutzt
  ORDER ||--o{ KITCHEN_TICKET : erzeugt
  KITCHEN_TICKET ||--o{ PRINT_JOB : druckt
  ORDER ||--o{ INVOICE : "abgerechnet in"
  INVOICE ||--o{ INVOICE_LINE : enthaelt
  INVOICE ||--o{ INVOICE_TAX_SUMMARY : hat
  INVOICE ||--o| INVOICE : "korrigiert"
  INVOICE ||--o{ PAYMENT : "bezahlt durch"
  PAYMENT ||--o{ REFUND : "erstattet"
  CASH_SESSION ||--o{ CASH_MOVEMENT : bucht
  PAYMENT }o--o| CASH_SESSION : "bar in"
  VOUCHER ||--o{ VOUCHER_LEDGER_ENTRY : bucht
  NUMBER_SEQUENCE ||--o{ INVOICE : nummeriert
```

## 4. Offene Modellierungsfragen

- Werden Rechnungen **pro Zahlung** (jede Teilzahlung eigener Beleg) oder **pro
  Teilrechnung** erzeugt? Vorschlag: pro Teilrechnung (Split) ein Beleg, mehrere
  Zahlungen je Beleg möglich.
- Gutscheincodes: im Klartext speichern (für Wiederversand/Druck nötig) oder nur
  als Hash? Vorschlag: verschlüsselt speichern + Hash für Suche.
- Trinkgeld als Teil der Zahlung oder eigene Position? Vorschlag: Feld `tipCents`
  an der Zahlung, nicht als Rechnungsposition (abhängig von F-LEG-8).
