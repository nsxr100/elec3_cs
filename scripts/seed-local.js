import {decorateSampleListing} from '../server/listing-catalog.js';
import {sampleLandlordNames} from '../server/sample-landlord-names.js';
import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { LocalStore } from '../server/store.js';
import { hashPassword } from '../server/accounts.js';
import { DEMO_STUDENT, DEMO_LANDLORD, OTHER_STUDENT } from '../server/seed.js';

export const PASSWORD='StudyOnly!2026';
export function stableId(label) {
  const value=createHash('sha256').update(label).digest('hex');
  return `${value.slice(0,8)}-${value.slice(8,12)}-4${value.slice(13,16)}-8${value.slice(17,20)}-${value.slice(20,32)}`;
}
export async function seedPresentation(store) {
  const profiles=[];
  for(const role of ['student','landlord']) for(let i=0;i<20;i++) {
    const special=role==='student'?[DEMO_STUDENT,OTHER_STUDENT]:[DEMO_LANDLORD];
    profiles.push({id:special[i] || stableId(`profile/${role}/${i}`),name:role==='landlord'?sampleLandlordNames[i]:`Sample ${role} ${i+1}`,email:`${role}${String(i+1).padStart(2,'0')}@example.test`,role,password_hash:await hashPassword(PASSWORD)});
  }
  return store.transaction(data=>{
    for(const p of profiles) {
      const existing=data.profiles.find(x=>x.id===p.id);
      if(existing) Object.assign(existing,{email:p.email,...(!existing.password_hash?{password_hash:p.password_hash}:{})}); else data.profiles.push(p);
    }
    const add=(table,row)=>{if(!data[table].some(x=>x.id===row.id))data[table].push(row);};
    const template=data.listings[0];
    const students=profiles.filter(p=>p.role==='student'),landlords=profiles.filter(p=>p.role==='landlord');
    for(let i=0;i<20;i++) {
      const listing={...template,id:stableId('listing/'+i),owner_id:landlords[i].id,title:`Study residence ${i+1}`,price:3000+i*50,address:`Sample Road ${i+1}, Lingayen, Pangasinan`,available:3,created_at:new Date().toISOString()};
      add('listings',decorateSampleListing(listing));
      const lease={id:stableId('lease/'+i),listing_id:listing.id,landlord_id:landlords[i].id,student_id:students[i].id,tenant_name:students[i].name,tenant_email:students[i].email,room:'Room 01',monthly_rent:listing.price,due_day:5,start_date:'2026-01-01',end_date:'2027-12-31'};
      add('leases',lease);
      for(const month of ['2026-10','2026-11'])add('charges',{id:stableId(`charge/${i}/${month}`),lease_id:lease.id,month,amount:listing.price,due_date:month+'-05'});
      add('payments',{id:stableId('payment/'+i),charge_id:stableId(`charge/${i}/2026-10`),amount:listing.price,paid_on:'2026-10-05',method:'Cash',reference:`SEED-RECEIPT-${i+1}`,created_at:new Date().toISOString()});
      add('inquiries',{id:stableId('inquiry/'+i),listing_id:listing.id,student_id:students[i].id,student_name:students[i].name,message:'May I schedule a viewing of this fictional listing?',reply:'Please contact the landlord to confirm.',status:'Replied',created_at:new Date().toISOString()});
      add('favorites',{id:stableId('favorite/'+i),listing_id:listing.id,user_id:students[i].id});
      add('checkouts',{id:stableId('checkout/'+i),charge_id:stableId(`charge/${i}/2026-11`),student_id:students[i].id,amount:listing.price,currency:'PHP',status:'EXPIRED',provider:'simulated',provider_id:'seed-expired-'+i,created_at:new Date().toISOString()});
    }
    return Object.fromEntries(Object.entries(data).map(([table,rows])=>[table,rows.length]));
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if((process.env.DATA_MODE || 'demo')!=='demo') throw new Error('Use seed:cloud for Supabase. Local seeding never uploads data.');
  const counts=await seedPresentation(new LocalStore(path.resolve(process.env.DATA_FILE || 'data/demo.json')));
  console.log(counts);console.log('20 students + 20 landlords. student01@example.test / landlord01@example.test. Password: '+PASSWORD);
}
