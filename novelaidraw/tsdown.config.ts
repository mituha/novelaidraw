import { defineConfig } from 'tsdown';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  clean: true,
  minify: true,
  sourcemap: false,
  target: 'es2022',
  deps: {
    neverBundle: [
      'elkjs',
      'elkjs/lib/elk.bundled.js',
      'langium',
      'yaml'
    ]
  },
  outExtensions({ format }) {
    return {
      js: format === 'cjs' ? '.cjs' : '.js',
      dts: format === 'cjs' ? '.d.cts' : '.d.ts'
    };
  }
});
