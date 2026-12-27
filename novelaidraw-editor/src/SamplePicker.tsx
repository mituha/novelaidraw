import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiagramKind } from 'novelaidraw';
import {
  DIAGRAM_CATEGORY_MAP,
  DIAGRAM_CATEGORY_META,
  SAMPLE_PRESETS,
  type SamplePreset
} from './samples';

interface SamplePickerProps {
  activePresetId: string;
  onSelect: (preset: SamplePreset) => void;
}

export function SamplePicker({ activePresetId, onSelect }: SamplePickerProps) {
  const [open, setOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<'all' | DiagramKind>('all');
  const rootRef = useRef<HTMLDivElement | null>(null);

  const activePreset = useMemo(
    () => SAMPLE_PRESETS.find((p) => p.id === activePresetId) ?? SAMPLE_PRESETS[0],
    [activePresetId]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<DiagramKind, number> = {
      relation: 0,
      family: 0,
      floor: 0,
      plot: 0,
      map: 0,
      panel: 0,
      radar: 0
    };
    for (const preset of SAMPLE_PRESETS) {
      counts[preset.category] += 1;
    }
    return counts;
  }, []);

  const visiblePresets = useMemo(() => {
    if (selectedCategory === 'all') return SAMPLE_PRESETS;
    return SAMPLE_PRESETS.filter((p) => p.category === selectedCategory);
  }, [selectedCategory]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setSelectedCategory(activePreset.category);
      }
      return next;
    });
  };

  const handlePick = (preset: SamplePreset) => {
    onSelect(preset);
    setOpen(false);
  };

  const activeCategoryMeta = DIAGRAM_CATEGORY_MAP[activePreset.category];

  return (
    <div className="sample-picker" ref={rootRef}>
      <button
        type="button"
        className={`btn sample-picker-trigger${open ? ' active' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="sample-picker-trigger"
        onClick={handleToggle}
      >
        <span className="sample-picker-category-pill">{activeCategoryMeta.shortLabel}</span>
        <span className="sample-picker-current-label">{activePreset.label}</span>
        <span className="sample-picker-caret" aria-hidden="true">
          {open ? '▴' : '▾'}
        </span>
      </button>

      {open && (
        <div
          className="sample-picker-popover"
          role="dialog"
          aria-label="サンプルギャラリー"
          data-testid="sample-picker-popover"
        >
          <div className="sample-picker-tabs" role="tablist" aria-label="図種フィルタ">
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'all'}
              className={`sample-tab${selectedCategory === 'all' ? ' active' : ''}`}
              onClick={() => setSelectedCategory('all')}
            >
              すべて
              <span className="sample-tab-count">{SAMPLE_PRESETS.length}</span>
            </button>
            {DIAGRAM_CATEGORY_META.map((cat) => (
              <button
                key={cat.kind}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat.kind}
                className={`sample-tab${selectedCategory === cat.kind ? ' active' : ''}`}
                data-category-tab={cat.kind}
                onClick={() => setSelectedCategory(cat.kind)}
              >
                {cat.shortLabel}
                <span className="sample-tab-count">{categoryCounts[cat.kind]}</span>
              </button>
            ))}
          </div>

          <div className="sample-picker-grid">
            {visiblePresets.map((preset) => {
              const catMeta = DIAGRAM_CATEGORY_MAP[preset.category];
              const isSelected = preset.id === activePresetId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`sample-card${isSelected ? ' active' : ''}`}
                  data-preset-id={preset.id}
                  onClick={() => handlePick(preset)}
                >
                  <div className="sample-card-header">
                    <span className="sample-card-category">{catMeta.label}</span>
                    {isSelected && <span className="sample-card-current">選択中</span>}
                  </div>
                  <div className="sample-card-title">{preset.label}</div>
                  <div className="sample-card-desc">{preset.description}</div>
                  <div className="sample-card-tags">
                    {preset.tags.map((tag) => (
                      <span key={tag} className="sample-card-tag">
                        {tag}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
