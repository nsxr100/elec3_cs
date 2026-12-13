// Events invalidate the view; authorized API responses remain the source of truth.
export function watchRealtime(client, userId, refresh, report = () => {}, target = globalThis.window) {
  let stopped = false, timer, running = false, again = false;
  async function run() {
    timer = undefined;
    if (stopped) return;
    if (running) { again = true; return; }
    running = true;
    try { await refresh(); } catch { report('Updates interrupted. Reconnecting…'); }
    finally { running = false; if (again && !stopped) { again = false; schedule(); } }
  }
  function schedule() { if (!stopped && !timer) timer = setTimeout(run, 250); }
  const channel = client.channel(`haya-updates-${userId || 'visitor'}`)
    .on('postgres_changes', {event:'*', schema:'public', table:'listings'}, schedule);
  if (userId) {
    // Do not subscribe to private DELETE payloads: Postgres Changes cannot apply
    // RLS to deleted rows. Private removals are reconciled on focus/periodically.
    for (const table of ['profiles','favorites','inquiries','inquiry_messages','leases','charges','payments','deposit_entries']) {
      for (const event of ['INSERT','UPDATE']) {
        channel.on('postgres_changes', {event, schema:'public', table}, schedule);
      }
    }
  }
  channel.subscribe(status => {
    if (stopped) return;
    report(status === 'SUBSCRIBED' ? '' : 'Updates interrupted. Reconnecting…');
    if (status === 'SUBSCRIBED') schedule(); // Catch changes missed while offline.
  });
  const onVisible = () => { if (target?.document?.visibilityState !== 'hidden') schedule(); };
  target?.addEventListener('focus', onVisible);
  target?.addEventListener('online', onVisible);
  target?.document?.addEventListener('visibilitychange', onVisible);
  const fallback = setInterval(onVisible, 60000);
  return () => {
    stopped = true; clearTimeout(timer); clearInterval(fallback);
    target?.removeEventListener('focus', onVisible);
    target?.removeEventListener('online', onVisible);
    target?.document?.removeEventListener('visibilitychange', onVisible);
    void client.removeChannel(channel);
  };
}
