import {chargeLabel} from './MoveIn';
import {PasswordInput} from './PasswordInput';
import React, {useState, useEffect, useRef} from 'react';
import 'leaflet/dist/leaflet.css';
import {api} from './api';

export function LocalAccounts({success,forgot}) {
  const [signup,setSignup]=useState(false), [message,setMessage]=useState(''), [busy,setBusy]=useState(false),[signupRole,setSignupRole]=useState('student');
  return <section className="account-panel"><form onSubmit={async event=>{
    event.preventDefault();setBusy(true);setMessage('');
    try {await api('/auth/'+(signup?'register':'login'),{method:'POST',body:Object.fromEntries(new FormData(event.currentTarget))});success();}
    catch(error){setMessage(error.message);}finally{setBusy(false);}
  }}>{signup && <><label className="field"><span>Name</span><input name="name" required maxLength={100}/></label><label className="field"><span>Role</span><select name="role" value={signupRole} onChange={e=>setSignupRole(e.target.value)}><option value="student">Student</option><option value="landlord">Landlord</option></select></label>{signupRole==='landlord'&&<><label className="field"><span>Phone number</span><input name="phone" type="tel" required maxLength={32} autoComplete="tel" placeholder="0917 123 4567"/></label><p className="form-hint">Your phone number will appear publicly on your listings. You can update it in My profile.</p></>}</>}<label className="field"><span>Email</span><input type="email" name="email" autoComplete="username" autoFocus required/></label><label className="field"><span>Password</span><PasswordInput label="password" name="password"  autoComplete={signup ? 'new-password' : 'current-password'} required minLength={8} maxLength={256}/></label><p role="status">{message}</p><button className="btn primary" disabled={busy}>{busy?'Working…':signup?'Create study account':'Sign in'}</button><button type="button" className="text-btn" onClick={()=>setSignup(!signup)}>{signup?'Use an existing account':'Create a new account'}</button>{!signup&&<button type="button" className="text-btn" onClick={forgot}>Forgot password?</button>}</form></section>;
}

export function CampusRoute({home}) {
  const [campus,setCampus]=useState(home.campus||'Pangasinan State University, Lingayen'), [route,setRoute]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const container=useRef(null),lookupRevision=useRef(0);
  useEffect(()=>()=>{lookupRevision.current++;},[]);
  useEffect(()=>{
    if(!route || !container.current)return;
    let disposed=false,map;
    import('leaflet').then(({default:L})=>{
      if(disposed)return;
      map=L.map(container.current,{scrollWheelZoom:false});
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        attribution:'© OpenStreetMap contributors',maxZoom:19,
        referrerPolicy:'strict-origin-when-cross-origin'
      }).on('tileerror',()=>{
        if(!disposed)setError('Map tiles are unavailable. The distance estimate is still shown; use the OpenStreetMap link below to view the location.');
      }).addTo(map);
      const points=[route.origin,route.destination].map(p=>[p.lat,p.lon]);
      points.forEach((point,i)=>L.circleMarker(point,{radius:8,color:i?'#c26c43':'#345b4c'}).addTo(map).bindPopup(i?'Selected campus':route.origin.approximation?'Town/city center only':'Property location'));
      map.fitBounds(points,{padding:[30,30],maxZoom:15});
    }).catch(()=>setError('The map could not load. Use the OpenStreetMap link below.')).finally(()=>{});
    return ()=>{disposed=true;map?.remove();};
  },[route]);
  return <section className="campus-route"><h3>Check the journey to your campus</h3><p>Calculate an approximate driving route from the listing location to your campus. Confirm both endpoints before relying on the distance.</p><form onSubmit={async e=>{e.preventDefault();const ticket=++lookupRevision.current;setBusy(true);setError('');setRoute(null);try{const result=await api(`/listings/${home.id}/campus-route?campus=${encodeURIComponent(campus)}`);if(ticket===lookupRevision.current)setRoute(result);}catch(error){if(ticket===lookupRevision.current)setError(error.message);}finally{if(ticket===lookupRevision.current)setBusy(false);}}}><label className="field"><span>Campus name and town</span><input value={campus} onChange={e=>{lookupRevision.current++;setCampus(e.target.value);setRoute(null);setError('');setBusy(false);}} maxLength={200} required/></label><button className="btn secondary" disabled={busy}>{busy?'Checking route…':'Check campus distance'}</button></form>{error && <p role="alert">{error}</p>}{route && <><p><strong>{route.kilometers} km · about {route.minutes} minutes driving</strong></p><div ref={container} style={{height:260,borderRadius:16}} aria-label="Home and campus map"/><p role="status">{route.origin.approximation}</p><small>{route.attribution} The markers identify approximate endpoints; no road geometry is drawn.</small><p><a href={route.map} target="_blank" rel="noreferrer">Open location in OpenStreetMap</a></p></>}</section>;
}

export function Checkout({charge,mode,refresh}) {
  const [checkout,setCheckout]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{const saved=sessionStorage.getItem('haya-checkout-'+charge.id);if(saved)api('/checkouts/'+saved).then(setCheckout).catch(()=>sessionStorage.removeItem('haya-checkout-'+charge.id));},[charge.id]);
  useEffect(()=>{if(checkout)sessionStorage.setItem('haya-checkout-'+charge.id,checkout.id);},[checkout,charge.id]);
  async function action(job){setBusy(true);setError('');try{const result=await job();setCheckout(result);if(result.status==='PAID')await refresh();}catch(error){setError(error.message);}finally{setBusy(false);}}
  return <section className="modal-body"><span className="badge amber">{mode==='simulated'?'LOCAL SIMULATION':mode==='xendit-test'?'XENDIT TEST MODE':'HITPAY SANDBOX'} · No real money</span><p>{chargeLabel(charge)} balance: <strong>₱{Number(charge.balance).toLocaleString()}</strong></p><p>The server calculates the payable balance. Returning from checkout never marks a charge paid.</p>{!checkout ? <button disabled={busy} className="btn primary" onClick={()=>action(()=>api('/checkouts',{method:'POST',body:{charge_id:charge.id}}))}>{busy?'Preparing…':'Prepare test checkout'}</button> : <><h3>{checkout.status === 'PAID'?'Payment confirmed':`Checkout: ${checkout.status}`}</h3><p>Reference: <code>{checkout.payment_reference || checkout.id}</code></p>{checkout.provider==='simulated' && <p>This receipt is simulated. It is not proof of a payment processed by a payment provider.</p>}{checkout.checkout_url && checkout.status==='ACTIVE' && <a href={checkout.checkout_url} target="_blank" rel="noreferrer" className="btn primary">Open {checkout.provider==='xendit-test'?'Xendit test':'HitPay sandbox'} checkout</a>}{['CREATING','ACTIVE'].includes(checkout.status) && <><button disabled={busy} className="btn secondary" onClick={()=>action(()=>api(`/checkouts/${checkout.id}/refresh`,{method:'POST',body:{}}))}>Check payment status</button>{mode==='simulated' && <div className="button-group">{[['COMPLETED','Simulate success'],['FAILED','Simulate failure'],['CANCELED','Simulate cancel'],['EXPIRED','Simulate expiry']].map(([outcome,label])=><button key={outcome} disabled={busy} className="btn secondary" onClick={()=>action(()=>api(`/checkouts/${checkout.id}/simulate`,{method:'POST',body:{outcome}}))}>{label}</button>)}</div>}</>}{!['CREATING','ACTIVE','PAID'].includes(checkout.status) && <button className="btn secondary" onClick={()=>setCheckout(null)}>Try a new checkout</button>}</>}{error && <p className="inline-error" role="alert">{error}</p>}</section>;
}
