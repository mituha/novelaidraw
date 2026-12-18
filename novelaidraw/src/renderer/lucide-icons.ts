import {
  Anchor,
  Bed,
  BookOpen,
  Briefcase,
  Building,
  Building2,
  Camera,
  Car,
  Castle,
  Church,
  CircleDot,
  CircleHelp,
  Coffee,
  Compass,
  Cross,
  Crown,
  Droplets,
  Eye,
  Factory,
  Flag,
  Flame,
  Flower2,
  Footprints,
  Gem,
  GraduationCap,
  Heart,
  Hospital,
  House,
  Key,
  Landmark,
  Library,
  Lock,
  MapPin,
  Milestone,
  Mountain,
  MountainSnow,
  Plane,
  RadioTower,
  Route,
  Scale,
  School,
  Scroll,
  Shield,
  Ship,
  ShoppingBag,
  Signpost,
  Siren,
  Skull,
  Snowflake,
  Sparkles,
  Star,
  Store,
  Sun,
  Swords,
  Tent,
  TrainFront,
  TreeDeciduous,
  TreePine,
  Trees,
  TriangleAlert,
  Utensils,
  Warehouse,
  Waves,
  Waypoints,
  type IconNode
} from 'lucide';
import { escapeXml } from './themes';

/**
 * 厳選された Lucide アイコンマップ（named import によりツリーシェイキング対象）
 * 将来的に間取り図（floor）等からも共通利用できるよう図種非依存モジュールとして定義
 */
export const CURATED_LUCIDE_ICONS: Record<string, IconNode> = {
  // 1. 拠点・居住地
  MapPin,
  Crown,
  Castle,
  Building,
  Building2,
  House,
  Tent,
  Warehouse,
  Landmark,
  // 2. 自然・地形
  Mountain,
  MountainSnow,
  Trees,
  TreePine,
  TreeDeciduous,
  Waves,
  Droplets,
  Flame,
  Sun,
  Snowflake,
  Flower2,
  // 3. ファンタジー・歴史・宗教
  GraduationCap,
  BookOpen,
  Library,
  Church,
  Sparkles,
  Swords,
  Shield,
  Skull,
  Key,
  Lock,
  Gem,
  Scroll,
  // 4. 交通・港・中継
  Anchor,
  Ship,
  TrainFront,
  Plane,
  Car,
  Footprints,
  Signpost,
  Milestone,
  Route,
  Waypoints,
  Compass,
  // 5. 現代・ミステリー施設
  Hospital,
  Cross,
  School,
  Store,
  ShoppingBag,
  Coffee,
  Utensils,
  Bed,
  Briefcase,
  Scale,
  Siren,
  Camera,
  Factory,
  RadioTower,
  // 6. 汎用マーカー
  Flag,
  Star,
  CircleDot,
  TriangleAlert,
  Eye,
  Heart,
  CircleHelp
};

/** 旧 Lucide 名・略称・日本語エイリアス → 正規 PascalCase 名 */
const LUCIDE_ICON_ALIASES: Record<string, string> = {
  // 旧名・互換名
  home: 'House',
  alerttriangle: 'TriangleAlert',
  helpcircle: 'CircleHelp',
  train: 'TrainFront',
  tree: 'TreePine',
  forest: 'Trees',
  water: 'Waves',
  fire: 'Flame',
  sword: 'Swords',
  magic: 'Sparkles',
  port: 'Anchor',
  harbor: 'Anchor',
  city: 'Building2',
  town: 'Building',
  village: 'House',
  capital: 'Crown',
  dungeon: 'Castle',
  shrine: 'Church',
  temple: 'Church',
  station: 'TrainFront',
  airport: 'Plane',
  inn: 'Bed',
  hotel: 'Bed',
  tavern: 'Utensils',
  cafe: 'Coffee',
  police: 'Siren',
  danger: 'TriangleAlert',
  // 日本語エイリアス
  'ピン': 'MapPin',
  '王冠': 'Crown',
  '首都': 'Crown',
  '王都': 'Crown',
  '城': 'Castle',
  '砦': 'Castle',
  'ダンジョン': 'Castle',
  '都市': 'Building2',
  '街': 'Building',
  '村': 'House',
  '家': 'House',
  '野営地': 'Tent',
  'キャンプ': 'Tent',
  '倉庫': 'Warehouse',
  '遺跡': 'Landmark',
  '名所': 'Landmark',
  '山': 'Mountain',
  '雪山': 'MountainSnow',
  '森': 'Trees',
  '林': 'TreePine',
  '木': 'TreeDeciduous',
  '海': 'Waves',
  '湖': 'Waves',
  '泉': 'Droplets',
  '火山': 'Flame',
  '砂漠': 'Sun',
  '雪原': 'Snowflake',
  '花畑': 'Flower2',
  '学園': 'GraduationCap',
  '大学': 'GraduationCap',
  '図書館': 'Library',
  '教会': 'Church',
  '祠': 'Church',
  '神社': 'Church',
  '聖地': 'Sparkles',
  '魔法': 'Sparkles',
  '戦場': 'Swords',
  '盾': 'Shield',
  '魔境': 'Skull',
  '墓地': 'Skull',
  '鍵': 'Key',
  '関所': 'Lock',
  '封印': 'Lock',
  '鉱山': 'Gem',
  'ギルド': 'Scroll',
  '港': 'Anchor',
  '船': 'Ship',
  '駅': 'TrainFront',
  '空港': 'Plane',
  '宿場': 'Signpost',
  '病院': 'Hospital',
  '学校': 'School',
  '市場': 'Store',
  '喫茶': 'Coffee',
  '酒場': 'Utensils',
  '宿': 'Bed',
  'ホテル': 'Bed',
  '会社': 'Briefcase',
  '警察': 'Siren',
  '工場': 'Factory',
  '塔': 'RadioTower',
  '旗': 'Flag',
  '星': 'Star',
  '危険': 'TriangleAlert',
  '注意': 'TriangleAlert',
  '謎': 'CircleHelp'
};

/** 小文字正規化インデックス（"mappin" -> "MapPin"） */
const LOWER_TO_CANONICAL = new Map<string, string>(
  Object.keys(CURATED_LUCIDE_ICONS).map((k) => [k.toLowerCase(), k])
);

/**
 * 任意の表記（PascalCase / kebab-case / snake_case / 日本語エイリアス）から
 * 収録済み Lucide アイコンの正規名と IconNode を解決する。
 * 省略時・default・未収録名は MapPin へフォールバックする。
 */
export function resolveLucideIcon(rawName?: string): { name: string; node: IconNode } {
  if (!rawName) return { name: 'MapPin', node: MapPin };
  const trimmed = rawName.trim();
  if (!trimmed || trimmed.toLowerCase() === 'default') {
    return { name: 'MapPin', node: MapPin };
  }

  // 1. 完全一致（PascalCase）
  if (CURATED_LUCIDE_ICONS[trimmed]) {
    return { name: trimmed, node: CURATED_LUCIDE_ICONS[trimmed] };
  }

  // 2. 日本語・直接エイリアス一致
  const directAlias = LUCIDE_ICON_ALIASES[trimmed] ?? LUCIDE_ICON_ALIASES[trimmed.toLowerCase()];
  if (directAlias && CURATED_LUCIDE_ICONS[directAlias]) {
    return { name: directAlias, node: CURATED_LUCIDE_ICONS[directAlias] };
  }

  // 3. kebab-case / snake_case / スペース区切りを連結小文字化して照合
  const compactLower = trimmed.replace(/[-_\s]+/g, '').toLowerCase();
  const aliasFromCompact = LUCIDE_ICON_ALIASES[compactLower];
  if (aliasFromCompact && CURATED_LUCIDE_ICONS[aliasFromCompact]) {
    return { name: aliasFromCompact, node: CURATED_LUCIDE_ICONS[aliasFromCompact] };
  }
  const canonical = LOWER_TO_CANONICAL.get(compactLower);
  if (canonical && CURATED_LUCIDE_ICONS[canonical]) {
    return { name: canonical, node: CURATED_LUCIDE_ICONS[canonical] };
  }

  return { name: 'MapPin', node: MapPin };
}

/**
 * Lucide アイコンを静的 SVG `<g>` 文字列として描画する（24x24 viewBox 基準）
 */
export function renderLucideIconSvg(
  rawName: string | undefined,
  opts: {
    cx: number;
    cy: number;
    size: number;
    stroke: string;
    strokeWidth?: number;
    opacity?: number;
  }
): string {
  const { node } = resolveLucideIcon(rawName);
  const scale = opts.size / 24;
  const tx = opts.cx - opts.size / 2;
  const ty = opts.cy - opts.size / 2;
  const sw = opts.strokeWidth ?? 2;
  const opAttr = opts.opacity !== undefined ? ` opacity="${opts.opacity}"` : '';

  const inner = node
    .map(([tag, attrs]) => {
      const attrStr = Object.entries(attrs)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => `${k}="${escapeXml(String(v))}"`)
        .join(' ');
      return `<${tag} ${attrStr} />`;
    })
    .join('');

  return `<g transform="translate(${tx.toFixed(1)}, ${ty.toFixed(1)}) scale(${scale.toFixed(4)})" fill="none" stroke="${escapeXml(opts.stroke)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${opAttr}>${inner}</g>`;
}

/**
 * 収録済みの Lucide アイコン正規名一覧（インテリセンス・テスト用）
 */
export const CURATED_LUCIDE_ICON_NAMES: readonly string[] = Object.keys(CURATED_LUCIDE_ICONS);
