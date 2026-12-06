import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({ plugins: [react()], build: {rollupOptions:{output:{manualChunks:{react:['react','react-dom'],supabase:['@supabase/supabase-js']}}}}, server: { port: 5173, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3001', '/architecture':'http://127.0.0.1:3001', '/compare':'http://127.0.0.1:3001', '/evidence':'http://127.0.0.1:3001' } } });
