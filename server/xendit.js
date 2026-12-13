const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export function createXendit({key = process.env.XENDIT_TEST_KEY, fetcher = fetch, origin = process.env.APP_ORIGIN} = {}) {
  if (!key?.startsWith('xnd_development_')) fail(503,'Configure a Xendit TEST key. Live keys are rejected.');
  if (!origin?.startsWith('https://')) fail(503,'Xendit return URLs require APP_ORIGIN to be HTTPS. Use simulation locally.');
  async function call(path, body) {
    let response;
    try {response = await fetcher('https://api.xendit.co'+path,{method:body?'POST':'GET',headers:{Authorization:'Basic '+Buffer.from(key+':').toString('base64'),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(10000)});}
    catch {fail(503,'Payment service did not respond. Do not create another charge; check this checkout again or reconcile it in the test dashboard.');}
    if (!response.ok) fail(503,'Xendit rejected this request. Check the TEST dashboard and account configuration.');
    try {return await response.json();} catch {fail(503,'Payment service returned an invalid response.');}
  }
  return {
    async create(row) {
      const result = await call('/sessions',{reference_id:row.id,session_type:'PAY',mode:'PAYMENT_LINK',allow_save_payment_method:'DISABLED',capture_method:'AUTOMATIC',amount:Number(row.amount),currency:'PHP',country:'PH',description:'TEST Haya rental charge — no real money',success_return_url:origin+'/payment-return',cancel_return_url:origin+'/payment-return'});
      const url = new URL(result.payment_link_url);
      if (url.protocol !== 'https:' || !['checkout-staging.xendit.co','dev.xen.to'].includes(url.hostname)) fail(503,'Expected a TEST checkout URL. Checkout creation must be reconciled in the dashboard.');
      if(url.username||url.password||url.port)fail(503,'Invalid test checkout URL.');
      if (!result.payment_session_id) fail(503,'Missing payment session reference.');
      return {provider_id:result.payment_session_id,checkout_url:url.href,status:'ACTIVE'};
    },
    get: id => call('/sessions/'+encodeURIComponent(id))
  };
}

