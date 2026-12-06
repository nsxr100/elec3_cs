# Deployment deliberately deferred

No live URL has been created. Create/configure Supabase, apply schema.sql followed by numbered migrations, configure the local .env fields, run cloud seed only on a dedicated test project, verify Auth/RLS using multiple roles, and then choose a host. Test the primary workflow and external API from the live URL. Place that URL in the README, GitHub About and sign-up sheet Remarks. Never label simulated features Live.

Use npm start as the start command, set HOST=0.0.0.0, DATA_MODE=supabase and PORT from the host. Set DATABASE_URL only on the server for verified test-payment settlement; never pass it to Vite or the browser. A public HTTPS callback URL is needed for Xendit.