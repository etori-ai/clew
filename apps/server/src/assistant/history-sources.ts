import type { MessageMeta } from '@clew/contracts';

/**
 * An answer may repeat anything in the prompt, including a table name or a note the model never explicitly
 * quoted. Require those same inputs on the next turn. This also covers a follow-up that paraphrases an answer:
 * its own prompt must include every source of the earlier text. A failed lookup supplies no ids.
 */
export function historySources(material: string[] = [], notes: string[] = []) {
  const basis = {
    ...(material.length ? { material } : {}),
    ...(notes.length ? { notes } : {}),
  };
  const available = (meta: MessageMeta | undefined): boolean =>
    (meta?.basis?.material ?? []).every(ref => material.includes(ref)) &&
    (meta?.basis?.notes ?? []).every(id => notes.includes(id)) &&
    // Receipts and steps can predate the basis fields or record something created during the turn.
    (meta?.materialSteps ?? []).every(step => step.items.every(ref => material.includes(ref))) &&
    (meta?.acts ?? []).every(act => {
      if (act.kind === 'note') return notes.includes(act.id);
      return act.kind !== 'removed' || act.of !== 'note';
    });
  return { basis, available };
}
