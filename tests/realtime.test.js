import {test} from 'node:test';
import assert from 'node:assert/strict';
import {watchRealtime} from '../src/realtime.js';

function fixture() {
  const events = [], listeners = new Map();
  let status, removed = 0;
  const channel = {on(type, filter, callback) { events.push({type,filter,callback}); return this; }, subscribe(callback) { status=callback; return this; }};
  const client = {channel:()=>channel,removeChannel:async value=>{assert.equal(value,channel);removed++;}};
  const target = {addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)};
  return {client,target,events,listeners,status:value=>status(value),removed:()=>removed};
}
const tick = () => new Promise(resolve=>setTimeout(resolve,300));

test('realtime coalesces bursts, reconciles reconnects and removes all listeners', async () => {
  const f=fixture(); let refreshed=0; const notices=[];
  const stop=watchRealtime(f.client,'student',async()=>{refreshed++;},v=>notices.push(v),f.target);
  try {
    for(const event of f.events) event.callback({});
    await tick(); assert.equal(refreshed,1);
    assert.ok(f.events.some(e=>e.filter.table==='payments'&&e.filter.event==='INSERT'));
    assert.ok(f.events.filter(e=>e.filter.table!=='listings').every(e=>e.filter.event!=='DELETE'&&e.filter.event!=='*'));
    f.status('CHANNEL_ERROR'); assert.match(notices.at(-1),/Reconnecting/);
    f.status('SUBSCRIBED'); await tick(); assert.equal(refreshed,2);assert.equal(notices.at(-1),'');
    f.listeners.get('focus')(); await tick(); assert.equal(refreshed,3);
  } finally { stop(); }
  assert.equal(f.removed(),1); assert.equal(f.listeners.size,0);
  f.events[0].callback({}); await tick(); assert.equal(refreshed,3);
});

test('visitors subscribe only to public listings; failed refreshes are handled', async () => {
  const f=fixture(); const notices=[];
  const stop=watchRealtime(f.client,null,async()=>{throw Error('offline');},v=>notices.push(v),f.target);
  try {
    assert.deepEqual(f.events.map(e=>e.filter.table),['listings']);
    f.events[0].callback({}); await tick(); assert.match(notices.at(-1),/Reconnecting/);
  } finally { stop(); }
});
