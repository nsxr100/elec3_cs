import { randomUUID, timingSafeEqual } from 'node:crypto';
import { money, today } from './seed.js';

export const pending = status => ['CREATING', 'ACTIVE'].includes(status);
const fail = (status, message) => {throw Object.assign(new Error(message), {status});};
export function verifyWebhook(actual, expected) {
  if (!actual || !expected) return false;
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function validateConfirmation(checkout, session) {
  if (session.reference_id !== checkout.id || session.payment_session_id !== checkout.provider_id || session.currency !== 'PHP' || money(Number(session.amount)) !== Number(checkout.amount) || session.session_type !== 'PAY') fail(409, 'Provider confirmation does not match this checkout.');
  if (session.status === 'COMPLETED' && !session.payment_id) fail(409, 'Payment reference is missing. Await provider confirmation.');
  return session.status;
}

export class LocalPaymentLedger {
  constructor(store) {this.store = store;}
  async reserve(user, chargeId) {
    return this.store.transaction(data => {
      const charge = data.charges.find(c => c.id === chargeId);
      const lease = charge && data.leases.find(l => l.id === charge.lease_id);
      if (!lease || lease.student_id !== user.id) fail(404, 'Your rent charge was not found.');
      const active = data.checkouts.find(c => c.charge_id === chargeId && pending(c.status));
      if (active) return {...active, reused: true};
      const balance = money(charge.amount - data.payments.filter(p => p.charge_id === chargeId).reduce((s,p) => s + Number(p.amount), 0));
      if (balance <= 0) fail(409, 'This rent is already paid.');
      const row = {id: randomUUID(), charge_id: chargeId, student_id: user.id, amount: balance, currency: 'PHP', status: 'CREATING', provider: 'simulated', created_at: new Date().toISOString()};
      data.checkouts.push(row); return row;
    });
  }
  async get(id, user) {
    const row = (await this.store.all('checkouts')).find(c => c.id === id && (!user || c.student_id === user.id));
    if (!row) fail(404, 'Checkout not found.');
    return row;
  }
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
        data.payments.push({id: randomUUID(), charge_id: charge.id, amount: checkout.amount, paid_on: today(), method: 'GCash', reference: session.payment_id, simulated: true, created_at: new Date().toISOString()});
        checkout.status = 'PAID'; checkout.payment_reference = session.payment_id;
      } else if (['EXPIRED', 'CANCELED', 'FAILED'].includes(status)) checkout.status = status;
      return checkout;
    });
  }
}

export class PostgresPaymentLedger {
  constructor(pool) {this.pool = pool;}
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
      const {rows:[row]} = await db.query("insert into checkouts(id,charge_id,student_id,amount,currency,status,provider) values($1,$2,$3,$4,'PHP','CREATING','xendit-test') returning *",[randomUUID(),chargeId,user.id,balance]);
      return row;
    });
  }
  async get(id,user) {
    const {rows:[row]} = await this.pool.query('select * from checkouts where id=$1 and ($2::uuid is null or student_id=$2)',[id,user?.id || null]);
    if (!row) fail(404,'Checkout not found.'); return row;
  }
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
        await db.query("insert into payments(charge_id,amount,paid_on,method,reference) values($1,$2,(now() at time zone 'Asia/Manila')::date,'Xendit test',$3)",[charge.id,checkout.amount,session.payment_id]);
        const {rows:[row]} = await db.query("update checkouts set status='PAID',payment_reference=$2 where id=$1 returning *",[id,session.payment_id]); return row;
      }
      if (['EXPIRED','CANCELED'].includes(status)) {
        const {rows:[row]} = await db.query('update checkouts set status=$2 where id=$1 returning *',[id,status]); return row;
      }
      return checkout;
    });
  }
}

export function createXendit({key = process.env.XENDIT_TEST_KEY, fetcher = fetch, origin = process.env.APP_ORIGIN} = {}) {
  if (!key?.startsWith('xnd_development_')) fail(503,'Configure a Xendit TEST key. Live keys are rejected.');
  if (!origin?.startsWith('https://')) fail(503,'Xendit return URLs require APP_ORIGIN to be HTTPS. Use simulation locally.');
  async function call(path, body) {
    let response;
    try {response = await fetcher('https://api.xendit.co'+path,{method:body?'POST':'GET',headers:{Authorization:'Basic '+Buffer.from(key+':').toString('base64'),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});}
    catch {fail(503,'Payment service did not respond. Do not create another charge; check this checkout again or reconcile it in the test dashboard.');}
    if (!response.ok) fail(503,'Xendit rejected this request. Check the TEST dashboard and account configuration.');
    try {return await response.json();} catch {fail(503,'Payment service returned an invalid response.');}
  }
  return {
    async create(row) {
      const result = await call('/sessions',{reference_id:row.id,session_type:'PAY',mode:'PAYMENT_LINK',allow_save_payment_method:'DISABLED',capture_method:'AUTOMATIC',amount:Number(row.amount),currency:'PHP',country:'PH',description:'TEST rent payment — no real money',success_return_url:origin+'/payment-return',cancel_return_url:origin+'/payment-return'});
      const url = new URL(result.payment_link_url);
      if (url.protocol !== 'https:' || !['checkout-staging.xendit.co','dev.xen.to'].includes(url.hostname)) fail(503,'Expected a TEST checkout URL. Checkout creation must be reconciled in the dashboard.');
      if (!result.payment_session_id) fail(503,'Missing payment session reference.');
      return {provider_id:result.payment_session_id,checkout_url:url.href,status:'ACTIVE'};
    },
    get: id => call('/sessions/'+encodeURIComponent(id))
  };
}

export function registerPayments(app, {mode, local, auth, pool, providerFactory = createXendit}) {
  const ledger = mode === 'demo' ? new LocalPaymentLedger(local) : pool ? new PostgresPaymentLedger(pool) : null;
  const requireLedger = () => {if (!ledger) fail(503,'Online payment configuration is incomplete. Set DATABASE_URL and test credentials on the backend.'); return ledger;};
  const validId = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value || '');
  app.use('/api/checkouts/:id',(req,res,next)=>{if(!validId(req.params.id))return next(Object.assign(new Error('Use a valid checkout ID.'),{status:400}));next();});
  app.post('/api/checkouts',auth,async(req,res)=> {
    if(req.user.role !== 'student') fail(403,'Use a student account to pay rent.');
    if(!validId(req.body.charge_id)) fail(400,'Choose a valid charge.');
    // Validate provider configuration before reserving a charge.
    const provider = mode === 'demo' ? null : providerFactory();
    const row = await requireLedger().reserve(req.user,req.body.charge_id);
    if (row.reused) return res.json(row);
    const updated = await ledger.update(row.id,provider ? await provider.create(row) : {provider_id:'sim-'+row.id,checkout_url:null,status:'ACTIVE'});
    res.status(201).json(updated);
  });
  app.get('/api/checkouts/:id',auth,async(req,res)=>res.json(await requireLedger().get(req.params.id,req.user)));
  app.post('/api/checkouts/:id/refresh',auth,async(req,res)=> {
    const row = await requireLedger().get(req.params.id,req.user);
    if(mode === 'demo' || row.status === 'PAID') return res.json(row);
    if(!row.provider_id) fail(409,'Checkout creation is awaiting reconciliation in the Xendit TEST dashboard.');
    res.json(await ledger.settle(row.id,await providerFactory().get(row.provider_id)));
  });
  if(mode === 'demo') app.post('/api/checkouts/:id/simulate',auth,async(req,res)=> {
    const row = await requireLedger().get(req.params.id,req.user);
    if(!['COMPLETED','FAILED','CANCELED','EXPIRED'].includes(req.body.outcome)) fail(400,'Choose a simulation outcome.');
    res.json(await ledger.settle(row.id,{reference_id:row.id,payment_session_id:row.provider_id,currency:'PHP',amount:row.amount,session_type:'PAY',status:req.body.outcome,payment_id:'SIMULATED-'+row.id}));
  });
  app.post('/api/webhooks/xendit',async(req,res)=> {
    if(mode === 'demo') fail(404,'Provider webhooks are disabled in local simulation.');
    if(!verifyWebhook(req.get('x-callback-token'),process.env.XENDIT_WEBHOOK_TOKEN)) fail(401,'Webhook authentication failed.');
    const id = req.body.data?.reference_id;
    if(!validId(id)) fail(400,'Invalid checkout reference.');
    if(!['payment_session.completed','payment_session.expired'].includes(req.body.event)) return res.json({received:true,ignored:true});
    const row = await requireLedger().get(id);
    if(req.body.data?.payment_session_id !== row.provider_id) fail(409,'Unknown provider session.');
    // Never trust browser redirects or webhook amounts: fetch the authenticated provider object.
    await ledger.settle(id,await providerFactory().get(row.provider_id));
    res.json({received:true});
  });
}
