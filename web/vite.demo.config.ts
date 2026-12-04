import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// The GitHub Pages demo: the real web app, built with VITE_QUEUEUP_DEMO so every API call is answered
// from in-memory sample data (src/demo) instead of a server. Served from https://<owner>.github.io/QueueUp/.
const BASE = '/QueueUp/';

// getBasePath() reads the <base href> the server normally injects; Pages has no server, so bake it in.
const baseHref: Plugin = {
  name: 'demo-base-href',
  transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <base href="${BASE}" />`),
};

export default defineConfig({
  plugins: [react(), baseHref],
  base: BASE,
  define: { 'import.meta.env.VITE_QUEUEUP_DEMO': JSON.stringify('true') },
  build: { outDir: 'dist-demo', emptyOutDir: true },
});
