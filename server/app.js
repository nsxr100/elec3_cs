import {moveInTerms,moveInCharges,depositSummary,registerDepositRoutes} from './move-in.js';
import {randomUUID} from 'node:crypto';
import {normalizePhone} from './contact.js';
import {addressChoices,structuredAddress} from './addresses.js';
import {registerListingPhotos,photoPath} from './listing-photos.js';
import {registerAccountManagement} from './account-management.js';
import {upgradeLocalCatalog,listingImages} from './listing-catalog.js';
import express from 'express';
import session from 'express-session';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import path from 'node:path';
import fs from 'node:fs';
import { DEMO_STUDENT, DEMO_LANDLORD, today, money } from './seed.js';
import { LocalStore, SupabaseStore, supabaseClient } from './store.js';
import { hashPassword, verifyPassword, publicProfile } from './accounts.js';
import { createGeography, listingLocation } from './geography.js';
import { registerPayments, pending } from './payments.js';

const uuid = z.uuid();
const text = max => z.string().trim().min(1).max(max);
const pointSchema=z.object({lat:z.number().min(4).max(22),lon:z.number().min(116).max(127)});
const locationSchema=z.object({province_code:text(30),city_code:text(30),barangay_code:text(30),street:text(120),origin:pointSchema,destination:pointSchema});
const listingSchema = z.object({ title: text(100), city: text(80), address: text(200), price: z.number().min(100).max(100000), advance_amount:z.number().min(0).max(100000).refine(v=>Math.round(v*100)/100===v,'Use up to two decimal places.').optional(), deposit_amount:z.number().min(0).max(200000).refine(v=>Math.round(v*100)/100===v,'Use up to two decimal places.').optional(), advance_months:z.number().int().min(0).max(1).optional(), deposit_months:z.number().int().min(0).max(2).optional(), deposit_policy:z.string().trim().max(2000).optional(), room_type: z.enum(['Private room', 'Shared room', 'Studio', 'Bedspace']), capacity: z.number().int().min(1).max(100), available: z.number().int().min(0).max(100), bathrooms: z.number().int().min(1).max(20), distance: z.number().min(0).max(100), amenities: z.array(z.enum(['Wi-Fi', 'Study area', 'Kitchen', 'CCTV', 'Laundry', 'Air conditioning', 'Private bath', 'Parking'])).max(8), description: text(2000), rules: text(1000), campus: text(200).optional(), location:locationSchema.nullable().optional(), image: z.union([z.enum([...Array.from({length:6},(_,i)=>'/images/room-'+(i+1)+'.jpg'),...listingImages]),z.string().regex(photoPath)]) }).refine(value => value.available <= value.capacity, { message: 'Available spaces cannot exceed capacity.' });
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => !Number.isNaN(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value, 'Use a valid date.');
const leaseSchema = z.object({ listing_id: uuid, tenant_name: text(100), tenant_email: z.email(), room: text(80), monthly_rent: z.number().min(100).max(100000), due_day: z.number().int().min(1).max(28), start_date: dateSchema, end_date: dateSchema }).refine(v => v.end_date >= v.start_date, { message: 'End date must not precede start date.' });
export function chargeSummary(charge, payments, asOf = today()) {
  const paid = money(payments.filter(p => p.charge_id === charge.id).reduce((sum, p) => sum + Number(p.amount), 0));
  const balance = Math.max(0, money(Number(charge.amount) - paid));
  return { ...charge, amount: Number(charge.amount), paid, balance, status: !balance ? 'Paid' : charge.due_date < asOf ? 'Overdue' : paid ? 'Partial' : 'Upcoming' };
}
const fail = (status, message) => { const error = new Error(message); error.status = status; throw error; };
const parse = (schema, data) => { const result = schema.safeParse(data); if (!result.success) fail(400, result.error.issues.map(i => i.message).join(' ')); return result.data; };

export function createApp({ mode = 'demo', file, config = {}, store, geography = createGeography(), paymentProvider, mailSender, allowDemoLogin = false, paymentMode = process.env.PAYMENT_MODE || (mode==='demo'?'simulated':'hitpay-sandbox') } = {}) {
  if (!['demo', 'supabase'].includes(mode)) throw new Error('DATA_MODE must be demo or supabase.');
  if (mode === 'supabase' && (!config.url || !config.key)) throw new Error('Supabase mode needs SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY.');
  if (config.key?.startsWith('sb_secret_')) throw new Error('Use a publishable key, never a secret key.');
  if (config.key?.split('.').length === 3) {
    const payload = JSON.parse(Buffer.from(config.key.split('.')[1], 'base64url').toString());
    if (payload.role === 'service_role') throw new Error('Service-role keys are not supported. Use the anon key.');
  }
  if(!['simulated','hitpay-sandbox','xendit-test'].includes(paymentMode))throw new Error('PAYMENT_MODE must be simulated, hitpay-sandbox or xendit-test.');
  if(mode!=='demo'&&paymentMode==='simulated')throw new Error('Simulation requires local demo data mode.');
  const app = express();
  if (config.auditFile) {
    fs.mkdirSync(path.dirname(config.auditFile), {recursive:true});
    app.use((req,res,next)=>{
      res.once('finish',()=>fs.appendFile(config.auditFile,JSON.stringify({at:new Date().toISOString(),method:req.method,path:req.path,status:res.statusCode})+'\n',error=>{if(error)console.error('Request audit write failed.');}));
      next();
    });
  }
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  // OSM requires a browser Referer; send only the origin to cross-origin services.
  app.use(helmet({ referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'https://tile.openstreetmap.org', ...(config.url ? [new URL(config.url).origin] : [])], connectSrc: ["'self'", ...(config.url ? [config.url, new URL(config.url).origin.replace(/^http/, 'ws')] : [])] } } }));
  app.use(express.json({ limit: '32kb', verify:(req,res,bytes)=>{if(req.path==='/api/webhooks/hitpay')req.rawBody=Buffer.from(bytes);} }));
  app.use('/api', rateLimit({ windowMs: 60000, limit: 240, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many requests. Please wait a moment.' } }));
  if (mode === 'demo') app.use(session({ secret: randomBytes(32).toString('hex'), resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'strict', maxAge: 8 * 3600000 } }));
  // Serialize local writes so simultaneous payments cannot spend the same balance.
  let queue = Promise.resolve();
  if (mode === 'demo') app.use('/api', async (req, res, next) => {
    if (req.method === 'GET') return next();
    const previous = queue;
    let release;
    queue = new Promise(resolve => { release = resolve; });
    await previous;
    res.once('finish', release);
    res.once('close', release);
    next();
  });
  const local = store || (mode === 'demo' ? new LocalStore(file) : null);
  if(local?.file)upgradeLocalCatalog(local).catch(()=>console.error('Listing catalog upgrade failed.'));
  app.get('/api/config', (req, res) => res.json({ mode, paymentMode, supabaseUrl: config.url || '', supabaseKey: mode === 'supabase' ? config.key : '', today: today() }));
  app.get('/api/health', (req, res) => res.json({ status: 'ok', mode }));
  if (mode === 'demo') {
    app.post('/api/auth/register', async (req, res) => {
      const input = parse(z.object({name:text(100),email:z.email(),password:z.string().min(8).max(256),role:z.enum(['student','landlord']),phone:z.string().max(32).optional()}),req.body);
      if ((await local.all('profiles')).some(p=>p.email.toLowerCase()===input.email.toLowerCase())) fail(409,'This email is already registered.');
      const {password,...profile}=input;profile.phone=normalizePhone(input.phone||'');
      const user=await local.insert('profiles',{...profile,email:input.email.toLowerCase(),password_hash:await hashPassword(password)});
      req.session.regenerate(error=>{if(error)return res.status(500).json({message:'Could not create the session.'});req.session.userId=user.id;req.session.authVersion=user.auth_version||0;res.status(201).json(publicProfile(user));});
    });
    app.post('/api/auth/login', async (req,res)=> {
      const input=parse(z.object({email:z.email(),password:z.string().min(1).max(256)}),req.body);
      const user=(await local.all('profiles')).find(p=>p.email.toLowerCase()===input.email.toLowerCase());
      if(!user || !await verifyPassword(input.password,user.password_hash)) fail(401,'Email or password is incorrect.');
      req.session.regenerate(error=>{if(error)return res.status(500).json({message:'Could not create the session.'});req.session.userId=user.id;req.session.authVersion=user.auth_version||0;res.json(publicProfile(user));});
    });
    app.post('/api/auth/demo', (req, res) => {
      if(!allowDemoLogin)return res.status(404).json({message:'Password-free login is disabled.'});
      const role = parse(z.enum(['student', 'landlord']), req.body.role);
      req.session.userId = role === 'landlord' ? DEMO_LANDLORD : DEMO_STUDENT;
      res.json({ success: true });
    });
    app.post('/api/auth/logout', (req, res) => req.session.destroy(() => res.json({ success: true })));
  }
  app.use('/api', async (req, res, next) => {
    try {
      if (mode === 'demo') {
        req.store = local;
        const profile = (await local.all('profiles')).find(p => p.id === req.session.userId);
        req.user = profile && (profile.auth_version||0)===(req.session.authVersion||0) ? publicProfile(profile) : null;
      } else {
        const authorization = req.get('Authorization') || '';
        const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
        const client = supabaseClient(config, token);
        req.store = new SupabaseStore(client);
        req.user = null;
        if (token) {
          const { data, error } = await client.auth.getUser(token);
          if (error || !data.user) fail(401, 'Your session expired. Please sign in again.');
          const profiles = await req.store.all('profiles');
          req.user = profiles.find(p => p.id === data.user.id);
          if (!req.user) fail(403, 'Your profile is missing. Finish the database setup.');
        }
      }
      next();
    } catch (e) { next(e); }
  });
  const auth = (req, res, next) => { if (!req.user) return next(Object.assign(new Error('Please sign in to continue.'), { status: 401 })); next(); };
  const landlord = (req, res, next) => { if(!req.user)return auth(req,res,next); if(req.user.role!=='landlord')return next(Object.assign(new Error('Landlord access is required.'),{status:403})); next(); };
  const ownListing = async (req, id) => { const item = (await req.store.all('listings')).find(x => x.id === id); if (!item) fail(404, 'This home was not found.'); if (item.owner_id !== req.user.id) fail(403, 'You do not own this listing.'); return item; };
  registerListingPhotos(app,{mode,config,landlord,directory:config.photoDirectory||path.resolve('data/listing-photos')});
  app.get('/api/address-options',(req,res)=>res.json(addressChoices(req.query)));
  app.post('/api/listing-location',landlord,async(req,res)=>{
    const {query,property}=parse(z.object({query:text(400),property:z.object({province_code:text(30),city_code:text(30),barangay_code:text(30),street:text(120)}).optional()}),req.body);
    if(!property||!geography.locateProperty)return res.json(await geography.geocode(query));
    const canonical=structuredAddress(property),parts=canonical.address.split(', ');
    const province=parts.at(-2),city=canonical.city;
    const barangay=addressChoices({city:property.city_code}).find(row=>row.code===property.barangay_code).name;
    res.json(await geography.locateProperty({address:canonical.address,street:property.street,barangay,city,province}));
  });
  app.post('/api/listing-distance',landlord,async(req,res)=>{
    const data=parse(z.object({address:text(400),city:text(80),campus:text(200),origin:pointSchema.optional(),destination:pointSchema.optional()}),req.body);
    const address=listingLocation(data.address,data.city);
    res.json(await (data.origin||data.destination?geography.route(address,data.campus,undefined,{origin:data.origin,destination:data.destination}):geography.route(address,data.campus)));
  });
  const parseListing = async req => {
    const data=parse(listingSchema,req.body);
    const previous=req.params.id?(await req.store.all('listings')).find(l=>l.id===req.params.id):null;
    data.advance_amount=data.advance_amount??(data.advance_months!==undefined?money(data.price*data.advance_months):previous?.advance_amount??money(data.price*Number(previous?.advance_months||0)));
    data.deposit_amount=data.deposit_amount??(data.deposit_months!==undefined?money(data.price*data.deposit_months):previous?.deposit_amount??money(data.price*Number(previous?.deposit_months||0)));
    if(data.advance_amount>data.price||data.deposit_amount>data.price*2)fail(400,'Advance cannot exceed one month of rent; deposit cannot exceed two months.');
    if(photoPath.test(data.image)&&!data.image.startsWith('/uploads/listings/'+req.user.id+'/'))fail(403,'Choose a photo uploaded by your account.');
    if(data.location){
      Object.assign(data,structuredAddress(data.location));
      if(data.address.length>200)fail(400,'The combined address is too long. Shorten the street/building details.');
      if(!data.campus)fail(400,'Choose a campus.');
      const route=await geography.route(data.address,data.campus,undefined,data.location);
      if(route.kilometers>100)fail(400,'The confirmed campus route exceeds 100 km. Check both map pins.');
      data.distance=route.kilometers;
    }
    return data;
  };
  registerAccountManagement(app,{mode,local,auth,mailSender});
  registerDepositRoutes(app,{landlord,mode,local});
  registerPayments(app, {mode,paymentMode,local,auth,pool:config.pool,providerFactory:paymentProvider});
  app.get('/api/listings/:id/campus-route', async (req,res)=> {
    const listing=(await req.store.all('listings')).find(x=>x.id===req.params.id);
    if(!listing) fail(404,'Home not found.');
    const campus=parse(text(200),req.query.campus);
    res.json(await geography.route(listingLocation(listing.address,listing.city),campus,undefined,listing.location?{origin:listing.location.origin,...(campus===listing.campus?{destination:listing.location.destination}:{})}:{}));
  });
  app.get('/api/me', (req, res) => res.json(req.user));
  app.get('/api/listings', async (req, res) => {
    let items = await req.store.all('listings');
    if(mode==='demo'){const profiles=await req.store.all('profiles');items=items.map(item=>{const owner=profiles.find(p=>p.id===item.owner_id);return {...item,landlord_name:owner?.name||'',landlord_phone:owner?.phone||''};});}
    const { q = '', city, type, max, amenity, available, sort } = req.query;
    if (typeof q !== 'string' || q.length > 200) fail(400, 'Invalid search.');
    items = items.filter(x => `${x.title} ${x.city} ${x.address}`.toLowerCase().includes(q.toLowerCase()));
    if (city) items = items.filter(x => x.city === city);
    if (type) items = items.filter(x => x.room_type === type);
    if (max) { const value = Number(max); if (!Number.isFinite(value) || value < 0) fail(400, 'Invalid budget.'); items = items.filter(x => x.price <= value); }
    if (amenity) items = items.filter(x => x.amenities.includes(amenity));
    if (available === 'true') items = items.filter(x => x.available > 0);
    if (sort === 'price') items.sort((a, b) => a.price - b.price);
    else if (sort === 'distance') items.sort((a, b) => a.distance - b.distance);
    else items.sort((a, b) => b.available - a.available);
    res.json(items);
  });
  app.post('/api/listings', landlord, async (req, res) => res.status(201).json(await req.store.insert('listings', { ...await parseListing(req), owner_id: req.user.id, created_at: new Date().toISOString() })));
  app.put('/api/listings/:id', landlord, async (req, res) => { await ownListing(req, req.params.id); res.json(await req.store.update('listings', req.params.id, await parseListing(req))); });
  app.delete('/api/listings/:id', landlord, async (req, res) => {
    await ownListing(req, req.params.id);
    if ((await req.store.all('leases')).some(l => l.listing_id === req.params.id) || (await req.store.all('inquiries')).some(l => l.listing_id === req.params.id)) fail(409, 'This listing has tenant or inquiry records. Edit it or set availability to zero instead.');
    await req.store.remove('listings', req.params.id); res.json({ success: true });
  });
  app.get('/api/favorites', auth, async (req, res) => res.json((await req.store.all('favorites')).filter(x => x.user_id === req.user.id)));
  app.post('/api/favorites', auth, async (req, res) => {
    const { listing_id } = parse(z.object({ listing_id: uuid }), req.body);
    if (!(await req.store.all('listings')).some(x => x.id === listing_id)) fail(404, 'Home not found.');
    const existing = (await req.store.all('favorites')).find(x => x.user_id === req.user.id && x.listing_id === listing_id);
    if (existing) { await req.store.remove('favorites', existing.id); res.json({ saved: false }); }
    else { await req.store.insert('favorites', { listing_id, user_id: req.user.id }); res.json({ saved: true }); }
  });
  app.get('/api/inquiries', auth, async (req, res) => {
    const own = (await req.store.all('listings')).filter(x => x.owner_id === req.user.id).map(x => x.id);
    const messages = await req.store.all('inquiry_messages');
    const profiles = mode==='demo'?await req.store.all('profiles'):[];
    res.json((await req.store.all('inquiries')).filter(x => x.student_id === req.user.id || own.includes(x.listing_id)).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(item => ({...item,student_email:item.student_email||profiles.find(p=>p.id===item.student_id)?.email||'',messages:messages.filter(m=>m.inquiry_id===item.id).sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id))})));
  });
  app.post('/api/inquiries/:id/messages', auth, async (req,res) => {
    const inquiry=(await req.store.all('inquiries')).find(x=>x.id===req.params.id);
    const home=inquiry&&(await req.store.all('listings')).find(x=>x.id===inquiry.listing_id);
    if(!inquiry || (inquiry.student_id!==req.user.id && home?.owner_id!==req.user.id)) fail(404,'Inquiry not found.');
    const {message}=parse(z.object({message:text(2000)}).strict(),req.body);
    res.status(201).json(await req.store.insert('inquiry_messages',{inquiry_id:inquiry.id,sender_id:req.user.id,message,created_at:new Date().toISOString()}));
  });
  app.post('/api/inquiries', auth, async (req, res) => {
    if (req.user.role !== 'student') fail(403, 'Use a student account to send an inquiry.');
    const data = parse(z.object({ listing_id: uuid, message: text(2000) }), req.body);
    const listing = (await req.store.all('listings')).find(x => x.id === data.listing_id);
    if (!listing) fail(404, 'Home not found.');
    if (!listing.available) fail(409, 'This home is currently full. Try another listing.');
    res.status(201).json(await req.store.insert('inquiries', { ...data, student_id: req.user.id, student_name: req.user.name, reply: '', status: 'New', created_at: new Date().toISOString() }));
  });
  app.put('/api/inquiries/:id', landlord, async (req, res) => {
    const inquiry = (await req.store.all('inquiries')).find(x => x.id === req.params.id);
    if (!inquiry) fail(404, 'Inquiry not found.');
    await ownListing(req, inquiry.listing_id);
    const { reply } = parse(z.object({ reply: text(2000) }), req.body);
    res.json(await req.store.update('inquiries', inquiry.id, { reply, status: 'Replied' }));
  });
  app.get('/api/rent', auth, async (req, res) => {
    const leases = (await req.store.all('leases')).filter(x => x.landlord_id === req.user.id || x.student_id === req.user.id);
    const ids = leases.map(x => x.id);
    const charges = (await req.store.all('charges')).filter(x => ids.includes(x.lease_id));
    const payments = (await req.store.all('payments')).filter(x => charges.some(c => c.id === x.charge_id));
    const deposit_entries=(await req.store.all('deposit_entries')).filter(e=>ids.includes(e.lease_id));
    res.json({ leases, charges: charges.map(c => ({...chargeSummary(c, payments),first_month_balance:c.kind==='rent'&&leases.some(l=>l.id===c.lease_id&&Number(l.advance_amount)>0&&c.month===l.start_date.slice(0,7))})), payments,deposit_entries,deposits:leases.map(l=>depositSummary(l,charges,payments,deposit_entries)) });
  });
  app.post('/api/leases', landlord, async (req, res) => {
    const data = parse(leaseSchema, req.body);
    const listing = await ownListing(req, data.listing_id);
    if (!listing.available) fail(409, 'This home is full. Update its availability first.');
    const student = mode === 'supabase' ? await req.store.findStudent(data.tenant_email) : (await req.store.all('profiles')).find(p => p.email.toLowerCase() === data.tenant_email.toLowerCase() && p.role === 'student');
    if (!student) fail(400, 'Ask the tenant to create a student account with this email first.');
    if ((await req.store.all('leases')).some(l => l.student_id === student.id && l.listing_id === data.listing_id && l.start_date <= data.end_date && l.end_date >= data.start_date)) fail(409, 'An overlapping tenancy already exists.');
    const input={...data,tenant_email:student.email,landlord_id:req.user.id,student_id:student.id};
    const terms=moveInTerms(listing,data.monthly_rent);
    const lease=mode==='supabase'?await req.store.insert('leases',input):await local.transaction(state=>{const row={id:randomUUID(),...input,...terms};state.leases.push(row);state.charges.push(...moveInCharges(row));return row;});
    res.status(201).json(lease);
  });
  app.post('/api/charges', landlord, async (req, res) => {
    const { lease_id, month } = parse(z.object({ lease_id: uuid, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }), req.body);
    const lease = (await req.store.all('leases')).find(l => l.id === lease_id && l.landlord_id === req.user.id);
    if (!lease) fail(404, 'Tenancy not found.');
    const due_date = `${month}-${String(lease.due_day).padStart(2, '0')}`;
    if (month < lease.start_date.slice(0, 7) || month > lease.end_date.slice(0, 7)) fail(400, 'Choose a month within the tenancy period.');
    if ((await req.store.all('charges')).some(c => c.lease_id === lease_id && c.month === month && c.kind!=='deposit')) fail(409, 'This month already has a rent charge.');
    res.status(201).json(await req.store.insert('charges', { lease_id, month, due_date, amount: lease.monthly_rent }));
  });
  app.post('/api/payments', landlord, async (req, res) => {
    const data = parse(z.object({ charge_id: uuid, amount: z.number().positive().max(200000), paid_on: dateSchema, method: z.enum(['Cash', 'Bank transfer', 'GCash']), reference: text(100) }), req.body);
    if (money(data.amount) !== data.amount) fail(400, 'Use no more than two decimal places.');
    if (data.paid_on > today()) fail(400, 'Payment date cannot be in the future.');
    if (mode === 'supabase') {
      const result = await req.store.result(req.store.client.rpc('record_payment', data));
      return res.status(201).json(result);
    }
    const charge = (await req.store.all('charges')).find(c => c.id === data.charge_id);
    if (!charge) fail(404, 'Charge not found.');
    const lease = (await req.store.all('leases')).find(l => l.id === charge.lease_id && l.landlord_id === req.user.id);
    if (!lease) fail(403, 'You cannot record this payment.');
    const payments = await req.store.all('payments');
    if ((await req.store.all('checkouts')).some(c=>c.charge_id===data.charge_id && pending(c.status))) fail(409,'An online checkout is pending. Complete or close it before recording a manual payment.');
    if (payments.some(p => p.reference === data.reference)) fail(409, 'This payment reference was already recorded.');
    if (data.amount !== chargeSummary(charge, payments).balance) fail(400, 'Pay the full remaining balance. Partial payments are not accepted.');
    res.status(201).json(await req.store.insert('payments', { ...data, created_at: new Date().toISOString() }));
  });
  if (mode === 'demo') app.post('/api/demo/reset', landlord, async (req, res) => { await local.reset(); res.json({ success: true }); });
  app.get('/architecture', (req,res)=>res.sendFile(path.resolve('docs/architecture.html')));
  app.get('/compare', (req,res)=>res.sendFile(path.resolve('docs/compare.html')));
  app.use('/evidence', express.static(path.resolve('docs/evidence')));
  app.use('/api', (req, res) => res.status(404).json({ message: 'API endpoint not found.' }));
  const dist = path.resolve('dist');
  app.use('/images', express.static(path.resolve('public/images')));
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status || (error.type === 'entity.parse.failed' ? 400 : 500);
    if (status === 500) console.error(error);
    res.status(status).json({ message: status === 500 ? 'Something went wrong. Please try again.' : error.message });
  });
  return app;
}
