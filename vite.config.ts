import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { createRequire } from 'node:module';
import { getLucideIconGroup } from './src/utils/lucideNames';

function lucideGroupsPlugin() {
  const require = createRequire(import.meta.url);
  const groups = new Map<string, string[]>();
  for (const [name, value] of Object.entries(require('lucide-react'))) {
    if (name === 'Icon' || !/^[A-Z][A-Za-z0-9]*$/.test(name) || !value || typeof value !== 'object' || !('$$typeof' in value)) continue;
    const group = getLucideIconGroup(name);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group)!.push(name);
  }

  const prefix = 'virtual:lucide-icons-';
  return {
    name: 'lucide-icon-groups',
    resolveId(id: string) {
      if (id.startsWith(prefix)) return `\0${id}`;
    },
    load(id: string) {
      if (id === `\0${prefix}loaders`) {
        return `export default { ${Array.from(groups.keys(), group => `${JSON.stringify(group)}: () => import(${JSON.stringify(prefix + group)})`).join(', ')} };`;
      }
      if (id.startsWith(`\0${prefix}`)) {
        const names = groups.get(id.slice(prefix.length + 1));
        if (names) return `export { ${names.join(', ')} } from 'lucide-react';`;
      }
    }
  };
}

export default defineConfig(() => {
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [react(), tailwindcss(), lucideGroupsPlugin()],
    define: {
      '__APP_VERSION__': JSON.stringify(process.env.npm_package_version)
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      }
    },
    worker: { format: 'es' },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('/node_modules/react/') || id.includes('/node_modules/react-dom/') || id.includes('/node_modules/scheduler/')) {
              return 'vendor-react';
            }
            if (id.includes('/node_modules/@dnd-kit/')) {
              return 'vendor-dnd';
            }
          }
        }
      },
      // Increase chunk size warning limit to reduce warnings
      chunkSizeWarningLimit: 1000
    }
  };
});
