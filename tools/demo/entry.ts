/**
 * Bündel für die Demo-Seite (nicht Teil des Produkts): dieselbe Domänen- und Drucklogik, die
 * Kasse, Bridge und Cloud verwenden, für den Browser gebündelt. Die Seite (index.html) hält
 * den Zustand und ruft nur diese Funktionen auf.
 */
export { applyCommand, createLocationState, orderTotals, orderBillingState, billCoverage, cashTotals, formatInvoiceNumber, invoiceHash } from '@boho/domain';
export { buildInvoiceReceipt, buildProvisionalReceipt, buildCashClosing, layoutLines, formatMoney } from '@boho/printing';
