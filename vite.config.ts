import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const supabaseUrl = loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL?.trim() ?? '';
  let supabaseOrigin = '';
  try {
    if (supabaseUrl && !supabaseUrl.includes('your-project-id')) supabaseOrigin = new URL(supabaseUrl).origin;
  } catch {
    // Leave the tag out when the URL is not configured.
  }

  return {
    plugins: [
      react(),
      {
        name: 'preconnect-supabase',
        // Open the API connection while the scripts are still downloading.
        transformIndexHtml: () =>
          supabaseOrigin
            ? [{ tag: 'link', attrs: { rel: 'preconnect', href: supabaseOrigin, crossorigin: '' }, injectTo: 'head-prepend' }]
            : [],
      },
    ],
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            // Without this, icons shared by lazy screens are emitted as one tiny request each.
            if (/\/node_modules\/(react|react-dom|scheduler|lucide-react|framer-motion|motion-dom|motion-utils|@supabase)\//.test(id)) {
              return 'vendor';
            }
          },
        },
      },
    },
  };
});
