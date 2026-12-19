import { TENANT_ROLE_TEMPLATES } from '@boho/permissions';
import { messages } from '@boho/translations';
import type { Tx } from './client.js';
import { Prisma } from './generated/prisma/client.js';

export interface ProvisionTenantInput {
  slug: string;
  name: string;
  legalName?: string | null;
  defaultLocale?: string;
  location: { name: string; timezone?: string; businessDayCutoff?: string };
  /** Bestehender globaler Benutzer, der OWNER des neuen Mandanten wird. */
  ownerUserId?: string;
  actorUserId?: string | null;
}

export interface ProvisionedTenant {
  tenantId: string;
  locationId: string;
  roleIds: Record<string, string>;
  ownerMembershipId: string | null;
}

/** Übersetzter Rollenname aus den Übersetzungsdateien (DB-012). */
export function systemRoleName(key: string): Prisma.InputJsonValue {
  const k = key as keyof typeof messages.fr.roleNames;
  return { fr: messages.fr.roleNames[k], de: messages.de.roleNames[k], en: messages.en.roleNames[k] };
}

/**
 * Legt einen Mandanten mit erstem Standort und Kopien aller mandantenfähigen Systemrollen an
 * (TEN-003, PERM-002, PERM-010). Muss mit der Systemrolle in einer Transaktion laufen.
 */
export async function provisionTenant(tx: Tx, input: ProvisionTenantInput): Promise<ProvisionedTenant> {
  const actor = input.actorUserId ?? null;
  const tenant = await tx.tenant.create({
    data: {
      slug: input.slug,
      name: input.name,
      legalName: input.legalName ?? null,
      defaultLocale: input.defaultLocale ?? 'fr',
      createdBy: actor,
      updatedBy: actor,
    },
  });
  const location = await tx.location.create({
    data: {
      tenantId: tenant.id,
      name: input.location.name,
      timezone: input.location.timezone ?? 'Europe/Luxembourg',
      businessDayCutoff: input.location.businessDayCutoff ?? '05:00',
      createdBy: actor,
      updatedBy: actor,
    },
  });
  const roleIds: Record<string, string> = {};
  for (const tpl of TENANT_ROLE_TEMPLATES) {
    const role = await tx.role.create({
      data: {
        tenantId: tenant.id,
        key: tpl.key,
        name: systemRoleName(tpl.key),
        isSystem: true,
        requiresMfa: tpl.requiresMfa,
        createdBy: actor,
        updatedBy: actor,
      },
    });
    roleIds[tpl.key] = role.id;
    if (tpl.grants.length > 0) {
      await tx.rolePermission.createMany({
        data: tpl.grants.map((gr) => ({
          tenantId: tenant.id,
          roleId: role.id,
          permissionKey: gr.key,
          constraints: gr.constraints ? (gr.constraints as Prisma.InputJsonValue) : Prisma.DbNull,
          createdBy: actor,
        })),
      });
    }
  }
  let ownerMembershipId: string | null = null;
  if (input.ownerUserId) {
    const m = await tx.membership.create({
      data: { tenantId: tenant.id, userId: input.ownerUserId, createdBy: actor, updatedBy: actor },
    });
    ownerMembershipId = m.id;
    await tx.roleAssignment.create({
      data: { tenantId: tenant.id, roleId: roleIds.OWNER!, membershipId: m.id, locationId: null, createdBy: actor },
    });
  }
  return { tenantId: tenant.id, locationId: location.id, roleIds, ownerMembershipId };
}
