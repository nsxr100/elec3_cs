import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {rentBalance} from '../ai-slop/rent.js';
import {chargeSummary} from '../server/app.js';
const cases=[{name:'normal payment',amount:100,payments:[{amount:20}],balance:80},{name:'decimal currency rounds correctly',amount:0.3,payments:[{amount:0.1}],balance:0.2},{name:'unrelated payment is excluded',amount:100,payments:[{amount:40,charge_id:'another'}],balance:100},{name:'balance cannot become negative',amount:100,payments:[{amount:120}],balance:0}];
const results=cases.map(c=>{
  const payments=c.payments.map(p=>({charge_id:'bill',...p}));
  const row={case:c.name};
  for(const [version,operation] of [['baseline',()=>rentBalance(c.amount,payments)],['engineered',()=>chargeSummary({id:'bill',amount:c.amount,due_date:'2026-01-01'},payments).balance]]) {
    try{assert.equal(operation(),c.balance);row[version]='PASS';}catch{row[version]='FAIL';}
  }
  return row;
});
await writeFile('docs/comparison-results.json',JSON.stringify({generated_at:new Date().toISOString(),baseline_provenance:'Created now for comparison; not historic project evidence.',results},null,2));
console.table(results);
if(results.some(r=>r.engineered!=='PASS')) process.exitCode=1;
