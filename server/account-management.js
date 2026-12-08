import {randomBytes,createHash} from 'node:crypto';
import {rateLimit} from 'express-rate-limit';
import {appendFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {hashPassword,verifyPassword,publicProfile} from './accounts.js';
import {normalizePhone} from './contact.js';

const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const hash=value=>createHash('sha256').update(value).digest('hex');
const password=value=>{if(typeof value!=='string'||value.length<10||value.length>256)fail(400,'Use a password with 10–256 characters.');return value;};
function email(value){if(typeof value!=='string'||value.length>254||!/^\S+@\S+\.\S+$/.test(value))fail(400,'Enter a valid email address.');return value.toLowerCase().trim();}

export function createResetMailer(){
  if(process.env.RESET_MAIL_MODE==='file')return async({to,url})=>{
    await mkdir('data',{recursive:true});await appendFile('data/password-reset-outbox.jsonl',JSON.stringify({to,url,created_at:new Date().toISOString()})+'\n',{mode:0o600});
  };
  if(!process.env.RESEND_API_KEY||!process.env.MAIL_FROM)return null;
  return async({to,url})=>{
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.MAIL_FROM,to:[to],subject:'Reset your Haya password',text:'Use this single-use link within 15 minutes to reset your password:\n'+url+'\n\nIf you did not request this, ignore this email.'}),signal:AbortSignal.timeout(10000)});
    if(!response.ok)fail(503,'Reset email delivery failed. Please try again later.');
  };
}

export function registerAccountManagement(app,{mode,local,auth,mailSender=createResetMailer()}){
  const sameOrigin=(req,res,next)=>{
    if(!req.is('application/json'))return next(Object.assign(new Error('Send JSON.'),{status:415}));
    const origin=req.get('Origin');
    if(origin&&![process.env.APP_ORIGIN,'http://'+req.get('host'),'https://'+req.get('host')].includes(origin))return next(Object.assign(new Error('Request origin is not allowed.'),{status:403}));
    next();
  };
  app.put('/api/account/profile',auth,sameOrigin,async(req,res)=>{
    const name=typeof req.body?.name==='string'?req.body.name.trim():'';if(name.length<2||name.length>100)fail(400,'Name must have 2–100 characters.');
    if(Object.keys(req.body).some(key=>!['name','phone'].includes(key)))fail(400,'Only your name and phone number may be changed here.');
    const changes={name};if(req.body.phone!==undefined)changes.phone=normalizePhone(req.body.phone);
    if(mode==='demo'){
      const profile=await local.transaction(data=>{
        const user=data.profiles.find(p=>p.id===req.user.id);Object.assign(user,changes);
        for(const lease of data.leases)if(lease.student_id===user.id)lease.tenant_name=name;
        for(const inquiry of data.inquiries)if(inquiry.student_id===user.id)inquiry.student_name=name;
        return publicProfile(user);
      });return res.json(profile);
    }
    return res.json(await req.store.update('profiles',req.user.id,changes));
  });
  if(mode!=='demo')return;
  app.post('/api/account/password',auth,sameOrigin,async(req,res)=>{
    const next=password(req.body?.password);const user=(await local.all('profiles')).find(p=>p.id===req.user.id);
    if(typeof req.body?.current_password!=='string'||!await verifyPassword(req.body.current_password,user.password_hash))fail(400,'Current password is incorrect.');
    const nextHash=await hashPassword(next);
    const version=await local.transaction(data=>{
      const u=data.profiles.find(p=>p.id===user.id);if(u.password_hash!==user.password_hash)fail(409,'Your password changed. Sign in again.');u.password_hash=nextHash;u.auth_version=(u.auth_version||0)+1;
      data.password_resets=(data.password_resets||[]).filter(r=>r.user_id!==u.id);return u.auth_version;
    });req.session.authVersion=version;res.json({success:true});
  });
  const limited=()=>rateLimit({windowMs:15*60000,limit:5,standardHeaders:true,legacyHeaders:false,message:{message:'Too many attempts. Try again in 15 minutes.'}});
  app.post('/api/auth/forgot-password',limited(),sameOrigin,async(req,res)=>{
    const address=email(req.body?.email);
    if(!mailSender)fail(503,'Password-reset email is not configured yet. Contact the administrator.');
    let origin;try{origin=new URL(process.env.APP_ORIGIN);}catch{fail(503,'The password-reset website address is not configured.');}
    if(origin.protocol!=='https:'&&origin.hostname!=='127.0.0.1'&&origin.hostname!=='localhost')fail(503,'Password reset requires HTTPS.');
    const user=(await local.all('profiles')).find(p=>p.email.toLowerCase()===address);
    if(user){
      const token=randomBytes(32).toString('hex'),digest=hash(token);
      await local.transaction(data=>{data.password_resets=(data.password_resets||[]).filter(r=>r.expires>Date.now()&&r.user_id!==user.id).slice(-500);data.password_resets.push({user_id:user.id,digest,expires:Date.now()+15*60000,password_hash:user.password_hash});});
      try{await mailSender({to:address,url:origin.origin+'/reset-password?token='+token});}
      catch{await local.transaction(data=>{data.password_resets=(data.password_resets||[]).filter(r=>r.digest!==digest);});console.error('Password-reset email delivery failed.');}
    }
    res.json({message:'If an account exists for that email, a reset link will be sent. Check your inbox and spam folder.'});
  });
  app.post('/api/auth/reset-password',limited(),sameOrigin,async(req,res)=>{
    const next=password(req.body?.password),token=req.body?.token;
    if(!/^[a-f0-9]{64}$/.test(token||''))fail(400,'Reset link is invalid or expired. Request a new link.');
    const nextHash=await hashPassword(next);
    await local.transaction(data=>{
      const reset=(data.password_resets||[]).find(r=>r.digest===hash(token)&&r.expires>Date.now());
      const user=reset&&data.profiles.find(p=>p.id===reset.user_id);
      if(!user||user.password_hash!==reset.password_hash)fail(400,'Reset link is invalid or expired. Request a new link.');
      user.password_hash=nextHash;user.auth_version=(user.auth_version||0)+1;
      data.password_resets=data.password_resets.filter(r=>r.user_id!==user.id);
    });req.session.destroy(()=>{});res.json({success:true});
  });
}
