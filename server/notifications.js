// Cloud notifications use a private durable outbox; no browser credentials or message bodies.
export async function deliverNextNotification({pool,send,origin}) {
  const {rows}=await pool.query(`update haya_private.email_outbox set status='sending',claimed_at=now()
    where id=(select id from haya_private.email_outbox where status='pending' and available_at<=now()
      and (select enabled from haya_private.notification_settings where id=true)
      order by available_at,id for update skip locked limit 1) returning *`);
  const row=rows[0];if(!row)return false;
  let result,status='skipped';
  try {
    const {rows:people}=await pool.query('select email from public.profiles where id=$1',[row.recipient_id]);
    const to=people[0]?.email;
    // Imported sample accounts must never generate external mail.
    if(!to||!/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(to)||/\.(test|local|invalid|example)$/i.test(to))return true;
    let body=row.body;
    if(row.charge_id){
      const {rows:bills}=await pool.query(`select c.month,c.due_date::text,
        greatest(0,c.amount-coalesce(sum(p.amount),0)) as balance from public.charges c
        left join public.payments p on p.charge_id=c.id where c.id=$1 group by c.id`,[row.charge_id]);
      const bill=bills[0];if(!bill)return true;
      if(['upcoming','overdue'].includes(row.kind)&&Number(bill.balance)<=0)return true;
      if(row.kind==='upcoming'&&bill.due_date<new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}))return true;
      if(row.kind==='overdue'&&bill.due_date>=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Manila'}))return true;
      body+=`\nRent period: ${bill.month}\nRemaining balance: PHP ${Number(bill.balance).toFixed(2)}`;
    }
    result=await send({to,subject:'Haya | '+row.subject.replace(/[\r\n]/g,' '),text:body+'\n\nOpen Haya: '+origin+'\n\nThis is an automated Haya notification.'});status='sent';
  } catch {
    // Acceptance may be ambiguous after a timeout. Review before retrying to avoid duplicate mail.
    status='uncertain';
    console.error('Haya notification needs delivery review; inspect the private outbox.');
  } finally {
    await pool.query('update haya_private.email_outbox set status=$2,gmail_id=$3,sent_at=case when $2=\'sent\' then now() else null end where id=$1',[row.id,status,result?.id||null]);
  }
  return true;
}

export function startNotifications({pool,send,origin,intervalMs=15000}) {
  const url=new URL(origin);if(url.protocol!=='https:')throw Error('Gmail notifications require an HTTPS APP_ORIGIN.');
  if(!pool)throw Error('Gmail notifications require DATABASE_URL.');
  let busy=false,stopped=false;
  async function tick(){
    if(busy||stopped)return;busy=true;
    try {
      await pool.query("update haya_private.email_outbox set status='uncertain' where status='sending' and claimed_at<now()-interval '10 minutes'");
      for(let i=0;i<10&&!stopped;i++)if(!await deliverNextNotification({pool,send,origin:url.origin}))break;
    } catch {console.error('Haya notification worker unavailable; check database migration and configuration.');}
    finally{busy=false;}
  }
  const timer=setInterval(tick,intervalMs);timer.unref();void tick();
  return ()=>{stopped=true;clearInterval(timer);};
}
