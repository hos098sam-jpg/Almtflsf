import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
        recharts: path.resolve(__dirname, './src/utils/rechartsShim.tsx'),
      },
    },
    build: {
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('react-dom') || /[/\\]node_modules[/\\]react[/\\]/.test(id)) return 'react-vendor';
            if (id.includes('@supabase')) return 'supabase';
            if (id.includes('agora-rtc-sdk-ng')) return 'agora';
            if (id.includes('pdfjs-dist')) return 'pdfjs';
            if (id.includes('hls.js')) return 'hls';
            if (id.includes('lucide-react')) return 'lucide';
            if (id.includes('crypto-js')) return 'crypto';
            if (id.includes('react-markdown') || id.includes('remark-') || id.includes('rehype-')) return 'markdown';
            if (id.includes('konva')) return 'konva';
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true as const,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
