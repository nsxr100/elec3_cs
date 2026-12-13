import {MoveInBreakdown} from './MoveIn';
import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,MessageCircle,Search,Send} from 'lucide-react';
import {api} from './api';

const rent=home=>home?.price!=null&&Number.isFinite(Number(home.price))?new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP',maximumFractionDigits:2}).format(Number(home.price))+' / month':'Price unavailable';
const stamp=value=>value?new Date(value).toLocaleString('en-PH',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
function history(item) {
  return [
    {id:'original',sender_id:item.student_id,message:item.message,created_at:item.created_at},
    ...(item.reply?[{id:'legacy-reply',sender_id:null,message:item.reply}]:[]),
    ...(item.messages||[])
  ];
}
export function InquiryInbox({inquiries,homes,user,refresh,browse}) {
  const [selected,setSelected]=useState(null),[query,setQuery]=useState(''),[drafts,setDrafts]=useState({});
  const [sending,setSending]=useState(false),[error,setError]=useState('');
  const bottom=useRef(null),lock=useRef(false);
  const homeFor=item=>homes.find(h=>h.id===item.listing_id);
  const person=item=>user.role==='landlord'?item.student_name:homeFor(item)?.landlord_name||'Landlord';
  const threads=inquiries.slice().sort((a,b)=>(b.messages?.at(-1)?.created_at||b.created_at).localeCompare(a.messages?.at(-1)?.created_at||a.created_at));
  const active=threads.find(i=>i.id===selected);
  const messages=active?history(active):[];
  useEffect(()=>{bottom.current?.scrollIntoView({block:'nearest'});},[selected,messages.length]);
  useEffect(()=>{setError('');},[selected]);
  async function send(event) {
    event.preventDefault();const message=(drafts[selected]||'').trim();
    if(!active||!message||lock.current)return;
    const id=selected;lock.current=true;setSending(true);setError('');
    try {
      await api('/inquiries/'+id+'/messages',{method:'POST',body:{message}});
      setDrafts(value=>({...value,[id]:''}));
      try{await refresh();}catch{setError('Message sent. Refresh the page to load the latest conversation.');}
    }catch(e){setError(e.message);}
    finally{lock.current=false;setSending(false);}
  }
  return <section className={'inbox'+(active?' inbox-open':'')} aria-label="Inquiry conversations">
    <aside className="inbox-sidebar">
      <div className="inbox-list-heading"><h2>Conversations <span>{threads.length}</span></h2><label className="inbox-search"><Search size={17}/><input aria-label="Search conversations" placeholder="Search people or homes" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
      <div className="inbox-threads">{threads.filter(item=>(person(item)+' '+homeFor(item)?.title).toLowerCase().includes(query.toLowerCase())).map(item=>{
        const latest=history(item).at(-1),home=homeFor(item);
        return <button key={item.id} className={'inbox-thread'+(selected===item.id?' active':'')} aria-pressed={selected===item.id} onClick={()=>setSelected(item.id)}>
          <span className="avatar">{person(item).slice(0,1)}</span><span className="inbox-thread-copy"><strong>{person(item)}</strong><span>{home?.title||'Boarding house'}</span><span>{rent(home)}</span><small>{latest.sender_id===user.id?'You: ':''}{latest.message}</small><time>{stamp(latest.created_at||item.created_at)}</time></span>
        </button>;
      })}{!threads.length&&<div className="inbox-placeholder"><MessageCircle size={30}/><h3>No conversations yet</h3><p>{user.role==='landlord'?'Student inquiries will appear here.':'Send an inquiry from a listing to start a conversation.'}</p><button className="btn secondary" onClick={browse}>Browse listings</button></div>}{threads.length>0&&!threads.some(item=>(person(item)+' '+homeFor(item)?.title).toLowerCase().includes(query.toLowerCase()))&&<p className="panel-note">No matching conversations.</p>}</div>
    </aside>
    {active?<div className="inbox-conversation">
      <header className="inbox-header"><button className="icon-btn inbox-back" aria-label="Back to conversations" onClick={()=>setSelected(null)}><ArrowLeft size={21}/></button><span className="avatar">{person(active).slice(0,1)}</span><div><h2>{person(active)}</h2><p>{homeFor(active)?.title||'Boarding house'}</p><p className="inbox-rent">Current listing rent: {rent(homeFor(active))}</p><MoveInBreakdown home={homeFor(active)} compact/>{user.role==='landlord'&&active.student_email&&<a className="inbox-email" href={'mailto:'+active.student_email}>{active.student_email}</a>}</div></header>
      <div className="inbox-messages" role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions text">{messages.map(message=>{
        const mine=message.sender_id===user.id||(message.id==='legacy-reply'&&user.role==='landlord');
        return <div className={'inbox-message'+(mine?' mine':'')} key={message.id}><small>{mine?'You':message.sender_id===active.student_id?active.student_name:'Landlord'}</small><p>{message.message}</p>{message.created_at&&<time dateTime={message.created_at}>{stamp(message.created_at)}</time>}</div>;
      })}<div ref={bottom}/></div>
      <form className="inbox-compose" onSubmit={send}>{error&&<p className="inbox-error" role="alert">{error}</p>}<label className="sr-only" htmlFor="conversation-message">Message</label><textarea id="conversation-message" rows={2} maxLength={2000} placeholder="Write a message…" value={drafts[selected]||''} disabled={sending} onChange={e=>setDrafts({...drafts,[selected]:e.target.value})}/><button className="btn primary" disabled={sending||!(drafts[selected]||'').trim()} type="submit"><Send size={18}/>{sending?'Sending…':'Send'}</button></form>
    </div>:<div className="inbox-placeholder inbox-welcome"><MessageCircle size={44}/><h2>Your conversations</h2><p>Select a conversation to read and send messages.</p></div>}
  </section>;
}
