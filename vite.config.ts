import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(import.meta.dirname, 'client'),
  // JSX goes through client/src/jsx, so an address in it also works inside Home Assistant (client/src/base.ts).
  plugins: [react({ jsxImportSource: '#jsx' })],
  experimental: {
    // The page names its files from the root, and the server puts the base in front when there is one. A script or a
    // stylesheet names the next file beside itself, so it finds it wherever the page is shown.
    renderBuiltUrl: (_file, { hostType }) => (hostType === 'html' ? undefined : { relative: true }),
  },
  build: {
    outDir: resolve(import.meta.dirname, 'client', 'dist'),
    emptyOutDir: true,
    // Everything the family needs must be servable from the LAN box itself.
    // No CDN, no remote font, no external asset — the app has to work with the
    // internet unplugged.
    assetsInlineLimit: 4096,
  },
});
