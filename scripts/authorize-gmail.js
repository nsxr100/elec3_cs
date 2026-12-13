// Run locally after creating a Google Desktop OAuth client. No public callback.
import 'dotenv/config';
import http from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import fs from 'node:fs/promises';
const {GMAIL_CLIENT_ID:clientId,GMAIL_CLIENT_SECRET:clientSecret}=process.env;
if(!clientId||!clientSecret)throw Error('Save GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET in .env first.');
const state=randomBytes(24).toString('hex'),verifier=randomBytes(48).toString('base64url');
let redirect,finished=false;
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,redirect);
  if(url.pathname!=='/'){res.writeHead(404).end();return;}
  if(url.searchParams.get('state')!==state){res.writeHead(400).end('Invalid authorization state.');return;}
  if(finished){res.writeHead(409).end('Authorization already handled.');return;}
  finished=true;
  try{
    if(url.searchParams.get('error')||!url.searchParams.get('code'))throw Error('Authorization was cancelled.');
    const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:clientId,client_secret:clientSecret,code:url.searchParams.get('code'),redirect_uri:redirect,grant_type:'authorization_code',code_verifier:verifier}),signal:AbortSignal.timeout(15000)});
    const data=await response.json();if(!response.ok||!data.refresh_token)throw Error('No refresh token was returned. Re-run and authorize offline access.');
    if(!String(data.scope||'').split(' ').includes('https://www.googleapis.com/auth/gmail.send'))throw Error('Sending permission was not granted.');
    const file=new URL('../.env',import.meta.url);let env=await fs.readFile(file,'utf8');
    const line='GMAIL_REFRESH_TOKEN='+data.refresh_token;
    env=/^GMAIL_REFRESH_TOKEN=.*$/m.test(env)?env.replace(/^GMAIL_REFRESH_TOKEN=.*$/m,line):env.trimEnd()+'\n'+line+'\n';
    await fs.writeFile(file,env,{mode:0o600});
    res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'}).end('Haya Gmail authorization saved locally. You may close this page. No email was sent.');
    console.log('GMAIL_REFRESH_TOKEN saved in .env. No email sent; notifications remain disabled.');
  }catch(error){res.writeHead(400,{'Content-Type':'text/plain'}).end('Authorization could not be completed. Check the local terminal.');console.error(error.message);process.exitCode=1;}
  finally{clearTimeout(timeout);server.close();}
});
server.listen(0,'127.0.0.1',()=>{
  redirect='http://127.0.0.1:'+server.address().port+'/';
  const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:'code',scope:'https://www.googleapis.com/auth/gmail.send',access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'});
  console.log('Open this URL on THIS computer and sign in to the Gmail sender account:\n'+url.href);
});
const timeout=setTimeout(()=>{console.error('Authorization timed out. Run the command again.');server.close();process.exitCode=1;},10*60*1000);
