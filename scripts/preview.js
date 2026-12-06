// Isolated visual-QA fixture. Never touches data/demo.json or Supabase.
import {createApp} from '../server/app.js';
import {LocalStore} from '../server/store.js';
import {seedPresentation} from './seed-local.js';
const store=new LocalStore();await seedPresentation(store);
createApp({store}).listen(3002,'127.0.0.1',()=>console.log('Isolated Haya QA: http://127.0.0.1:3002'));
