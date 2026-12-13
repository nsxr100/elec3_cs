import {randomUUID} from 'node:crypto';
import {money,today} from './seed.js';
import {listingMoveIn} from '../shared/move-in-values.js';

export function moveInTerms(listing,rent){
  const amounts=listingMoveIn(listing);
  if(amounts.advance_amount>Number(rent)||amounts.deposit_amount>2*Number(rent))throw Object.assign(Error('The agreed rent must cover the listed advance (up to one month) and deposit (up to two months). Update the listing amounts first.'),{status:400});
  return {...amounts,deposit_policy:listing.deposit_policy||''};
}
export function moveInCharges(lease){
  const common={lease_id:lease.id,month:lease.start_date.slice(0,7),due_date:lease.start_date};
  const rows=[['advance',lease.advance_amount],['deposit',lease.deposit_amount]];
  if(Number(lease.advance_amount)>0&&Number(lease.advance_amount)<Number(lease.monthly_rent))rows.push(['rent',money(lease.monthly_rent-lease.advance_amount)]);
  return rows.filter(([,amount])=>Number(amount)>0).map(([kind,amount])=>({id:randomUUID(),...common,kind,amount}));
}
export function depositSummary(lease,charges,payments,entries){
  const ids=charges.filter(c=>c.lease_id===lease.id&&c.kind==='deposit').map(c=>c.id);
  const paid=money(payments.filter(p=>ids.includes(p.charge_id)).reduce((s,p)=>s+Number(p.amount),0));
  const rows=entries.filter(e=>e.lease_id===lease.id);
  const sum=kind=>money(rows.filter(e=>e.kind===kind).reduce((s,e)=>s+Number(e.amount),0));
  const interest=sum('interest'),deductions=sum('deduction'),refunded=sum('refund'),held=money(paid+interest-deductions-refunded);
  return {lease_id:lease.id,required:Number(lease.deposit_amount||0),paid,interest,deductions,refunded,held,status:!Number(lease.deposit_amount)?'Not required':!paid?'Unpaid':paid<Number(lease.deposit_amount)?'Not fully paid':held>0?(refunded||deductions?'Partly settled':'Held'):'Settled'};
}
export function registerDepositRoutes(app,{landlord,mode,local}){
  app.post('/api/deposits/:id/entries',landlord,async(req,res)=>{
    const fail=message=>{throw Object.assign(Error(message),{status:400});};
    const {kind,amount,reason,reference,recorded_on}=req.body;
    if(!['interest','deduction','refund'].includes(kind)||typeof amount!=='number'||!Number.isFinite(amount)||amount<=0||amount>200000||money(amount)!==amount)fail('Choose a deposit action and positive amount with up to two decimal places.');
    if(typeof reason!=='string'||reason.trim().length<3||reason.length>2000||typeof reference!=='string'||!reference.trim()||reference.length>100)fail('Provide a reason and a unique supporting document or transaction reference.');
    if(typeof recorded_on!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(recorded_on)||Number.isNaN(Date.parse(recorded_on))||new Date(recorded_on).toISOString().slice(0,10)!==recorded_on||recorded_on>today())fail('Choose a valid date that is not in the future.');
    const data={lease_id:req.params.id,kind,amount,reason:reason.trim(),reference:reference.trim(),recorded_on};
    if(mode==='supabase')return res.status(201).json(await req.store.result(req.store.client.rpc('record_deposit_entry',data)));
    const result=await local.transaction(state=>{
      const lease=state.leases.find(l=>l.id===data.lease_id&&l.landlord_id===req.user.id);
      if(!lease)throw Object.assign(Error('Tenancy not found.'),{status:404});
      const summary=depositSummary(lease,state.charges,state.payments,state.deposit_entries||[]);
      if(!summary.required||summary.paid<summary.required)fail('The security deposit must be fully paid before settlement.');
      if(kind!=='interest'&&amount>summary.held)fail('The amount exceeds the deposit held.');
      if((state.deposit_entries||[]).some(e=>e.reference===data.reference))fail('This supporting reference was already recorded.');
      const row={id:randomUUID(),...data,created_at:new Date().toISOString()};state.deposit_entries||=[];state.deposit_entries.push(row);return row;
    });
    res.status(201).json(result);
  });
}
