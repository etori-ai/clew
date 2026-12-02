import { and, eq, inArray, like } from 'drizzle-orm';
import { database, schema } from '@clew/db';
import type { AuthenticatedContext } from '@clew/contracts';
import type { EntranceContactPerson } from '@clew/contracts/entrances';
import { UNIT_KEY } from '@clew/contracts/scim-group-key';
import { nearestHolder, nearestLead } from '../modules/entrances/domain';
import type { EntranceDirectory } from '../modules/entrances/ports';
import type { StaffUsecases } from '../modules/people/usecases';

/**
 * Who holds a contact block's role for one reader (D165 item 9; `EntranceContactRoleSchema`), from the directory Clew
 * has been pushed, asked when a page is read and kept nowhere: the organisation's tree of `unit:` groups (D99), who
 * holds a position (`position:<code>`, D108 item 5) and on which units they are, and who leads which unit (D149). The
 * choice is the module's (`nearestHolder`, `nearestLead`); the person is then read as the directory gives a colleague
 * to the reader (`person`), so the block says no more of them than their page would. A reader with no unit, a role
 * nobody holds and a person no longer active are nobody: the block is not drawn.
 *
 * Over reads it is handed, so the choice is tested on reads of a test's own and on Postgres
 * (`tests/db/entrance-contacts.test.ts`); `composition/entrances.ts` binds the server's.
 */
export interface ContactReads {
  /** The organisation's units, each with the unit above it. */
  tree(organisationId: string): Promise<Array<{ id: string; parentId: string | null }>>;
  /** The active people of the organisation who hold the position, with every unit they belong to or lead. */
  holders(organisationId: string, code: string): Promise<Array<{ id: string; name: string; units: string[] }>>;
  /** Who of the organisation's active people leads which unit. */
  leads(organisationId: string): Promise<Array<{ unitId: string; id: string; name: string }>>;
  /** The person as the directory gives a colleague to this reader, or undefined for nobody active. */
  person(persona: AuthenticatedContext, id: string): Promise<EntranceContactPerson | undefined>;
}
export function directoryContacts(reads: ContactReads): EntranceDirectory {
  return {
    async contact(persona, role) {
      if (!persona.unitId) return undefined;
      const tree = new Map((await reads.tree(persona.organisationId)).map(unit => [unit.id, unit.parentId]));
      let id: string | undefined;
      if (role.kind === 'position')
        id = nearestHolder(tree, persona.unitId, persona.id, await reads.holders(persona.organisationId, role.code));
      else {
        const leads = new Map<string, Array<{ id: string; name: string }>>();
        for (const lead of await reads.leads(persona.organisationId))
          leads.set(lead.unitId, [...(leads.get(lead.unitId) ?? []), { id: lead.id, name: lead.name }]);
        id = nearestLead(tree, persona.unitId, persona.id, leads);
      }
      return id === undefined ? undefined : reads.person(persona, id);
    },
  };
}

/** The tree, the holders and the leads read from Postgres, three statements at most; the person by `person`. */
export function postgresContactReads(person: ContactReads['person']): ContactReads {
  const active = (organisationId: string) =>
    and(eq(schema.people.organisationId, organisationId), eq(schema.people.enabled, true));
  return {
    async tree(organisationId) {
      const rows = await database()
        .select({ key: schema.groups.externalId, parentId: schema.groups.parentUnitId })
        .from(schema.groups)
        .where(and(eq(schema.groups.organisationId, organisationId), like(schema.groups.externalId, UNIT_KEY + '%')));
      return rows.map(row => ({ id: row.key!.slice(UNIT_KEY.length), parentId: row.parentId }));
    },
    async holders(organisationId, code) {
      const people = await database()
        .select({ id: schema.people.id, name: schema.people.name })
        .from(schema.personPositions)
        .innerJoin(schema.positions, eq(schema.positions.id, schema.personPositions.positionId))
        .innerJoin(schema.people, eq(schema.people.id, schema.personPositions.personId))
        .where(
          and(
            eq(schema.positions.organisationId, organisationId),
            eq(schema.positions.code, code),
            active(organisationId),
          ),
        );
      if (!people.length) return [];
      const ids = people.map(p => p.id);
      const [belongs, leads] = await Promise.all([
        database()
          .select({ personId: schema.assignments.personId, unitId: schema.assignments.unitId })
          .from(schema.assignments)
          .where(inArray(schema.assignments.personId, ids)),
        database()
          .select({ personId: schema.unitLeads.personId, unitId: schema.unitLeads.unitId })
          .from(schema.unitLeads)
          .where(inArray(schema.unitLeads.personId, ids)),
      ]);
      return people.map(p => ({
        ...p,
        units: [...new Set([...belongs, ...leads].filter(row => row.personId === p.id).map(row => row.unitId))],
      }));
    },
    leads: organisationId =>
      database()
        .select({ unitId: schema.unitLeads.unitId, id: schema.people.id, name: schema.people.name })
        .from(schema.unitLeads)
        .innerJoin(schema.people, eq(schema.people.id, schema.unitLeads.personId))
        .where(active(organisationId)),
    person,
  };
}

/**
 * A contact person as the directory gives a colleague to the reader (D97; D155, their page): the name, the title their
 * page shows, the unit of their main employment, whether they have a photo, the e-mail and the phone numbers. Read
 * through the people's own use case, so it is the reader's view of an active colleague of their organisation and
 * nobody else's.
 */
export const colleagueOf =
  (person: StaffUsecases['person']): ContactReads['person'] =>
  async (persona, id) => {
    const found = await person(persona, id, true);
    if (!found) return undefined;
    const main = found.profile?.employments[0];
    const title = found.profile?.title ?? main?.title ?? undefined;
    const unit = main?.unitLabel ?? found.unit?.unitLabel;
    return {
      id: found.id,
      name: found.name,
      ...(title ? { title } : {}),
      ...(unit ? { unit } : {}),
      ...(found.hasPhoto ? { hasPhoto: true as const } : {}),
      ...(found.profile?.email ? { email: found.profile.email } : {}),
      ...(found.profile?.phoneNumbers.length
        ? { phones: found.profile.phoneNumbers.map(phone => ({ type: phone.type, value: phone.value })) }
        : {}),
    };
  };
