/**
 * Promise.all for queries on one transaction. A transaction is a single connection, so
 * queries can't run in parallel anyway, and pg is removing its implicit queueing (pg@9).
 */
export async function inOrder<T extends readonly unknown[]>(tasks: {
  [K in keyof T]: () => Promise<T[K]>;
}): Promise<T> {
  const results: unknown[] = [];
  for (const task of tasks) results.push(await task());
  return results as unknown as T;
}
