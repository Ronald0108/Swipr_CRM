import { diff, values } from './contact-sync.ts';

function check(value: unknown, expected: unknown) {
  if (JSON.stringify(value) !== JSON.stringify(expected)) {
    throw new Error(JSON.stringify({ value, expected }));
  }
}

Deno.test('100 linked contacts, three edits, independent providers and retry', () => {
  const keys = ['name', 'email', 'company', 'title', 'phone', 'notes'];
  const contacts = Array.from({ length: 100 }, (_, i) => ({
    name: 'Test ' + i, title: 'Manager', phone: '123', status: 'new', notes: '',
  }));
  const hubspot = contacts.map(row => values(row, keys));
  const salesforce = structuredClone(hubspot);
  const pending = (base: typeof hubspot) => contacts.flatMap((row, i) => {
    const changes = diff(values(row, keys), base[i]);
    return Object.keys(changes).length ? [{ i, changes }] : [];
  });
  contacts[4].status = 'lost';
  contacts[5].title = 'Position';
  contacts[6].phone = '';
  contacts[7].title = 'Director';
  contacts[7].title = 'Manager';
  check(pending(hubspot), []);
  contacts[2].title = 'Director';
  contacts[43].phone = '456';
  contacts[99].notes = 'meeting';
  const sent = pending(hubspot);
  check(sent, [{i:2,changes:{title:'Director'}},{i:43,changes:{phone:'456'}},{i:99,changes:{notes:'meeting'}}]);
  // The last write fails and a newer edit arrives while the other writes are in flight.
  contacts[2].title = 'President';
  for (const { i, changes } of sent.slice(0,2)) Object.assign(hubspot[i], changes);
  check(pending(hubspot).map(row => row.i), [2,99]);
  for (const { i, changes } of pending(hubspot)) Object.assign(hubspot[i], changes);
  check(pending(hubspot), []);
  check(pending(salesforce).length, 3);
});
