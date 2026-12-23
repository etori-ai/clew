import { describe, expect, test } from 'bun:test';
import { checkMandate, type MandateCheck, type PersonalMandate } from '../../apps/server/src/threads/mandates';

const action = { personId: 'owner', connector: 'desk', capability: 'desk.createCase' };
const base = { ...action, id: 'grant-1', revoked: false };
const decision: MandateCheck = {
  ...action,
  stage: 'decision',
  now: 100,
  authorized: true,
  adminPermits: true,
  allowedKinds: ['once', 'conversation', 'period', 'ongoing'],
  standing: false,
  conversationId: 'chat-1',
  requestId: 'request-1',
  decisionId: 'decision-1',
};
const dispatch: MandateCheck = { ...decision, stage: 'dispatch', mandateId: base.id };
const once = { ...base, kind: 'once', requestId: decision.requestId } as const;
const conversation = { ...base, kind: 'conversation', conversationId: decision.conversationId } as const;
const period = { ...base, kind: 'period', from: 100, until: 200 } as const;
const ongoing = { ...base, kind: 'ongoing' } as const;
const grants: PersonalMandate[] = [{ ...once, reservedBy: decision.decisionId }, conversation, period, ongoing];
const automatic = { kind: 'automatic', mandateId: base.id } as const;
const confirm = { kind: 'confirm' } as const;

describe('personal mandates for an automatic decision', () => {
  for (const check of [decision, dispatch]) {
    test(`${check.stage}: only a person with current access can confirm`, () => {
      expect(checkMandate(check)).toEqual(confirm);
      expect(checkMandate({ ...check, authorized: false })).toEqual({ kind: 'denied' });
    });

    for (const grant of grants) {
      test(`${check.stage}: ${grant.kind} remains subject to current authority, policy and grant`, () => {
        expect(checkMandate(check, grant)).toEqual(automatic);
        expect(checkMandate({ ...check, authorized: false }, grant)).toEqual({ kind: 'denied' });
        expect(checkMandate(check, { ...grant, revoked: true })).toEqual(confirm);
        for (const change of [
          { personId: 'another-owner' },
          { connector: 'another-desk' },
          { capability: 'desk.deleteCase' },
          { adminPermits: false },
          { allowedKinds: check.allowedKinds.filter(k => k !== grant.kind) },
          { standing: true },
        ])
          expect(checkMandate({ ...check, ...change }, grant)).toEqual(confirm);
      });
    }
  }

  test('only an exact request can reserve a once grant and dispatch needs the same reservation', () => {
    expect(checkMandate({ ...decision, requestId: 'other' }, once)).toEqual(confirm);
    expect(checkMandate(decision, once)).toEqual({ ...automatic, reserveFor: decision.decisionId });
    expect(checkMandate(dispatch, once)).toEqual(confirm);
    const reserved = { ...once, reservedBy: decision.decisionId };
    expect(checkMandate({ ...decision, decisionId: 'other' }, reserved)).toEqual(confirm);
    expect(checkMandate({ ...dispatch, decisionId: 'other' }, reserved)).toEqual(confirm);
    expect(checkMandate({ ...dispatch, requestId: 'other' }, reserved)).toEqual(confirm);
  });

  test('conversation scope does not follow the person to another conversation', () => {
    expect(checkMandate({ ...decision, conversationId: 'chat-2' }, conversation)).toEqual(confirm);
    expect(checkMandate({ ...dispatch, conversationId: 'chat-2' }, conversation)).toEqual(confirm);
  });

  test('period includes the start, expires before dispatch at the end and rejects invalid bounds', () => {
    expect(checkMandate({ ...decision, now: 99 }, period)).toEqual(confirm);
    expect(checkMandate(decision, period)).toEqual(automatic);
    expect(checkMandate({ ...dispatch, now: 199 }, period)).toEqual(automatic);
    expect(checkMandate({ ...dispatch, now: 200 }, period)).toEqual(confirm);
    expect(checkMandate(decision, { ...period, until: Infinity })).toEqual(confirm);
  });

  test('a new ongoing grant cannot authorize a dispatch for an earlier grant', () => {
    expect(checkMandate(dispatch, { ...ongoing, id: 'grant-2' })).toEqual(confirm);
  });
});
