// Gmail API transport for notification emails only; does not change Supabase Auth.
const validEmail=value=>typeof value==='string'&&/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);
export function createGmailSender({clientId=process.env.GMAIL_CLIENT_ID,clientSecret=process.env.GMAIL_CLIENT_SECRET,refreshToken=process.env.GMAIL_REFRESH_TOKEN,sender=process.env.GMAIL_SENDER,fetcher=fetch,clock=Date.now}={}) {
  if(!clientId||!clientSecret||!refreshToken||!validEmail(sender))throw Error('Configure GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN and GMAIL_SENDER.');
  let accessToken='',expires=0,refreshing;
  async function token(){
    if(accessToken&&clock()<expires)return accessToken;
    if(!refreshing)refreshing=(async()=>{
      const response=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,refresh_token:refreshToken,grant_type:'refresh_token'}),signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('Gmail authorization expired or was rejected. Reauthorize the configured sender account.');
      const data=await response.json();if(!data.access_token)throw Error('Gmail authorization returned no access token.');
      accessToken=data.access_token;expires=clock()+Math.max(0,Number(data.expires_in||3600)-60)*1000;return accessToken;
    })().finally(()=>{refreshing=null;});
    return refreshing;
  }
  return async({to,subject,text})=>{
    if(!validEmail(to)||typeof subject!=='string'||/[\r\n]/.test(subject)||typeof text!=='string')throw Error('Invalid notification email.');
    const mime=['From: Haya <'+sender+'>','To: '+to,'Subject: =?UTF-8?B?'+Buffer.from(subject).toString('base64')+'?=','MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',Buffer.from(text).toString('base64').match(/.{1,76}/g)?.join('\r\n')||''].join('\r\n');
    const raw=Buffer.from(mime).toString('base64url');
    for(let attempt=0;attempt<2;attempt++){
      const response=await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/send',{method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},body:JSON.stringify({raw}),signal:AbortSignal.timeout(15000)});
      if(response.status===401&&attempt===0){accessToken='';expires=0;continue;}
      // Do not blindly resend after timeouts/5xx: Gmail may have accepted it.
      if(!response.ok)throw Error('Gmail notification delivery failed (HTTP '+response.status+').');
      const result=await response.json();if(!result.id)throw Error('Gmail returned no sent message ID.');return {id:result.id};
    }
  };
}
