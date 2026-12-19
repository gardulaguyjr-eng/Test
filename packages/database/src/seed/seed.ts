import { randomInt } from 'node:crypto';
import { checkPinPolicy, hashSecret } from '@boho/auth';
import type { PrismaClient } from '../generated/prisma/client.js';
import { appendAudit } from '../audit.js';
import { provisionTenant } from '../provisioning.js';

/**
 * Synthetische Demo-Daten (OPS-011). Alle Namen, Orte und Adressen sind erfunden; E-Mail-Adressen
 * liegen unter example.com (RFC 2606). Keine echten BOHO-Kunden- oder Finanzdaten.
 */
export const DEMO = {
  platformAdmin: 'platform@boho-demo.example.com',
  tenants: [
    {
      slug: 'demo-bistro',
      name: 'Bistro Démo',
      legalName: 'Bistro Démo SARL (fiktiv)',
      location: 'Testville – Salle principale',
      users: [
        { email: 'owner@demo-bistro.example.com', role: 'OWNER' },
        { email: 'manager@demo-bistro.example.com', role: 'MANAGER' },
        { email: 'compta@demo-bistro.example.com', role: 'ACCOUNTING' },
        { email: 'host@demo-bistro.example.com', role: 'HOST' },
      ],
      employees: [
        { name: 'Alex Service', role: 'SERVICE' },
        { name: 'Sam Bar', role: 'BAR' },
        { name: 'Robin Cuisine', role: 'KITCHEN' },
        { name: 'Charlie Extra', role: 'TEMPORARY_STAFF' },
      ],
    },
    {
      slug: 'demo-isolation',
      name: 'Café Isolation Test',
      legalName: 'Café Isolation Test SARL (fiktiv)',
      location: 'Exempleburg – Comptoir',
      users: [{ email: 'owner@demo-isolation.example.com', role: 'OWNER' }],
      employees: [{ name: 'Kim Service', role: 'SERVICE' }],
    },
  ],
} as const;

export interface SeedOptions {
  password: string;
  /** Feste PINs für Tests; sonst zufällig */
  pinFor?: (employeeName: string) => string;
  log?: (line: string) => void;
}

export interface SeedResult {
  tenants: Record<string, { tenantId: string; locationId: string; roleIds: Record<string, string> }>;
  pins: Record<string, string>;
}

function randomPin(): string {
  for (;;) {
    const pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
    if (checkPinPolicy(pin).length === 0) return pin;
  }
}

/** Erwartet einen Client mit der Rolle boho_system. Idempotent: vorhandene Demo-Mandanten werden übersprungen. */
export async function seedDemo(system: PrismaClient, opts: SeedOptions): Promise<SeedResult> {
  const log = opts.log ?? (() => undefined);
  const passwordHash = await hashSecret(opts.password);
  const result: SeedResult = { tenants: {}, pins: {} };
  const correlationId = `seed-${Date.now()}`;

  await system.$transaction(async (tx) => {
    const existingAdmin = await tx.user.findUnique({ where: { email: DEMO.platformAdmin } });
    if (!existingAdmin) {
      const admin = await tx.user.create({ data: { email: DEMO.platformAdmin, passwordHash, isPlatformAdmin: true } });
      await appendAudit(tx, {
        tenantId: null, action: 'user.created', resourceType: 'user', resourceId: admin.id,
        after: { email: admin.email, isPlatformAdmin: true }, reason: 'seed', correlationId,
      });
      log(`Plattform-Admin: ${DEMO.platformAdmin}`);
    }
  });

  for (const t of DEMO.tenants) {
    const pins = await system.$transaction(
      async (tx) => {
        const created: Record<string, string> = {};
        if (await tx.tenant.findUnique({ where: { slug: t.slug } })) {
          log(`Mandant ${t.slug} existiert bereits – übersprungen`);
          return created;
        }
        const p = await provisionTenant(tx, { slug: t.slug, name: t.name, legalName: t.legalName, location: { name: t.location } });
        result.tenants[t.slug] = { tenantId: p.tenantId, locationId: p.locationId, roleIds: p.roleIds };
        await appendAudit(tx, {
          tenantId: p.tenantId, action: 'tenant.created', resourceType: 'tenant', resourceId: p.tenantId,
          after: { slug: t.slug, name: t.name }, reason: 'seed', correlationId,
        });
        for (const u of t.users) {
          const user = await tx.user.create({ data: { email: u.email, passwordHash } });
          const m = await tx.membership.create({ data: { tenantId: p.tenantId, userId: user.id } });
          await tx.roleAssignment.create({ data: { tenantId: p.tenantId, roleId: p.roleIds[u.role]!, membershipId: m.id } });
          await appendAudit(tx, {
            tenantId: p.tenantId, action: 'user.created', resourceType: 'user', resourceId: user.id,
            after: { email: u.email, roles: [u.role] }, reason: 'seed', correlationId,
          });
        }
        for (const e of t.employees) {
          const pin = opts.pinFor?.(e.name) ?? randomPin();
          const emp = await tx.employee.create({
            data: { tenantId: p.tenantId, displayName: e.name, pinHash: await hashSecret(pin) },
          });
          await tx.roleAssignment.create({
            data: { tenantId: p.tenantId, roleId: p.roleIds[e.role]!, employeeId: emp.id, locationId: p.locationId },
          });
          await appendAudit(tx, {
            tenantId: p.tenantId, action: 'employee.created', resourceType: 'employee', resourceId: emp.id,
            after: { displayName: e.name, roles: [e.role] }, reason: 'seed', correlationId,
          });
          created[`${t.slug}/${e.name}`] = pin;
        }
        log(`Mandant ${t.slug} angelegt (${t.users.length} Benutzer, ${t.employees.length} Mitarbeiter)`);
        return created;
      },
      { timeout: 60_000 },
    );
    Object.assign(result.pins, pins);
  }
  return result;
}
