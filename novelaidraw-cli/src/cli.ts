#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  render,
  type DiagramDirection,
  type DiagramKind,
  type DiagramTheme,
  type PlotGroupBy,
  type PlotOrderMode,
  type PlotViewMode,
  type RelationLayoutMode
} from 'novelaidraw';

interface CliArgs {
  inputPath?: string;
  outputPath?: string;
  type?: DiagramKind;
  theme?: DiagramTheme;
  direction?: DiagramDirection;
  layout?: RelationLayoutMode;
  view?: PlotViewMode;
  groupBy?: PlotGroupBy;
  order?: PlotOrderMode;
  help: boolean;
}

function printHelp(): void {
  process.stdout.write(`novelaidraw-cli: 小説向け人物相関図・家系図・間取り図・プロット図・簡易地図・パネル図・レーダーチャート SVG 生成ツール

使い方:
  novelaidraw <input.ndraw> [オプション]
  cat diagram.ndraw | novelaidraw - > out.svg

オプション:
  -o, --out <file>         出力SVGファイルパス (省略時は標準出力へ出力)
      --type <kind>        図種上書き (relation | family | floor | plot | map | panel | radar)
  -t, --theme <theme>      テーマ上書き (light | dark | sepia)
  -l, --layout <mode>      相関図レイアウト上書き (organic | layered)
  -d, --direction <dir>    展開方向・時間軸向き上書き (DOWN | RIGHT | UP | LEFT)
      --view <mode>        プロット図表示モード上書き (swimlane | scene)
      --group-by <key>     プロット図レーン分類軸上書き (who | where | thread | flag)
      --order <mode>       プロット図並び順上書き (time | appearance)
  -h, --help               このヘルプを表示
`);
}

function parseArgs(argv: string[]): CliArgs {
  const result: CliArgs = { help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      result.help = true;
    } else if (arg === '-o' || arg === '--out') {
      result.outputPath = argv[++i];
    } else if (arg === '--type') {
      result.type = argv[++i] as DiagramKind;
    } else if (arg === '-t' || arg === '--theme') {
      result.theme = argv[++i] as DiagramTheme;
    } else if (arg === '-l' || arg === '--layout') {
      result.layout = argv[++i] as RelationLayoutMode;
    } else if (arg === '-d' || arg === '--direction') {
      result.direction = argv[++i] as DiagramDirection;
    } else if (arg === '--view') {
      result.view = argv[++i] as PlotViewMode;
    } else if (arg === '--group-by') {
      result.groupBy = argv[++i] as PlotGroupBy;
    } else if (arg === '--order') {
      result.order = argv[++i] as PlotOrderMode;
    } else if (!result.inputPath) {
      result.inputPath = arg;
    }
  }
  return result;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.inputPath) {
    printHelp();
    process.exit(args.help ? 0 : 1);
  }

  const inputText = args.inputPath === '-'
    ? await readStdin()
    : await readFile(resolve(args.inputPath), 'utf8');

  const svg = await render(inputText, {
    type: args.type,
    theme: args.theme,
    direction: args.direction,
    layout: args.layout,
    view: args.view,
    groupBy: args.groupBy,
    order: args.order
  });

  if (args.outputPath) {
    await writeFile(resolve(args.outputPath), svg, 'utf8');
  } else {
    process.stdout.write(svg + '\n');
  }
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`Error: ${message}\n`);
  process.exit(1);
});
