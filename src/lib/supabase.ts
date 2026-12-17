import { createClient } from './supabase/client';

type Client = ReturnType<typeof createClient>;
let client: Client | undefined;

// Importing shared dashboard components in /demo must not start an auth session.
export const supabase = new Proxy({} as Client, {
  get(_target, property) {
    client ??= createClient();
    const value = Reflect.get(client, property);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
