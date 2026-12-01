import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import pkg from './package.json';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // Porta de HMR própria (a 24678 é do portal do cliente e a 24679 de outro app),
      // para que os projetos possam rodar ao mesmo tempo.
      hmr: process.env.DISABLE_HMR === 'true' ? false : { port: 24691 },
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
