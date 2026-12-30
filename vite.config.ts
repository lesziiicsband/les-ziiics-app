import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const now = new Date();
  const buildDateFr = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(now);
  const buildTimeFr = new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  const appLastUpdated = `${buildDateFr} à ${buildTimeFr}`;

  return {
    define: {
      __APP_LAST_UPDATED__: JSON.stringify(appLastUpdated),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'inline-single-index-html',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const htmlPath = path.join(distDir, 'index.html');
          if (!fs.existsSync(htmlPath)) {
            return;
          }
          let html = fs.readFileSync(htmlPath, 'utf8');
          // Inline built stylesheets
          html = html.replace(
            /<link\s+rel="stylesheet"[^>]*href="\/assets\/([^"]+\.css)"[^>]*>/g,
            (match, fileName: string) => {
              const cssPath = path.join(distDir, 'assets', fileName);
              if (!fs.existsSync(cssPath)) return match;
              const css = fs.readFileSync(cssPath, 'utf8');
              return `<style>${css}</style>`;
            }
          );
          // Inline built module scripts (escape closing script tags and use replacer function)
          html = html.replace(
            /<script\s+type="module"[^>]*src="\/assets\/([^"]+\.js)"[^>]*><\/script>/g,
            (match, fileName: string) => {
              const jsPath = path.join(distDir, 'assets', fileName);
              if (!fs.existsSync(jsPath)) return match;
              const js = fs
                .readFileSync(jsPath, 'utf8')
                .replace(/<\/script/gi, '<\\/script');
              return `<script type="module">${js}</script>`;
            }
          );
          fs.writeFileSync(htmlPath, html, 'utf8');
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
