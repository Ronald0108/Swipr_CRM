import { contacts } from '../_shared/contact-sync.ts';

Deno.serve(contacts('salesforce', 'import'));
