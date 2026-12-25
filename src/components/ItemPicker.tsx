import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../editor/gameStore';
import { ALL_ITEMS } from '../domain/registry';
import type { ItemDef } from '../domain/types';
import { ItemGlyph } from './ItemGlyph';

function itemMatches(item: ItemDef, query: string): boolean {
  if (!query.trim()) return true;
  const needle = query.trim().toLowerCase();
  return (item.name + ' ' + item.id).toLowerCase().includes(needle);
}

export function ItemPicker() {
  const picker = useGameStore((state) => state.picker);
  const building = useGameStore((state) =>
    state.picker?.kind === 'storage' && state.gameState
      ? state.gameState.buildingNodes[state.picker.buildingId]
      : undefined,
  );
  const requestStorageItemChange = useGameStore((state) => state.requestStorageItemChange);
  const closePicker = useGameStore((state) => state.closePicker);
  const [search, setSearch] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const buildingId = picker?.buildingId;

  useEffect(() => {
    setSearch('');
  }, [buildingId, picker?.kind]);

  useEffect(() => {
    if (picker?.kind !== 'storage') return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [picker?.kind, buildingId]);

  const items = useMemo(() => ALL_ITEMS.filter((item) => itemMatches(item, search)), [search]);

  if (picker?.kind !== 'storage' || !building || building.definitionId !== 'storage') return null;

  return (
    <div className="picker item-picker" role="dialog" aria-label="选择仓储物料">
      <div className="picker__head">
        <div>
          <strong>选择仓储物料</strong>
          <small>仓库仅存储单一类型；切换会丢弃现有库存并移除不兼容连线</small>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭物料选择"
          title="关闭（Esc）"
          onClick={closePicker}
        >
          ×
        </button>
      </div>
      <div className="search-box">
        <span className="search-box__icon" aria-hidden="true">
          ⌕
        </span>
        <input
          ref={inputRef}
          type="search"
          value={search}
          placeholder="搜索矿石或产物"
          aria-label="搜索物料"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              closePicker();
            }
          }}
        />
        {search ? (
          <button
            type="button"
            className="search-box__clear"
            aria-label="清空搜索"
            title="清空搜索"
            onClick={() => {
              setSearch('');
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        ) : null}
      </div>
      {items.length === 0 ? (
        <div className="picker__empty">
          <strong>没有匹配的物料</strong>
          <span>尝试输入矿石或产物的中文名称或 ID。</span>
        </div>
      ) : (
        <div className="item-grid">
          {items.map((item) => {
            const selected = building.selectedItemId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={'item-card' + (selected ? ' is-selected' : '')}
                onClick={() => requestStorageItemChange(building.id, item.id)}
                aria-pressed={selected}
                title={item.name + '（' + item.id + '）'}
              >
                <ItemGlyph itemId={item.id} size={28} />
                <span className="item-card__name">{item.name}</span>
                <span className="item-card__kind">{item.kind === 'ore' ? '矿产' : '产物'}</span>
                {selected ? (
                  <span className="item-card__check" aria-label="当前物料">
                    ✓
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
      <div className="picker__foot">
        <span>
          显示 {items.length} / {ALL_ITEMS.length} 项
        </span>
        <span>Esc 关闭</span>
      </div>
    </div>
  );
}
