import { defineConfig } from 'vite';
import { resolve } from 'path';
import dts from 'vite-plugin-dts';

export default defineConfig({
  plugins: [
    dts({
      tsconfigPath: './tsconfig.json',
      include: ['src'],
      insertTypesEntry: true,
      bundleTypes: true
    })
  ],
  build: {
    lib: {
      entry: resolve(import.meta.dirname, 'src/index.ts'),
      name: 'novelaidraw',
      fileName: 'index'
    },
    rollupOptions: {
      external: [
        'elkjs',
        'elkjs/lib/elk.bundled.js',
        'langium',
        'yaml'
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
