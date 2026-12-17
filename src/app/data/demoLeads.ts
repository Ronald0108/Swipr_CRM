import type { Lead } from './leads';

const contacts = [
  ['Maya Chen', 'Fieldwork Studio', 'Operations Manager', 'Design'],
  ['Sam Rivera', 'Juniper Supply', 'Sales Lead', 'Retail'],
  ['Jordan Lee', 'Cedar Analytics', 'Founder', 'Analytics'],
];

export function createDemoLeads(): Lead[] {
  return contacts.map(([name, company, title, industry], index) => ({
    id: `demo-lead-${index + 1}`,
    name, company, title, industry,
    phone: index === 1 ? '' : `+1 202-555-01${String(index).padStart(2, '0')}`,
    email: `lead${index + 1}@example.com`,
    dealSize: `$${(index + 1) * 5},000`,
    dealSizeNum: (index + 1) * 5000,
    score: 95 - index * 4,
    lastContact: 'Not contacted',
    notes: ['Recently promoted to Operations Director.', 'Waiting for a phone number.', 'Follow up on the pricing request.'][index],
    status: 'new',
    avatar: '',
    location: 'New York, NY',
    source: 'HubSpot',
    callAttempts: 0,
    timezone: 'America/New_York',
    tags: ['Demo', index % 2 === 0 ? 'Inbound' : 'Outbound'],
    companySize: '11-50',
  }));
}
