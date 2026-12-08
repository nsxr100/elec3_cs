import { randomUUID, timingSafeEqual } from 'node:crypto';
import { money, today } from './seed.js';
import {createHitPay,verifyHitPayWebhook} from './hitpay.js';
import {createXendit} from './xendit.js';

export const pending = status => ['CREATING', 'ACTIVE'].includes(status);
const fail = (status, message) => {throw Object.assign(new Error(message), {status});};
export function verifyWebhook(actual, expected) {
  if (!actual || !expected) return false;
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function validateConfirmation(checkout, session) {
  if (session.reference_id !== checkout.id || session.payment_session_id !== checkout.provider_id || session.currency !== 'PHP' || Number(session.amount) !== Number(checkout.amount) || session.session_type !== 'PAY') fail(409, 'Provider confirmation does not match this checkout.');
  if (session.status === 'COMPLETED' && !session.payment_id) fail(409, 'Payment reference is missing. Await provider confirmation.');
  return session.status;
}

export class LocalPaymentLedger {
  constructor(store,{simulated=true,provider='hitpay-sandbox'}={}) {this.store = store;this.simulated=simulated;this.provider=provider;}
  async reserve(user, chargeId) {
    return this.store.transaction(data => {
      const charge = data.charges.find(c => c.id === chargeId);
      const lease = charge && data.leases.find(l => l.id === charge.lease_id);
      if (!lease || lease.student_id !== user.id) fail(404, 'Your rent charge was not found.');
      const active = data.checkouts.find(c => c.charge_id === chargeId && pending(c.status));
      if (active) return {...active, reused: true};
      const balance = money(charge.amount - data.payments.filter(p => p.charge_id === chargeId).reduce((s,p) => s + Number(p.amount), 0));
      if (balance <= 0) fail(409, 'This rent is already paid.');
      const row = {id: randomUUID(), charge_id: chargeId, student_id: user.id, amount: balance, currency: 'PHP', status: 'CREATING', provider: this.simulated?'simulated':this.provider, created_at: new Date().toISOString()};
      data.checkouts.push(row); return row;
    });
  }
  async get(id, user) {
    const row = (await this.store.all('checkouts')).find(c => c.id === id && (!user || c.student_id === user.id));
    if (!row) fail(404, 'Checkout not found.');
    return row;
  }
  async findProvider(providerId) {const row=(await this.store.all('checkouts')).find(c=>c.provider_id===providerId&&c.provider===this.provider);if(!row)fail(404,'Checkout not found.');return row;}
  async update(id, data) {return this.store.update('checkouts', id, data);}
  async settle(id, session) {
    return this.store.transaction(data => {
      const checkout = data.checkouts.find(c => c.id === id);
      if (!checkout) fail(404, 'Checkout not found.');
      const status = validateConfirmation(checkout, session);
      if (checkout.status === 'PAID') return checkout;
      if (status === 'COMPLETED') {
        if (!pending(checkout.status)) fail(409, 'This checkout is closed.');
        const charge = data.charges.find(c => c.id === checkout.charge_id);
        const paid = data.payments.filter(p => p.charge_id === charge.id).reduce((s,p) => s + Number(p.amount),0);
        if (money(charge.amount - paid) < Number(checkout.amount)) fail(409, 'Balance changed; administrator reconciliation is required.');
        data.payments.push({id: randomUUID(), charge_id: charge.id, amount: checkout.amount, paid_on: today(), method: this.simulated?'Simulated':checkout.provider==='xendit-test'?'Xendit test':'HitPay sandbox', reference: session.payment_id, simulated: this.simulated, created_at: new Date().toISOString()});
        checkout.status = 'PAID'; checkout.payment_reference = session.payment_id;
      } else if (['EXPIRED', 'CANCELED', 'FAILED'].includes(status)) checkout.status = status;
      return checkout;
    });
  }
}

export class PostgresPaymentLedger {
  constructor(pool,{provider='hitpay-sandbox'}={}) {this.pool = pool;this.provider=provider;}
  async transaction(job) {
    const db = await this.pool.connect();
    try {await db.query('begin'); const result = await job(db); await db.query('commit'); return result;}
    catch(error) {await db.query('rollback'); throw error;}
    finally {db.release();}
  }
  async reserve(user, chargeId) {
    return this.transaction(async db => {
      const {rows: [charge]} = await db.query('select c.* from charges c join leases l on l.id=c.lease_id where c.id=$1 and l.student_id=$2 for update of c', [chargeId, user.id]);
      if (!charge) fail(404, 'Your rent charge was not found.');
      const {rows: [active]} = await db.query("select * from checkouts where charge_id=$1 and status in ('CREATING','ACTIVE')",[chargeId]);
      if (active) return {...active,reused:true};
      const {rows: [totals]} = await db.query('select coalesce(sum(amount),0) as paid from payments where charge_id=$1',[chargeId]);
      const balance = money(Number(charge.amount) - Number(totals.paid));
      if (balance <= 0) fail(409,'This rent is already paid.');
      const {rows:[row]} = await db.query("insert into checkouts(id,charge_id,student_id,amount,currency,status,provider) values($1,$2,$3,$4,'PHP','CREATING',$5) returning *",[randomUUID(),chargeId,user.id,balance,this.provider]);
      return row;
    });
  }
  async get(id,user) {
    const {rows:[row]} = await this.pool.query('select * from checkouts where id=$1 and ($2::uuid is null or student_id=$2)',[id,user?.id || null]);
    if (!row) fail(404,'Checkout not found.'); return row;
  }
  async findProvider(providerId) {const {rows:[row]}=await this.pool.query("select * from checkouts where provider_id=$1 and provider=$2",[providerId,this.provider]);if(!row)fail(404,'Checkout not found.');return row;}
  async update(id,data) {
    const {rows:[row]} = await this.pool.query('update checkouts set provider_id=$2,checkout_url=$3,status=$4 where id=$1 returning *',[id,data.provider_id,data.checkout_url,data.status]);
    return row;
  }
  async settle(id,session) {
    return this.transaction(async db => {
      // Same lock order as manual payments: charge first, then checkout.
      const {rows:[initial]} = await db.query('select charge_id from checkouts where id=$1',[id]);
      if (!initial) fail(404,'Checkout not found.');
      const {rows:[charge]} = await db.query('select * from charges where id=$1 for update',[initial.charge_id]);
      const {rows:[checkout]} = await db.query('select * from checkouts where id=$1 for update',[id]);
      const status = validateConfirmation(checkout,session);
      if (checkout.status === 'PAID') return checkout;
      if (status === 'COMPLETED') {
        if (!pending(checkout.status)) fail(409,'This checkout is closed.');
        const {rows:[total]} = await db.query('select coalesce(sum(amount),0) as paid from payments where charge_id=$1',[charge.id]);
        if (money(Number(charge.amount)-Number(total.paid)) < Number(checkout.amount)) fail(409,'Balance changed; administrator reconciliation required.');
        await db.query("insert into payments(charge_id,amount,paid_on,method,reference) values($1,$2,(now() at time zone 'Asia/Manila')::date,$4,$3)",[charge.id,checkout.amount,session.payment_id,checkout.provider==='xendit-test'?'Xendit test':'HitPay sandbox']);
        const {rows:[row]} = await db.query("update checkouts set status='PAID',payment_reference=$2 where id=$1 returning *",[id,session.payment_id]); return row;
      }
      if (['FAILED','EXPIRED','CANCELED'].includes(status)) {
        const {rows:[row]} = await db.query('update checkouts set status=$2 where id=$1 returning *',[id,status]); return row;
      }
      return checkout;
    });
  }
}

export async function reconcilePriorCheckout(ledger,row,provider) {
  if(!row.provider_id)fail(409,'Previous provider creation needs manual dashboard reconciliation.');
  const confirmation=await provider.get(row.provider_id);
  // Settle validates the reference, provider ID, PHP amount, and final status.
  const result=await ledger.settle(row.id,confirmation);
  if(pending(result.status))fail(409,'The previous provider checkout is still payable. Close it in that provider dashboard first.');
  return result;
}

export function registerPayments(app, {mode, local, auth, pool, paymentMode, providerFactory}) {
  providerFactory ||= paymentMode==='xendit-test'?createXendit:createHitPay;
  const simulated=paymentMode==='simulated';
  const ledger = mode === 'demo' ? new LocalPaymentLedger(local,{simulated,provider:paymentMode}) : pool ? new PostgresPaymentLedger(pool,{provider:paymentMode}) : null;
  const requireLedger = () => {if (!ledger) fail(503,'Online payment configuration is incomplete. Set DATABASE_URL and test credentials on the backend.'); return ledger;};
  const validId = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || '');
  app.use('/api/checkouts/:id',(req,res,next)=>{if(!validId(req.params.id))return next(Object.assign(new Error('Use a valid checkout ID.'),{status:400}));next();});
  app.post('/api/checkouts',auth,async(req,res)=> {
    if(req.user.role !== 'student') fail(403,'Use a student account to pay rent.');
    if(!validId(req.body.charge_id)) fail(400,'Choose a valid charge.');
    // Validate provider configuration before reserving a charge.
    const provider = simulated ? null : providerFactory();
    let row = await requireLedger().reserve(req.user,req.body.charge_id);
    if(row.reused&&!simulated&&row.provider!==paymentMode&&['hitpay-sandbox','xendit-test'].includes(row.provider)){
      const previous=row.provider==='hitpay-sandbox'?createHitPay():createXendit();
      await reconcilePriorCheckout(ledger,row,previous);
      row=await ledger.reserve(req.user,req.body.charge_id);
    }
    if (row.reused) {
      if(row.provider!==(simulated?'simulated':paymentMode))fail(409,'This charge has a checkout from a previous payment mode. Reconcile it before switching.');
      if(!simulated&&row.status==='CREATING'&&!row.provider_id){if(!provider.recover)fail(409,'Provider creation needs dashboard reconciliation before retrying.');return res.json(await ledger.update(row.id,await provider.recover(row)));}
      return res.json(row);
    }
    const updated = await ledger.update(row.id,provider ? await provider.create(row) : {provider_id:'sim-'+row.id,checkout_url:null,status:'ACTIVE'});
    res.status(201).json(updated);
  });
  app.get('/api/checkouts/:id',auth,async(req,res)=>res.json(await requireLedger().get(req.params.id,req.user)));
  app.post('/api/checkouts/:id/refresh',auth,async(req,res)=> {
    const row = await requireLedger().get(req.params.id,req.user);
    if(row.status === 'PAID') return res.json(row);
    if(row.provider!==(simulated?'simulated':paymentMode))fail(409,'Reconcile the checkout from the previous provider or mode first.');
    if(simulated)return res.json(row);
    if(!row.provider_id) fail(409,'Checkout creation is awaiting reconciliation in the selected provider test dashboard.');
    res.json(await ledger.settle(row.id,await providerFactory().get(row.provider_id)));
  });
  if(simulated) app.post('/api/checkouts/:id/simulate',auth,async(req,res)=> {
    const row = await requireLedger().get(req.params.id,req.user);
    if(row.provider!=='simulated')fail(409,'A provider checkout cannot be settled by the simulator.');
    if(!['COMPLETED','FAILED','CANCELED','EXPIRED'].includes(req.body.outcome)) fail(400,'Choose a simulation outcome.');
    res.json(await ledger.settle(row.id,{reference_id:row.id,payment_session_id:row.provider_id,currency:'PHP',amount:row.amount,session_type:'PAY',status:req.body.outcome,payment_id:'SIMULATED-'+row.id}));
  });
  app.post('/api/webhooks/hitpay',async(req,res)=> {
    if(paymentMode!=='hitpay-sandbox')fail(404,'HitPay webhook is not enabled in this payment mode.');
    if(!verifyHitPayWebhook(req.rawBody,req.get('Hitpay-Signature'),process.env.HITPAY_WEBHOOK_SALT))fail(401,'Webhook authentication failed.');
    if(req.get('Hitpay-Event-Object')!=='payment_request')return res.json({received:true,ignored:true});
    if(!validId(req.body.id))fail(400,'Invalid HitPay request reference.');
    const row=await requireLedger().findProvider(req.body.id);
    // Event amount/status and return URLs are never trusted: retrieve from HitPay.
    await ledger.settle(row.id,await providerFactory().get(row.provider_id));
    res.json({received:true});
  });
  app.post('/api/webhooks/xendit',async(req,res)=>{
    if(paymentMode!=='xendit-test')fail(404,'Xendit webhook is not enabled in this payment mode.');
    if(!verifyWebhook(req.get('x-callback-token'),process.env.XENDIT_WEBHOOK_TOKEN))fail(401,'Webhook authentication failed.');
    if(!['payment_session.completed','payment_session.expired'].includes(req.body.event))return res.json({received:true,ignored:true});
    const id=req.body.data?.reference_id;
    // Dashboard Test and save sends sample references, not real local checkouts.
    // Acknowledge authenticated unknown references without creating or paying anything.
    if(!validId(id))return res.json({received:true,ignored:true,reason:'Unknown checkout reference.'});
    let row;
    try{row=await requireLedger().get(id);}catch(error){if(error.status===404)return res.json({received:true,ignored:true,reason:'Unknown checkout reference.'});throw error;}
    if(row.provider!=='xendit-test'||row.provider_id!==req.body.data?.payment_session_id)fail(409,'Unknown provider session.');
    await ledger.settle(id,await providerFactory().get(row.provider_id));
    res.json({received:true});
  });

}
