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

/**
 * 新しいサンプルギャラリー（SamplePicker）経由で指定プリセットを選択する
 */
async function selectSamplePreset(page, presetId) {
  await page.locator('[data-testid="sample-picker-trigger"]').click();
  await page.locator('[data-testid="sample-picker-popover"] .sample-tab', { hasText: 'すべて' }).click();
  await page.locator(`[data-testid="sample-picker-popover"] [data-preset-id="${presetId}"]`).click();
}

async function capture() {
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    throw new Error('novelaidraw-editor/dist が見つかりません。先に "npm run build -w novelaidraw-editor" を実行してください。');
  }

  const manualImgDir = path.join(rootDir, 'docs', 'manual', 'images');
  const noteImgDir = path.join(rootDir, 'making', 'notes', 'images');

  for (const dir of [manualImgDir, noteImgDir]) {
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
    fs.copyFileSync(relationOut, path.join(noteImgDir, '01_人物相関図_プレビュー.png'));
    console.log(`Saved: ${relationOut}`);

    // 2. Webエディター全体画面（人物相関図）
    const editorRelationOut = path.join(manualImgDir, '03_Webエディター_人物相関図.png');
    await page.screenshot({ path: editorRelationOut });
    fs.copyFileSync(editorRelationOut, path.join(noteImgDir, '03_Webエディター_人物相関図.png'));
    console.log(`Saved: ${editorRelationOut}`);

    // 3. 人物相関図（light テーマ切り替え）
    await page.selectOption('#theme-select', 'light');
    const relationLightSvg = page.locator('.novelaidraw-svg.nd-theme-light');
    await relationLightSvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const relationLightOut = path.join(manualImgDir, '05_人物相関図_ライトテーマ.png');
    await relationLightSvg.screenshot({ path: relationLightOut });
    fs.copyFileSync(relationLightOut, path.join(noteImgDir, '05_人物相関図_ライトテーマ.png'));
    console.log(`Saved: ${relationLightOut}`);

    // 4. 家系図（DSL既定 sepia テーマ）への切り替え・撮影
    await page.selectOption('#theme-select', 'auto');
    await selectSamplePreset(page, 'family');
    const familySvg = page.locator('.novelaidraw-svg.nd-theme-sepia');
    await familySvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const familyOut = path.join(manualImgDir, '02_家系図_プレビュー.png');
    await familySvg.screenshot({ path: familyOut });
    fs.copyFileSync(familyOut, path.join(noteImgDir, '02_家系図_プレビュー.png'));
    console.log(`Saved: ${familyOut}`);

    // 5. Webエディター全体画面（家系図）
    const editorFamilyOut = path.join(manualImgDir, '04_Webエディター_家系図.png');
    await page.screenshot({ path: editorFamilyOut });
    fs.copyFileSync(editorFamilyOut, path.join(noteImgDir, '04_Webエディター_家系図.png'));
    console.log(`Saved: ${editorFamilyOut}`);

    // 6. 間取り図（DSL既定 sepia テーマ）への切り替え・撮影
    await page.selectOption('#theme-select', 'auto');
    await selectSamplePreset(page, 'floor');
    const floorSvg = page.locator('.novelaidraw-svg.nd-theme-sepia');
    await floorSvg.locator('.nd-floor-window').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const floorOut = path.join(manualImgDir, '06_間取り図_プレビュー.png');
    await floorSvg.screenshot({ path: floorOut });
    fs.copyFileSync(floorOut, path.join(noteImgDir, '06_間取り図_プレビュー.png'));
    console.log(`Saved: ${floorOut}`);

    // 7. Webエディター全体画面（間取り図）
    const editorFloorOut = path.join(manualImgDir, '07_Webエディター_間取り図.png');
    await page.screenshot({ path: editorFloorOut });
    fs.copyFileSync(editorFloorOut, path.join(noteImgDir, '07_Webエディター_間取り図.png'));
    console.log(`Saved: ${editorFloorOut}`);

    // 8. カクヨム式ルビ・傍点＆ルビ除去名寄せプレビュー
    const rubyDsl = `---
title: "|小説記述《ノベルスタイル》相関図"
theme: dark
---
relation

alice "|有栖川《ありすがわ》アリス" [role: "|名探偵《めいたんてい》", color: "#38bdf8"]
wanta "猫乃《ねこの》わん太" [role: "|相棒《バディ》", color: "#22c55e"]
kuro "謎《なぞ》の《《黒幕》》" [role: "黒幕", color: "#ef4444"]

alice --> "猫乃わん太" : "|信頼《しんらい》" [type: ally]
alice <--> kuro : "《《宿敵》》" [type: rival]
note for "猫乃わん太" "ルビ省略呼称で紐付け"`;

    await page.selectOption('#theme-select', 'auto');
    await selectSamplePreset(page, 'relation');
    await page.fill('.code-textarea', rubyDsl);
    const rubySvg = page.locator('.novelaidraw-svg.nd-theme-dark');
    await rubySvg.locator('.nd-bouten').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const rubyOut = path.join(manualImgDir, '08_カクヨムルビ_傍点_プレビュー.png');
    await rubySvg.screenshot({ path: rubyOut });
    fs.copyFileSync(rubyOut, path.join(noteImgDir, '08_カクヨムルビ_傍点_プレビュー.png'));
    console.log(`Saved: ${rubyOut}`);

    // 9. 文法エラー表示用 SVG（全角記号混入例）
    const errorDsl = `---
title: 勇者一行と魔王軍の相関図
theme: dark
---
relation

alice "有栖川アリス" [role: "勇者"]
bob "ボブ" [role： "魔法使い"]
alice --> bob : "信頼"`;

    await page.fill('.code-textarea', errorDsl);
    const errorSvg = page.locator('.novelaidraw-svg.nd-error-svg');
    await errorSvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const errorOut = path.join(manualImgDir, '09_文法エラー_プレビュー.png');
    await errorSvg.screenshot({ path: errorOut });
    fs.copyFileSync(errorOut, path.join(noteImgDir, '09_文法エラー_プレビュー.png'));
    console.log(`Saved: ${errorOut}`);

    // 10. Webエディター全体画面（文法エラー時）
    const editorErrorOut = path.join(manualImgDir, '10_Webエディター_文法エラー.png');
    await page.screenshot({ path: editorErrorOut });
    fs.copyFileSync(editorErrorOut, path.join(noteImgDir, '10_Webエディター_文法エラー.png'));
    console.log(`Saved: ${editorErrorOut}`);

    // 11. Phase 3 簡略記法（ID未定義・引用符省略・属性キー省略・英字定数）プレビュー
    const shorthandDsl = `---
title: 簡略記法の現場見取り図
theme: sepia
---
floor

room 書斎 [2x2] {
  window 北窓 [N, locked]
  item 丸テーブル [E, circle]
  item 燭台 [C, mark]
  person 館の主人 [C, 被害者, deceased]
  note for 館の主人 : 後頭部に打撲痕
}

room 2階廊下 [4x1] {
  person 有栖川《ありすがわ》アリス [W, 探偵]
}

2階廊下 -- 書斎 : door [N, in-left, locked, 内側から施錠]
有栖川アリス -.-> 書斎 : 扉の隙間から確認`;

    await page.fill('.code-textarea', shorthandDsl);
    const shorthandSvg = page.locator('.novelaidraw-svg.nd-theme-sepia');
    await shorthandSvg.locator('.nd-ruby').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const shorthandOut = path.join(manualImgDir, '11_簡略記法_プレビュー.png');
    await shorthandSvg.screenshot({ path: shorthandOut });
    fs.copyFileSync(shorthandOut, path.join(noteImgDir, '11_簡略記法_プレビュー.png'));
    console.log(`Saved: ${shorthandOut}`);

    // 12. Phase 4 エイリアス（別呼称）と /n 複数行テキストプレビュー
    const aliasDsl = `---
title: エイリアス定義と複数行メモの相関図
theme: dark
---
relation

group hero "勇者・探偵陣営" ["#38bdf8"] {
  alice "有栖川《ありすがわ》アリス" アリス [role: "|名探偵《めいたんてい》", color: "#38bdf8"]
  wanta "猫乃《ねこの》わん太","わん太" [role: "|相棒《バディ》", color: "#22c55e"]
}

"神崎《かんざき》レイ" レイ [捜査一課]

アリス --> わん太 : "《《強い》》/n信頼の絆" [ally]
レイ -.-> アリス : 協力要請
note for わん太 : "魚に目がない/n《《特にマグロ》》が大好物"`;

    await page.selectOption('#theme-select', 'auto');
    await page.fill('.code-textarea', aliasDsl);
    const aliasSvg = page.locator('.novelaidraw-svg.nd-theme-dark');
    await aliasSvg.locator('.nd-multiline').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const aliasOut = path.join(manualImgDir, '12_エイリアスと改行_プレビュー.png');
    await aliasSvg.screenshot({ path: aliasOut });
    fs.copyFileSync(aliasOut, path.join(noteImgDir, '12_エイリアスと改行_プレビュー.png'));
    console.log(`Saved: ${aliasOut}`);

    // 13. Phase 5 textarea Tab インデント & 常時表示チートシート動作確認＋撮影
    const textarea = page.locator('.code-textarea');
    await textarea.click();
    await textarea.fill('relation\ngroup hero {');
    await page.keyboard.press('Enter');
    await page.keyboard.type('alice');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.type('}');

    const indentTested = await textarea.inputValue();
    if (!indentTested.includes('group hero {\n  alice\n}')) {
      throw new Error(`Unexpected Tab/Enter indent result:\n${indentTested}`);
    }
    console.log('Verified: Tab / Shift+Tab / Enter auto-indent & } auto-outdent in textarea.');

    // 図種に応じたチートシート自動切り替え＆クリック挿入確認
    await selectSamplePreset(page, 'floor');
    const kindBadge = page.locator('.cheatsheet-kind-badge');
    await kindBadge.waitFor({ state: 'visible', timeout: 5000 });
    const badgeText = await kindBadge.textContent();
    if (!badgeText || !badgeText.includes('floor')) {
      throw new Error(`Expected floor cheatsheet badge, got: ${badgeText}`);
    }

    // クリック挿入確認（いったん末尾に挿入し、その後サンプルに戻して撮影）
    const beforeInsert = await textarea.inputValue();
    await textarea.evaluate((el) => {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    await page.locator('.cheatsheet-item-btn', { hasText: '動線・視線' }).click();
    const afterInsert = await textarea.inputValue();
    if (afterInsert === beforeInsert || !afterInsert.includes('アリス -.-> 書斎')) {
      throw new Error('Cheatsheet click insertion did not insert expected snippet.');
    }

    // 英字定数チップ（例: circle）の日本語ツールチップとクリック挿入、日本語チップ非表示を検証
    const circleChip = page.locator('.cheatsheet-chip', { hasText: /^circle$/ });
    await circleChip.waitFor({ state: 'visible', timeout: 5000 });
    const circleTitle = await circleChip.getAttribute('title');
    if (!circleTitle || !circleTitle.includes('円')) {
      throw new Error(`Expected Japanese tooltip on circle chip, got: ${circleTitle}`);
    }
    const jaCircleCount = await page.locator('.cheatsheet-chip', { hasText: /^円$/ }).count();
    if (jaCircleCount > 0) {
      throw new Error('Unexpected Japanese keyword chip "円" found in cheatsheet.');
    }
    await circleChip.click();
    const afterChipInsert = await textarea.inputValue();
    if (!afterChipInsert.endsWith('circle')) {
      throw new Error('Clicking circle chip did not insert "circle".');
    }
    console.log('Verified: Cheatsheet auto-switching, English keyword chips + Japanese tooltips, and click insertion.');

    // サンプル状態に戻し、間取り図での常時表示チートシート全体スクリーンショットを撮影
    await selectSamplePreset(page, 'floor');
    const floorCheatsheetSvg = page.locator('.novelaidraw-svg.nd-theme-sepia');
    await floorCheatsheetSvg.locator('.nd-floor-window').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const cheatsheetOut = path.join(manualImgDir, '13_Webエディター_文法チートシート.png');
    await page.screenshot({ path: cheatsheetOut });
    fs.copyFileSync(cheatsheetOut, path.join(noteImgDir, '13_Webエディター_文法チートシート.png'));
    console.log(`Saved: ${cheatsheetOut}`);

    // 14. 家系図（簡略・ルビ・エイリアス・複数行メモ記法）プレビュー
    const familyShorthandDsl = `---
title: 紅蓮王家 家系図（簡略・ルビ・エイリアス記法）
theme: sepia
---
family

"|アルフレッド《あるふれっど》王" 先王 [初代国王, deceased]
エリザベス王妃 王妃 [正室, deceased]
ローザ [側室]
エドワード [第一王子]
メアリー [第一王女]
リチャード [第二王子]
ソフィア [公爵令嬢]
ジョージ [王太孫]

先王 === 王妃 -> エドワード, メアリー
先王 =.= ローザ -> リチャード
エドワード === ソフィア -> ジョージ
リチャード -.-> ルーカス
note for ルーカス : "養子縁組により/n王家へ迎え入れ"`;

    await page.selectOption('#theme-select', 'auto');
    await page.fill('.code-textarea', familyShorthandDsl);
    const familyShorthandSvg = page.locator('.novelaidraw-svg.nd-theme-sepia');
    await familyShorthandSvg.locator('.nd-ruby').first().waitFor({ state: 'visible', timeout: 10000 });
    await familyShorthandSvg.locator('.nd-note').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const familyShorthandOut = path.join(manualImgDir, '14_家系図_簡略記法_プレビュー.png');
    await familyShorthandSvg.screenshot({ path: familyShorthandOut });
    fs.copyFileSync(familyShorthandOut, path.join(noteImgDir, '14_家系図_簡略記法_プレビュー.png'));
    console.log(`Saved: ${familyShorthandOut}`);

    // 15. ズーム／パン操作 ＆ PNG ダウンロード E2E 検証
    await page.selectOption('#theme-select', 'auto');
    await selectSamplePreset(page, 'relation');
    const zoomTargetSvg = page.locator('.novelaidraw-svg.nd-theme-dark');
    await zoomTargetSvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);

    const parseStageTransform = async () => {
      return await page.locator('.novelaidraw-stage').evaluate((el) => {
        const style = el.style.transform || '';
        const tMatch = style.match(/translate(?:3d)?\(\s*([-\d.e]+)px,\s*([-\d.e]+)px/);
        const dataScale = el.getAttribute('data-scale');
        const sMatch = style.match(/scale\(\s*([-\d.e]+)\s*\)/);
        return {
          x: tMatch ? Number(tMatch[1]) : 0,
          y: tMatch ? Number(tMatch[2]) : 0,
          scale: dataScale !== null ? Number(dataScale) : (sMatch ? Number(sMatch[1]) : 1)
        };
      });
    };

    const readout = page.locator('.zoom-readout');
    const zoomInBtn = page.locator('button[aria-label="拡大"]');
    const fitBtn = page.locator('.preview-zoom-controls button', { hasText: '全体表示' });
    const initialTf = await parseStageTransform();
    const initialPercent = parseInt((await readout.textContent()) || '0', 10);

    await zoomInBtn.click();
    await zoomInBtn.click();
    await page.waitForTimeout(100);

    const zoomedTf = await parseStageTransform();
    const zoomedPercent = parseInt((await readout.textContent()) || '0', 10);
    if (!(zoomedTf.scale > initialTf.scale) || !(zoomedPercent > initialPercent)) {
      throw new Error(`Expected zoom in to increase scale: initial=${initialTf.scale} (${initialPercent}%), after=${zoomedTf.scale} (${zoomedPercent}%)`);
    }

    // ドラッグパン検証
    const viewportBox = await page.locator('.novelaidraw-viewport').boundingBox();
    if (!viewportBox) {
      throw new Error('Could not find .novelaidraw-viewport bounding box.');
    }
    const cx = viewportBox.x + viewportBox.width / 2;
    const cy = viewportBox.y + viewportBox.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy + 40, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100);

    const pannedTf = await parseStageTransform();
    if (Math.abs(pannedTf.x - zoomedTf.x) < 20 || Math.abs(pannedTf.y - zoomedTf.y) < 15) {
      throw new Error(`Expected drag pan to translate stage: before=(${zoomedTf.x},${zoomedTf.y}), after=(${pannedTf.x},${pannedTf.y})`);
    }

    // ホイールズーム検証
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(100);
    const wheelTf = await parseStageTransform();
    if (!(wheelTf.scale > pannedTf.scale)) {
      throw new Error(`Expected mouse wheel up to zoom in: before=${pannedTf.scale}, after=${wheelTf.scale}`);
    }

    // 100% リセット ＆ 全体表示復帰検証
    await readout.click();
    await page.waitForTimeout(100);
    const resetText = (await readout.textContent())?.trim();
    const resetTf = await parseStageTransform();
    if (resetText !== '100%' || Math.abs(resetTf.scale - 1) > 0.01) {
      throw new Error(`Expected 100% reset, got ${resetText} (scale=${resetTf.scale})`);
    }

    await fitBtn.click();
    await page.waitForTimeout(100);
    const fittedTf = await parseStageTransform();
    if (Math.abs(fittedTf.scale - initialTf.scale) > 0.02) {
      throw new Error(`Expected fitToView to match initial fit scale ${initialTf.scale}, got ${fittedTf.scale}`);
    }
    console.log('Verified: Zoom buttons, drag pan, wheel zoom, 100% reset, and fitToView.');

    // PNG ダウンロード検証（マジックバイト・2x 解像度 IHDR）
    const svgViewBox = await zoomTargetSvg.getAttribute('viewBox');
    const vbParts = (svgViewBox || '').split(/[\s,]+/).map(Number);
    const expectedPngW = Math.round(vbParts[2] * 2);
    const expectedPngH = Math.round(vbParts[3] * 2);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.editor-toolbar button.btn', { hasText: 'PNG保存' }).click()
    ]);
    const downloadedPath = await download.path();
    if (!downloadedPath) {
      throw new Error('PNG download path was empty.');
    }
    const pngBuffer = fs.readFileSync(downloadedPath);
    const pngSignature = '89504e470d0a1a0a';
    if (pngBuffer.subarray(0, 8).toString('hex') !== pngSignature) {
      throw new Error('Downloaded file does not have a valid PNG signature.');
    }
    if (pngBuffer.length <= 5000) {
      throw new Error(`Downloaded PNG size looks too small: ${pngBuffer.length} bytes`);
    }
    const pngW = pngBuffer.readUInt32BE(16);
    const pngH = pngBuffer.readUInt32BE(20);
    if (Math.abs(pngW - expectedPngW) > 2 || Math.abs(pngH - expectedPngH) > 2) {
      throw new Error(`Unexpected PNG dimensions: got ${pngW}x${pngH}, expected ~${expectedPngW}x${expectedPngH}`);
    }
    console.log(`Verified: PNG download (${download.suggestedFilename()}, ${pngW}x${pngH}, ${pngBuffer.length} bytes).`);

    // 文法エラー時は PNG保存 ボタンが disabled になることを検証
    await page.fill('.code-textarea', errorDsl);
    await page.locator('.novelaidraw-svg.nd-error-svg').waitFor({ state: 'visible', timeout: 10000 });
    const pngBtnDisabled = await page.locator('.editor-toolbar button.btn', { hasText: 'PNG保存' }).isDisabled();
    if (!pngBtnDisabled) {
      throw new Error('Expected PNG保存 button to be disabled while syntax error is shown.');
    }
    console.log('Verified: PNG保存 button is disabled during syntax error.');

    // 15. プロット図（plot）プリセットの撮影・表示切替検証
    await page.selectOption('#theme-select', 'auto');
    await selectSamplePreset(page, 'plot');
    await page.locator('.plot-controls-bar').waitFor({ state: 'visible', timeout: 10000 });
    const plotSvg = page.locator('.novelaidraw-svg.nd-theme-dark');
    await plotSvg.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(350);

    const plotText = (await plotSvg.textContent()) || '';
    if (!plotText.includes('2026/12/04(金)')) {
      throw new Error('Expected plot SVG to contain auto-appended Japanese weekday "2026/12/04(金)".');
    }

    const plotOut = path.join(manualImgDir, '15_プロット図_プレビュー.png');
    await plotSvg.screenshot({ path: plotOut });
    fs.copyFileSync(plotOut, path.join(noteImgDir, '15_プロット図_プレビュー.png'));
    console.log(`Saved: ${plotOut}`);

    const editorPlotOut = path.join(manualImgDir, '16_Webエディター_プロット図.png');
    await page.screenshot({ path: editorPlotOut });
    fs.copyFileSync(editorPlotOut, path.join(noteImgDir, '16_Webエディター_プロット図.png'));
    console.log(`Saved: ${editorPlotOut}`);

    // 縦軸 + 場所レーン切替動作の検証
    await page.locator('.plot-controls-bar button', { hasText: '縦 (↓)' }).click();
    await page.locator('.plot-controls-bar button', { hasText: '場所' }).click();
    await page.waitForTimeout(250);
    const plotWhereText = (await plotSvg.textContent()) || '';
    if (!plotWhereText.includes('時間 / 場所')) {
      throw new Error('Expected vertical plot grouped by where to render "時間 / 場所" header.');
    }
    console.log('Verified: Plot controls bar (vertical + groupBy=where) and auto-weekday rendering.');

    // 17. プロット図（シーン図 view: scene）の撮影・配置切替（階層 / 全方位）検証
    await page.locator('.plot-controls-bar button', { hasText: '横 (→)' }).click();
    await page.locator('.plot-controls-bar button', { hasText: 'シーン図' }).click();
    await page.locator('.nd-plot-scene-card').first().waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(350);

    const sceneOut = path.join(manualImgDir, '17_プロット図_シーン図_プレビュー.png');
    await plotSvg.screenshot({ path: sceneOut });
    fs.copyFileSync(sceneOut, path.join(noteImgDir, '17_プロット図_シーン図_プレビュー.png'));
    console.log(`Saved: ${sceneOut}`);

    // 全方位 (organic) 配置切替の検証
    await page.locator('.plot-controls-bar button', { hasText: '全方位' }).click();
    await page.waitForTimeout(250);
    const sceneLinkCount = await page.locator('.nd-plot-scene-link').count();
    if (sceneLinkCount < 2) {
      throw new Error(`Expected at least 2 scene links (who + item:手紙), got ${sceneLinkCount}`);
    }
    console.log(`Verified: Scene view (layered + organic) with ${sceneLinkCount} dependency links.`);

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
