import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import dts from 'vite-plugin-dts';

export default defineConfig({
  plugins: [
    react(),
    dts({
      tsconfigPath: './tsconfig.json',
      include: ['src'],
      exclude: ['src/__tests__'],
      insertTypesEntry: true,
      bundleTypes: true
    })
  ],
  build: {
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      name: 'novelaidraw-react',
      fileName: 'index'
    },
    rollupOptions: {
      external: [
        'react',
        'react-dom',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'novelaidraw'
      ],
      output: [
        {
          format: 'es',
          entryFileNames: 'index.js',
          preserveModules: false
        },
        {
          format: 'cjs',
          entryFileNames: 'index.cjs',
          preserveModules: false
        }
      ]
    },
    minify: true
  }
});
