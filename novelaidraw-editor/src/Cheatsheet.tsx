import { SYNTAX_CHEATSHEET, type DiagramKind } from 'novelaidraw';

export interface CheatsheetProps {
  diagramKind: DiagramKind;
  onInsert: (snippet: string) => void;
}

const KIND_LABELS: Record<DiagramKind, string> = {
  relation: '人物相関図 (relation)',
  family: '家系図 (family)',
  floor: '間取り図 (floor)',
  plot: 'プロット図 (plot)',
  map: '簡易地図 (map)',
  panel: '均一パネル図 (panel)',
  radar: 'レーダーチャート (radar)'
};

export function Cheatsheet({ diagramKind, onInsert }: CheatsheetProps) {
  const commonSection = SYNTAX_CHEATSHEET.find((s) => s.kind === 'common');
  const activeSection = SYNTAX_CHEATSHEET.find((s) => s.kind === diagramKind);
  const visibleSections = [activeSection, commonSection].filter(
    (s): s is NonNullable<typeof s> => Boolean(s)
  );

  return (
    <aside className="cheatsheet-panel" aria-label="文法チートシート">
      <div className="cheatsheet-header">
        <div className="cheatsheet-title-group">
          <span className="cheatsheet-title">文法チートシート</span>
          <span className="cheatsheet-kind-badge">{KIND_LABELS[diagramKind]}</span>
        </div>
        <span className="cheatsheet-shortcut-hint">
          クリックで挿入 ｜ Tab: 字下げ / Shift+Tab: 戻す / Esc→Tab: 移動
        </span>
      </div>

      <div className="cheatsheet-body">
        {visibleSections.map((section) => (
          <div key={section.kind} className="cheatsheet-section" data-kind={section.kind}>
            <div className="cheatsheet-section-title">{section.title}</div>

            <div className="cheatsheet-items">
              {section.items.map((item) => (
                <button
                  key={`${section.kind}:${item.label}`}
                  type="button"
                  className="cheatsheet-item-btn"
                  title={`クリックで挿入: ${item.description}`}
                  onClick={() => onInsert(item.snippet)}
                >
                  <span className="cheatsheet-item-label">{item.label}</span>
                  <code className="cheatsheet-item-code">{item.snippet.replace(/\n/g, ' ↵ ')}</code>
                  <span className="cheatsheet-item-desc">{item.description}</span>
                </button>
              ))}
            </div>

            {section.keywords && section.keywords.length > 0 && (
              <div className="cheatsheet-keywords">
                {section.keywords.map((group) => (
                  <div key={`${section.kind}:${group.title}`} className="cheatsheet-kw-group">
                    <span className="cheatsheet-kw-title">{group.title}:</span>
                    <div className="cheatsheet-kw-chips">
                      {group.entries.map((entry) => (
                        <button
                          key={`${section.kind}:${group.title}:${entry.value}`}
                          type="button"
                          className="cheatsheet-chip"
                          title={`${entry.description}（クリックで「${entry.value}」を挿入）`}
                          onClick={() => onInsert(entry.value)}
                        >
                          {entry.value}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </aside>
  );
}
