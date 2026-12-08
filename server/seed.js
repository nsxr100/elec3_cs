import {decorateSampleListing} from './listing-catalog.js';
import { randomUUID } from 'node:crypto';

export const DEMO_STUDENT = '11111111-1111-4111-8111-111111111111';
export const DEMO_LANDLORD = '22222222-2222-4222-8222-222222222222';
export const OTHER_STUDENT = '33333333-3333-4333-8333-333333333333';
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
export const money = value => Math.round(Number(value) * 100) / 100;
export function seed() {
  const profiles = [
    { id: DEMO_STUDENT, name: 'Alex Reyes', email: 'alex@demo.local', role: 'student' },
    { id: DEMO_LANDLORD, name: 'Sam Mendoza', email: 'sam@demo.local', role: 'landlord' },
    { id: OTHER_STUDENT, name: 'Jamie Cruz', email: 'jamie@demo.local', role: 'student' },
  ];
  const homes = [
    ['The Willow House', 'Dagupan City', 'Tapuac, Dagupan City, Pangasinan', 3500, 'Private room', 6, 2, 1, 0.6, ['Wi-Fi', 'Study area', 'Kitchen', 'CCTV'], 'room-1.jpg', 'A little quiet, a lot of comfort. A bright private room with a dedicated study corner and friendly shared spaces, just a short walk from campus.'],
    ['Casa Verde Residences', 'Dagupan City', 'Perez Boulevard, Dagupan City, Pangasinan', 2800, 'Shared room', 8, 4, 2, 0.8, ['Wi-Fi', 'Laundry', 'Kitchen'], 'room-2.jpg', 'Make room for new friendships. Spacious shared rooms, plenty of daylight, and a convenient location near public transport and everyday essentials.'],
    ['Northside Studios', 'Calasiao', 'Poblacion, Calasiao, Pangasinan', 5200, 'Studio', 3, 1, 1, 2.1, ['Wi-Fi', 'Air conditioning', 'Private bath', 'Parking'], 'room-3.jpg', 'Your own space to settle in. Thoughtfully furnished studios with a private bathroom, reliable internet, and room to focus.'],
    ['The Study Nook', 'Dagupan City', 'Lucao, Dagupan City, Pangasinan', 3200, 'Private room', 5, 2, 1, 1.2, ['Wi-Fi', 'Study area', 'CCTV'], 'room-4.jpg', 'A peaceful base for busy semesters. Enjoy comfortable furnishings, a quiet study environment, and easy access to cafés and campus.'],
    ['Amihan Student Living', 'Lingayen', 'Poblacion, Lingayen, Pangasinan', 2400, 'Bedspace', 12, 5, 2, 0.5, ['Wi-Fi', 'Kitchen', 'Laundry', 'CCTV'], 'room-5.jpg', 'An affordable place with a welcoming community. Shared facilities are kept tidy, with everyday conveniences close by.'],
    ['Sunday Corner', 'Dagupan City', 'Burgos Street, Dagupan City, Pangasinan', 4500, 'Studio', 4, 0, 1, 1.5, ['Wi-Fi', 'Air conditioning', 'Private bath'], 'room-6.jpg', 'An inviting corner for an independent routine. Comfortable studio living, good natural light, and a central neighborhood.'],
  ];
  const listings = homes.map((h, i) => ({ id: `a0000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, owner_id: DEMO_LANDLORD, title: h[0], city: h[1], address: h[2], price: h[3], room_type: h[4], capacity: h[5], available: h[6], bathrooms: h[7], distance: h[8], amenities: h[9], image: `/images/${h[10]}`, description: h[11], rules: 'No smoking indoors. Quiet hours from 10 PM to 6 AM. Visitors by arrangement.', created_at: new Date().toISOString() }));
  const leases = [
    { id: randomUUID(), landlord_id: DEMO_LANDLORD, student_id: DEMO_STUDENT, tenant_name: 'Alex Reyes', tenant_email: 'alex@demo.local', listing_id: listings[0].id, room: 'Room 02', monthly_rent: 3500, due_day: 5, start_date: '2026-10-01', end_date: '2027-05-31' },
    { id: randomUUID(), landlord_id: DEMO_LANDLORD, student_id: OTHER_STUDENT, tenant_name: 'Jamie Cruz', tenant_email: 'jamie@demo.local', listing_id: listings[1].id, room: 'Room 04 · Bed A', monthly_rent: 2800, due_day: 10, start_date: '2026-10-01', end_date: '2027-05-31' },
  ];
  const current = today().slice(0, 7);
  const previousDate = new Date(`${current}-15T12:00:00Z`);
  previousDate.setUTCMonth(previousDate.getUTCMonth() - 1);
  const previous = previousDate.toISOString().slice(0, 7);
  const charges = leases.flatMap(lease => [previous, current].map(month => ({ id: randomUUID(), lease_id: lease.id, month, amount: lease.monthly_rent, due_date: `${month}-${String(lease.due_day).padStart(2, '0')}` })));
  const payments = charges.filter(c => c.month === previous).map(c => ({ id: randomUUID(), charge_id: c.id, amount: c.amount, paid_on: `${previous}-05`, method: 'Bank transfer', reference: `DEMO-${c.id.slice(0, 5)}`, created_at: new Date().toISOString() }));
  const inquiries = [{ id: randomUUID(), listing_id: listings[2].id, student_id: DEMO_STUDENT, student_name: 'Alex Reyes', message: 'Hi! Is it possible to schedule a viewing this weekend? I’m looking for a place for next semester.', reply: '', status: 'New', created_at: new Date().toISOString() }];
  return { profiles, listings:listings.map(decorateSampleListing), leases, charges, payments, inquiries, favorites: [] };
}
