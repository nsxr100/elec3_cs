import {PasswordInput} from './PasswordInput';
import React,{useState} from 'react';
import {api,supabase} from './api';
export function ProfilePanel({user,updated}){
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  async function submit(event,kind){event.preventDefault();const form=event.currentTarget,data=Object.fromEntries(new FormData(form));setBusy(true);setMessage('');setError('');try{
    if(kind==='name'){await api('/account/profile',{method:'PUT',body:{name:data.name,phone:data.phone}});await updated();setMessage('Your profile has been updated.');}
    else{
      if(data.password!==data.confirm)throw Error('New passwords do not match.');
      if(supabase){const check=await supabase.auth.signInWithPassword({email:user.email,password:data.current_password});if(check.error)throw Error('Current password is incorrect.');const result=await supabase.auth.updateUser({password:data.password});if(result.error)throw result.error;}
      else await api('/account/password',{method:'POST',body:{current_password:data.current_password,password:data.password}});
      form.reset();setMessage('Password changed successfully.');
    }
  }catch(e){setError(e.message);}finally{setBusy(false);}}
  return <><div className="page-title"><div><span className="eyebrow">YOUR ACCOUNT</span><h1>Profile & security.</h1><p>Keep your name and sign-in details up to date.</p></div></div><div className="account-grid"><section className="panel account-card"><h2>Personal details</h2><p className="form-hint">{user.role==='landlord'?'Landlord':'Student / tenant'} account · {user.email}</p><form onSubmit={e=>submit(e,'name')}><label className="field"><span>Display name</span><input name="name" defaultValue={user.name} minLength={2} maxLength={100} autoComplete="name" required/></label><label className="field"><span>Phone number</span><input name="phone" type="tel" defaultValue={user.phone||''} maxLength={32} autoComplete="tel" placeholder="e.g. +63 917 123 4567"/></label><p className="form-hint">{user.role==='landlord'?'Your name and phone number appear publicly on your listings. Updating them also updates your existing listings.':'Your phone number stays in your private profile.'}</p><button className="btn primary" disabled={busy}>Save profile</button></form></section><section className="panel account-card"><h2>Change password</h2><p className="form-hint">Enter your current password and a new password with at least 10 characters.</p><form onSubmit={e=>submit(e,'password')}><label className="field"><span>Current password</span><PasswordInput label="current password" name="current_password"  autoComplete="current-password" required/></label><label className="field"><span>New password</span><PasswordInput label="new password" name="password"  minLength={10} maxLength={256} autoComplete="new-password" required/></label><label className="field"><span>Confirm new password</span><PasswordInput label="confirm password" name="confirm"  minLength={10} maxLength={256} autoComplete="new-password" required/></label><button className="btn primary" disabled={busy}>Change password</button></form></section></div>{message&&<p className="account-success" role="status">{message}</p>}{error&&<p className="inline-error" role="alert">{error}</p>}</>;
}
export function ForgotPassword({back}){
  const [message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  return <form className="modal-body account-panel" onSubmit={async e=>{e.preventDefault();const email=new FormData(e.currentTarget).get('email');setBusy(true);setError('');try{
    if(supabase){const result=await supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin+'/reset-password'});if(result.error)throw result.error;setMessage('If an account exists, check your email for a reset link.');}
    else setMessage((await api('/auth/forgot-password',{method:'POST',body:{email}})).message);
  }catch(e){setError(e.message);}finally{setBusy(false);}}}><p>Enter your account email. We’ll send a link to choose a new password.</p><label className="field"><span>Email</span><input type="email" name="email" autoComplete="email" required autoFocus/></label>{message&&<p role="status">{message}</p>}{error&&<p className="inline-error" role="alert">{error}</p>}<button className="btn primary" disabled={busy}>{busy?'Sending…':'Send reset link'}</button><button type="button" className="text-btn" onClick={back}>Back to sign in</button></form>;
}
export function ResetPassword({token,done}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  return <form className="modal-body account-panel" onSubmit={async e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));setError('');if(data.password!==data.confirm)return setError('Passwords do not match.');setBusy(true);try{
    if(supabase){const result=await supabase.auth.updateUser({password:data.password});if(result.error)throw result.error;await supabase.auth.signOut();}
    else await api('/auth/reset-password',{method:'POST',body:{token,password:data.password}});
    done();
  }catch(e){setError(e.message);}finally{setBusy(false);}}}><p>Choose a new password with at least 10 characters. Reset links expire after 15 minutes and can be used once.</p><label className="field"><span>New password</span><PasswordInput label="new password" name="password"  minLength={10} maxLength={256} autoComplete="new-password" required/></label><label className="field"><span>Confirm password</span><PasswordInput label="confirm password" name="confirm"  minLength={10} maxLength={256} autoComplete="new-password" required/></label>{error&&<p className="inline-error" role="alert">{error}</p>}<button className="btn primary" disabled={busy}>Reset password</button></form>;
}
