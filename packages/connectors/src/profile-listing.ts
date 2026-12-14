interface ListingContext {
  authorize?: () => Promise<unknown>;
  signal?: AbortSignal;
}

/**
 * Tools and specialists share the same catalogue boundary (D178, D179). Read each visible holder as the person.
 * Keep successful replies in registration order. A lost session cancels the listing, whereas one unavailable
 * connector only makes it incomplete. In particular, never identify a silent source after its grant was lost.
 */
export async function listProfile<Holder extends { id: string; source: string }, T>(
  holders: Holder[],
  context: ListingContext,
  budgetMs: number,
  policy: { refresh: () => Promise<void>; current: (holder: Holder) => boolean },
  read: (holder: Holder, context: ListingContext) => Promise<T[]>,
) {
  const authorize = context.authorize;
  let authorityFailure: { error: unknown } | undefined;
  const guarded: ListingContext = {
    signal: AbortSignal.any([AbortSignal.timeout(budgetMs), ...(context.signal ? [context.signal] : [])]),
    authorize:
      authorize &&
      (async () => {
        try {
          return await authorize();
        } catch (error) {
          authorityFailure ??= { error };
          throw error;
        }
      }),
  };
  const replies = await Promise.all(
    holders.map(async holder => {
      try {
        return { holder, rows: await read(holder, guarded) };
      } catch {
        if (authorityFailure) throw authorityFailure.error;
        return { holder, rows: undefined };
      }
    }),
  );
  // The earlier replies have passed their own checks. A slower source may have failed since then without
  // reaching its post-read checks, so refresh once more before releasing the batch.
  if (holders.length > 1 || replies.some(reply => !reply.rows)) {
    await policy.refresh();
    if (authorize) await authorize();
  }
  let complete = true;
  const silent: Array<{ connector: string; source: string }> = [];
  const rows = replies.flatMap(({ holder, rows }) => {
    if (policy.current(holder)) {
      if (rows) return rows;
      silent.push({ connector: holder.id, source: holder.source });
    }
    complete = false;
    return [];
  });
  return { rows, complete, silent };
}
