import { useLiveQuery } from 'dexie-react-hooks';

/** Never expose a previous context's asynchronous query result. */
export function useScopedQuery<T>(query: () => T | Promise<T>, deps: unknown[] = []): T | undefined {
  const scope = JSON.stringify(deps);
  const result = useLiveQuery(async () => ({ scope, value: await query() }), deps);
  return result?.scope === scope ? result.value : undefined;
}

