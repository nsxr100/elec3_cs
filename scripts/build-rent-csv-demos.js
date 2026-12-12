// Export-format examples only. Does not import data or contact any service.
import {mkdir, writeFile, readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import {chargeSummary} from '../server/app.js';

const directory=fileURLToPath(new URL('../data/csv-demo/',import.meta.url));
const asOf='2026-12-10';
const fields=['Tenant','Home','Month','Due date','Rent','Paid','Balance','Status'];
const homes=['Campus Grove Residence','Maple Student House','Riverside Rooms','Quiet Corner Boarding House'];

function makeRow(index,kind){
  const rent=3000+(index%5)*500;
  const overdue=kind.startsWith('overdue');
  const due=overdue?'2026-12-05':'2026-12-20';
  const paid=kind==='paid'?rent:kind.includes('partial')?rent/2:0;
  const summary=chargeSummary({id:'sample-charge-'+index,amount:rent,due_date:due},
    paid?[{charge_id:'sample-charge-'+index,amount:paid}]:[],asOf);
  assert.equal(summary.balance,rent-paid);
  assert.ok(['Paid','Partial','Upcoming','Overdue'].includes(summary.status));
  return [`Sample Tenant ${String(index+1).padStart(2,'0')}`,homes[index%homes.length],
    '2026-12',due,rent,summary.paid,summary.balance,summary.status];
}
const cases=[
 ['01_upcoming_unpaid.csv',()=> 'upcoming'],
 ['02_fully_paid.csv',()=> 'paid'],
 ['03_partial_before_due.csv',()=> 'partial'],
 ['04_overdue_unpaid.csv',()=> 'overdue'],
 ['05_overdue_partial.csv',()=> 'overdue-partial'],
 ['06_mixed_rent_statuses.csv',i=>['upcoming','paid','partial','overdue','overdue-partial'][i%5]],
 ['07_before_payment.csv',i=>i%2?'overdue-partial':'overdue'],
 ['08_after_payment.csv',()=> 'paid'],
];
await mkdir(directory,{recursive:true});
const reports=[];
for(const [filename,kind] of cases){
 const rows=Array.from({length:20},(_,i)=>makeRow(i,kind(i)));
 // Match the app's quoting, BOM, CRLF and spreadsheet-formula protection.
 const csv='\uFEFF'+[fields,...rows].map(row=>row.map(value=>
  '"'+String(value??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');
 const target=path.join(directory,filename);
 await writeFile(target,csv,'utf8');
 assert.equal((await readFile(target,'utf8')).split('\r\n').length,21);
 const statuses=rows.reduce((counts,row)=>(counts[row[7]]=(counts[row[7]]??0)+1,counts),{});
 reports.push({file:filename,rows:20,statuses,totalRent:rows.reduce((n,r)=>n+r[4],0),
  totalPaid:rows.reduce((n,r)=>n+r[5],0),totalBalance:rows.reduce((n,r)=>n+r[6],0)});
}
const before=Array.from({length:20},(_,i)=>makeRow(i,i%2?'overdue-partial':'overdue'));
const after=before.map((row)=>[...row.slice(0,5),row[4],0,'Paid']);
// Preserve the original due dates in the before/after pair.
const afterCsv='\uFEFF'+[fields,...after].map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(',')).join('\r\n');
await writeFile(path.join(directory,'08_after_payment.csv'),afterCsv,'utf8');
for(let i=0;i<20;i++){
 assert.deepEqual(before[i].slice(0,5),after[i].slice(0,5));
 const verified=chargeSummary({id:'pair',amount:after[i][4],due_date:after[i][3]},[{charge_id:'pair',amount:after[i][5]}],asOf);
 assert.equal(verified.status,'Paid');assert.equal(verified.balance,0);
}
await writeFile(path.join(directory,'verification.json'),JSON.stringify({asOf,currency:'PHP',reports},null,2)+'\n');
console.log('Created 8 CSV files with 20 rows each; verified using Haya chargeSummary. No app data changed.');
