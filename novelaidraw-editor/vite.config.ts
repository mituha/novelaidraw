import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages のサブパス公開でもそのまま動作するよう相対ベースパスを設定
export default defineConfig({
  base: './',
  plugins: [react()]
});
