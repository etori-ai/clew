import { describe, expect, test } from 'bun:test';
import { decodeJwt } from 'jose';
import { checkContract } from '../../packages/contracts/src/index';
import { actorOf, type Actor } from '../../packages/connectors/src/index';
import { ActorSchema } from '../../packages/connectors/src/protocol';
import { assertionFor, testAuthority } from '../connector-authority';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { manifest as hrManifest } from '../../connectors/hr/connector.mjs';
import { personFields, phoneOf } from '../../apps/server/src/person-context';

/**
 * D165: the person's work address and phone number from Clew's directory, for a form a connector fills in for them.
 * They are on the authenticated context, and leave the process only to a connector whose manifest takes them
 * (`contact`), in the request's body and its assertion alike, never in the callback grant.
 */
const person: Actor = {
  id: 'p',
  name: 'Sara Nyström',
  unitId: 'u-a',
  unitLabel: 'A',
  role: 'employee',
  email: 'sara.nystrom@exempel.se',
  phone: '060-19 10 00',
};

describe('the person’s address and phone number (D165)', () => {
  test('the number is the work one, else the mobile one, else the first the directory has', () => {
    expect(
      phoneOf([
        { type: 'mobile', value: '070-111 11 11' },
        { type: 'work', value: '060-19 10 00' },
      ]),
    ).toBe('060-19 10 00');
    expect(
      phoneOf([
        { type: 'other', value: '060-1' },
        { type: 'Mobile', value: ' 070-111 11 11 ' },
      ]),
    ).toBe('070-111 11 11');
    expect(phoneOf([{ type: 'other', value: '060-1' }])).toBe('060-1');
    expect(phoneOf([{ type: 'work', value: '  ' }])).toBeUndefined();
    expect(phoneOf([])).toBeUndefined();
    expect(phoneOf(null)).toBeUndefined();
  });

  test('the authenticated context carries them from the access record, and nothing where the directory has none', () => {
    const access = (email: string | null, phoneNumbers: Array<{ type: string; value: string }>) =>
      ({
        person: { id: 'p', name: 'Sara Nyström', organisationId: 'o', userName: 'sara', email, phoneNumbers },
        grant: { unitId: 'u-a', unitLabel: 'A', role: 'employee', capabilities: [] },
      }) as never;
    expect(
      personFields(access('sara.nystrom@exempel.se', [{ type: 'work', value: '060-19 10 00' }]), [], 'v'),
    ).toMatchObject({ email: 'sara.nystrom@exempel.se', phone: '060-19 10 00' });
    const bare = personFields(access(null, []), [], 'v');
    expect(bare).not.toHaveProperty('email');
    expect(bare).not.toHaveProperty('phone');
  });

  test('the protocol’s actor takes them, as strings of a bounded length', () => {
    expect(checkContract(ActorSchema, actorOf(person))).toBe(true);
    expect(checkContract(ActorSchema, { ...actorOf(person), email: '' })).toBe(false);
    expect(checkContract(ActorSchema, { ...actorOf(person), phone: 'x'.repeat(65) })).toBe(false);
  });

  test('only a connector whose manifest takes them is sent them, in the body and in the assertion alike, never in the callback grant', async () => {
    const posted = async (manifest: Record<string, unknown>) => {
      const seen: Array<{ body: { actor: Actor }; claims: { actor: Actor } }> = [];
      const fetch: FetchLike = async (_url, init) => {
        const bearer = String((init?.headers as Record<string, string>).authorization).replace(/^Bearer /, '');
        seen.push({ body: JSON.parse(String(init?.body)), claims: decodeJwt(bearer) as { actor: Actor } });
        return Response.json({ drafts: [] });
      };
      const connector = remoteConnector(parseManifest(manifest, 'hr'), {
        url: 'http://hr',
        assert: assertionFor('hr', 'test-secret-test-secret'),
        fetch,
      });
      await connector.scan!(person, {} as never);
      return seen[0]!;
    };
    const { contact: _, ...untaking } = hrManifest as Record<string, unknown>;
    const untold = await posted(untaking);
    for (const actor of [untold.body.actor, untold.claims.actor]) {
      expect(actor).not.toHaveProperty('email');
      expect(actor).not.toHaveProperty('phone');
    }
    const told = await posted({ ...untaking, contact: true });
    for (const actor of [told.body.actor, told.claims.actor])
      expect(actor).toMatchObject({ email: 'sara.nystrom@exempel.se', phone: '060-19 10 00' });

    const authority = await testAuthority();
    const claims = decodeJwt(await authority.assert('src', actorOf(person), ['src.read'])) as {
      actor: Actor;
      callback: string;
    };
    expect(claims.actor).toMatchObject({ email: 'sara.nystrom@exempel.se', phone: '060-19 10 00' });
    const callback = decodeJwt(claims.callback) as { actor: Actor };
    expect(callback.actor).not.toHaveProperty('email');
    expect(callback.actor).not.toHaveProperty('phone');
  });
});
