import {createHmac,timingSafeEqual} from 'node:crypto';

const fail=(message,status=503)=>{throw Object.assign(new Error(message),{status});};
const uuid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value||'');

// HitPay event webhooks sign the ORIGINAL bytes with the endpoint's own salt.
export function verifyHitPayWebhook(raw,signature,salt) {
  if(!Buffer.isBuffer(raw)||!salt||!/^[0-9a-f]{64}$/i.test(signature||''))return false;
  const expected=createHmac('sha256',salt).update(raw).digest();
  return timingSafeEqual(expected,Buffer.from(signature,'hex'));
}

export function normalizeHitPay(row) {
  if(!row||!uuid(row.id)||!uuid(row.reference_number))fail('HitPay returned an invalid payment request reference.');
  const status={pending:'ACTIVE',completed:'COMPLETED',failed:'FAILED',expired:'EXPIRED',canceled:'CANCELED',inactive:'CANCELED'}[row.status];
  if(!status)fail('HitPay returned an unknown payment status.');
  const rawAmount=String(row.amount??'');
  // HitPay may return display-formatted amounts (e.g. "3,500.00"). Reject
  // malformed grouping instead of blindly deleting every comma.
  if(!/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(rawAmount))fail('HitPay returned an invalid payment amount.');
  const amount=Number(rawAmount.replaceAll(',',''));
  if(!Number.isFinite(amount)||amount<=0||Math.abs(amount*100-Math.round(amount*100))>0.000001)fail('HitPay returned an invalid payment amount.');
  if(row.allow_repeated_payments===true||row.allow_repeated_payments==='true')fail('Repeated-payment links are not supported for rent charges.');
  return {reference_id:row.reference_number,payment_session_id:row.id,currency:String(row.currency||'').toUpperCase(),amount,session_type:'PAY',status,
    // For a non-repeatable request, its authenticated completed request ID is the receipt key.
    payment_id:status==='COMPLETED'?'HITPAY-SANDBOX-'+row.id:null};
}

export function createHitPay({key=process.env.HITPAY_API_KEY,salt=process.env.HITPAY_WEBHOOK_SALT,origin=process.env.APP_ORIGIN,fetcher=fetch}={}) {
  if(!key?.trim()||!salt?.trim())fail('Configure HITPAY_API_KEY and the event endpoint HITPAY_WEBHOOK_SALT from the sandbox dashboard.');
  let base;try{base=new URL(origin);}catch{fail('Set APP_ORIGIN to your public HTTPS tunnel address.');}
  if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)fail('APP_ORIGIN must be a public HTTPS origin without a path.');
  async function call(path,body) {
    let response;
    try{response=await fetcher('https://api.sandbox.hit-pay.com/v1'+path,{method:body?'POST':'GET',headers:{'X-BUSINESS-API-KEY':key,'Content-Type':'application/json',Accept:'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000),redirect:'error'});}
    catch{fail('HitPay sandbox did not respond. Keep this checkout reserved and reconcile it before trying another payment.');}
    if(!response.ok)fail('HitPay sandbox rejected the request. Check your sandbox key, enabled methods and PHP currency support in the dashboard.');
    try{return await response.json();}catch{fail('HitPay sandbox returned an invalid response.');}
  }
  function activeCheckout(row,result) {
      const normalized=normalizeHitPay(result);
      if(normalized.reference_id!==row.id||normalized.currency!=='PHP'||normalized.amount!==Number(row.amount)||normalized.status!=='ACTIVE')fail('HitPay creation response does not match the reserved rent. Reconcile in the sandbox dashboard.');
      let url;try{url=new URL(result.url);}catch{fail('HitPay returned an invalid checkout URL.');}
      if(url.protocol!=='https:'||!['securecheckout.sandbox.hit-pay.com','checkout.sandbox.hit-pay.com'].includes(url.hostname)||url.username||url.password||url.port)fail('Expected a HitPay SANDBOX checkout URL. No production checkout is allowed.');
      return {provider_id:result.id,checkout_url:url.href,status:'ACTIVE'};
  }
  return {
    async create(row) {
      const result=await call('/payment-requests',{amount:Number(row.amount),currency:'PHP',reference_number:row.id,purpose:'Haya TEST rent payment — no real money',redirect_url:base.origin+'/payment-return',allow_repeated_payments:'false',send_email:'false',send_sms:'false',expires_after:'30 mins'});
      return activeCheckout(row,result);
    },
    async recover(row) {
      // Read-only reconciliation. NEVER create another provider request when the
      // original response was lost or could not be parsed.
      const matches=[];let hasMore=false;
      for(let page=1;page<=5;page++){
        const result=await call('/payment-requests?page='+page);
        const items=Array.isArray(result)?result:result.data;
        if(!Array.isArray(items))fail('HitPay returned an invalid reconciliation response.');
        matches.push(...items.filter(item=>item.reference_number===row.id));
        hasMore=!!result.links?.next;
        if(!hasMore)break;
      }
      if(hasMore||matches.length!==1)fail('Checkout needs manual reconciliation: could not establish one matching HitPay request. No new request was created.',409);
      const result=await call('/payment-requests/'+encodeURIComponent(matches[0].id));
      if(result.id!==matches[0].id)fail('HitPay reconciliation reference mismatch.');
      return activeCheckout(row,result);
    },
    async get(id){if(!uuid(id))fail('Invalid HitPay payment request ID.',400);return normalizeHitPay(await call('/payment-requests/'+encodeURIComponent(id)));}
  };
}
