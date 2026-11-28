import { chromium } from 'playwright';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');
const distDir = path.resolve(rootDir, 'novelaidraw-editor', 'dist');

/**
 * ビルド済みの novelaidraw-editor/dist を配信する最小静的 HTTP サーバー
 */
function createStaticServer() {
  const mimeTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.json': 'application/json'
  };

  return http.createServer((req, res) => {
    const reqUrl = (req.url || '/').split('?')[0];
    const relPath = reqUrl === '/' ? 'index.html' : reqUrl.replace(/^\/+/, '');
    let filePath = path.join(distDir, relPath);

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(distDir, 'index.html');
    }

    const ext = path.extname(filePath);
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(500);
        res.end('Error loading file');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType });
      res.end(content);
    });
  });
}

/**
 * 環境で利用可能な Chromium 系ブラウザを起動する
 */
async function launchBrowser() {
  for (const channel of ['chrome', 'msedge', undefined]) {
    try {
      return await chromium.launch({
        ...(channel ? { channel } : {}),
        headless: true
      });
    } catch {
      // 次の起動手段を試行
    }
  }
  throw new Error('Playwright で利用可能な Chromium/Chrome/Edge ブラウザを起動できませんでした。');
}

async function capture() {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('novelaidraw-editor/dist が見つかりません。先に "npm run build -w novelaidraw-editor" を実行してください。');
  }

  const manualImgDir = path.join(rootDir, 'docs', 'manual', 'images');
  const note02ImgDir = path.join(rootDir, 'making', 'notes', 'images', '02');
  const note03ImgDir = path.join(rootDir, 'making', 'notes', 'images', '03');
  const note05ImgDir = path.join(rootDir, 'making', 'notes', 'images', '05');

  for (const dir of [manualImgDir, note02ImgDir, note03ImgDir, note05ImgDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const server = createStaticServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 4174;
  const url = `http://127.0.0.1:${port}/`;
  console.log(`Preview server listening on ${url}`);

  const browser = await launchBrowser();

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 760 },
      deviceScaleFactor: 2
    });
    const page = await context.newPage();

    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. 人物相関図（デフォルト dark テーマ）の待機・撮影
    const relationSvg = page.locator('.novelaidraw-svg.nd-theme-dark');
    await relationSvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const relationOut = path.join(manualImgDir, '01_人物相関図_プレビュー.png');
    await relationSvg.screenshot({ path: relationOut });
    fs.copyFileSync(relationOut, path.join(note02ImgDir, '01_人物相関図_プレビュー.png'));
    console.log(`Saved: ${relationOut}`);

    // 2. Webエディター全体画面（人物相関図）
    const editorRelationOut = path.join(manualImgDir, '03_Webエディター_人物相関図.png');
    await page.screenshot({ path: editorRelationOut });
    fs.copyFileSync(editorRelationOut, path.join(note03ImgDir, '03_Webエディター_人物相関図.png'));
    console.log(`Saved: ${editorRelationOut}`);

    // 3. 人物相関図（light テーマ切り替え）
    await page.selectOption('#theme-select', 'light');
    const relationLightSvg = page.locator('.novelaidraw-svg.nd-theme-light');
    await relationLightSvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const relationLightOut = path.join(manualImgDir, '05_人物相関図_ライトテーマ.png');
    await relationLightSvg.screenshot({ path: relationLightOut });
    console.log(`Saved: ${relationLightOut}`);

    // 4. 家系図（DSL既定 sepia テーマ）への切り替え・撮影
    await page.selectOption('#theme-select', 'auto');
    await page.locator('.editor-toolbar button.btn', { hasText: '家系図' }).click();
    const familySvg = page.locator('.novelaidraw-svg.nd-theme-sepia');
    await familySvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const familyOut = path.join(manualImgDir, '02_家系図_プレビュー.png');
    await familySvg.screenshot({ path: familyOut });
    fs.copyFileSync(familyOut, path.join(note02ImgDir, '02_家系図_プレビュー.png'));
    console.log(`Saved: ${familyOut}`);

    // 5. Webエディター全体画面（家系図）
    const editorFamilyOut = path.join(manualImgDir, '04_Webエディター_家系図.png');
    await page.screenshot({ path: editorFamilyOut });
    fs.copyFileSync(editorFamilyOut, path.join(note03ImgDir, '04_Webエディター_家系図.png'));
    console.log(`Saved: ${editorFamilyOut}`);

    // 6. 間取り図（DSL既定 sepia テーマ）への切り替え・撮影
    await page.selectOption('#theme-select', 'auto');
    await page.locator('.editor-toolbar button.btn', { hasText: '間取り図（現場）' }).click();
    const floorSvg = page.locator('.novelaidraw-svg.nd-theme-sepia');
    await floorSvg.locator('.nd-floor-window').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const floorOut = path.join(manualImgDir, '06_間取り図_プレビュー.png');
    await floorSvg.screenshot({ path: floorOut });
    fs.copyFileSync(floorOut, path.join(note05ImgDir, '06_間取り図_プレビュー.png'));
    console.log(`Saved: ${floorOut}`);

    // 7. Webエディター全体画面（間取り図）
    const editorFloorOut = path.join(manualImgDir, '07_Webエディター_間取り図.png');
    await page.screenshot({ path: editorFloorOut });
    fs.copyFileSync(editorFloorOut, path.join(note05ImgDir, '07_Webエディター_間取り図.png'));
    console.log(`Saved: ${editorFloorOut}`);

    await context.close();
  } finally {
    await browser.close();
    server.close();
  }

  console.log('Capture completed successfully!');
}

capture().catch((err) => {
  console.error('Capture failed:', err);
  process.exit(1);
});
