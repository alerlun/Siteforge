import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 5173 },
  // Vitest runs the browser-side tests only; the Edge Functions' tests run under Deno
  // (deno test supabase/functions/...).
  test: { include: ['src/**/*.test.{js,jsx}'] },
});
