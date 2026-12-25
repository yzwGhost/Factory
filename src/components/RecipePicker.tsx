import { useEffect, useMemo, useRef, useState } from 'react';
import { useGameStore } from '../editor/gameStore';
import {
  getBuildingDef,
  getRecipesForBuilding,
  itemName,
} from '../domain/registry';
import type { RecipeDef } from '../domain/types';
import { Check, Search, X } from 'lucide-react';
import { ItemGlyph } from './ItemGlyph';
import { Icon } from './Icon';

function recipeMatches(recipe: RecipeDef, query: string): boolean {
  if (!query) return true;
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    recipe.name,
    recipe.id,
    ...recipe.inputs.map((input) => itemName(input.itemId)),
    ...recipe.outputs.map((output) => itemName(output.itemId)),
  ]
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

export function RecipePicker() {
  const picker = useGameStore((state) => state.picker);
  const building = useGameStore((state) =>
    state.picker?.kind === 'recipe' && state.gameState
      ? state.gameState.buildingNodes[state.picker.buildingId]
      : undefined,
  );
  const requestRecipeChange = useGameStore((state) => state.requestRecipeChange);
  const closePicker = useGameStore((state) => state.closePicker);
  const [search, setSearch] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const buildingId = picker?.buildingId;
  useEffect(() => {
    setSearch('');
  }, [buildingId, picker?.kind]);

  useEffect(() => {
    if (picker?.kind !== 'recipe') return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [picker?.kind, buildingId]);

  const recipes = useMemo(() => {
    if (!building) return [];
    const def = getBuildingDef(building.definitionId);
    return def.recipeBuildingType ? getRecipesForBuilding(def.recipeBuildingType) : [];
  }, [building]);

  if (picker?.kind !== 'recipe' || !building) return null;
  const def = getBuildingDef(building.definitionId);
  if (!def.recipeBuildingType) return null;
  const filtered = recipes.filter((recipe) => recipeMatches(recipe, search));

  return (
    <div className="picker recipe-picker" role="dialog" aria-label="选择配方">
      <div className="picker__head">
        <div>
          <strong>选择{def.name}配方</strong>
          <small>
            {def.name} · {recipes.length} 种可用
          </small>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭配方选择"
          title="关闭（Esc）"
          onClick={closePicker}
        >
          <Icon icon={X} size={16} />
        </button>
      </div>
      <div className="search-box">
        <span className="search-box__icon" aria-hidden="true">
          <Icon icon={Search} size={15} />
        </span>
        <input
          ref={inputRef}
          type="search"
          value={search}
          placeholder="搜索配方或原料"
          aria-label="搜索配方"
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
            <Icon icon={X} size={13} />
          </button>
        ) : null}
      </div>
      {filtered.length === 0 ? (
        <div className="picker__empty">
          <strong>没有匹配的配方</strong>
          <span>尝试输入配方名或原料名，例如“铁板”或“铁矿”。</span>
        </div>
      ) : (
        <div className="recipe-grid">
          {filtered.map((recipe) => {
            const selected = building.recipeId === recipe.id;
            return (
              <button
                key={recipe.id}
                type="button"
                className={'recipe-card' + (selected ? ' is-selected' : '')}
                onClick={() => requestRecipeChange(building.id, recipe.id)}
                aria-pressed={selected}
                title={
                  recipe.name +
                  '：输入 ' +
                  recipe.inputs.map((input) => itemName(input.itemId) + '×' + input.qty).join('、') +
                  '；' +
                  recipe.durationTicks +
                  ' 秒/批'
                }
              >
                <span className="recipe-card__title">
                  <strong>{recipe.name}</strong>
                  {selected ? (
                    <span className="recipe-card__check" aria-label="当前配方">
                      <Icon icon={Check} size={14} />
                    </span>
                  ) : null}
                </span>
                <span className="recipe-card__io">
                  {recipe.outputs.map((output) => (
                    <span key={output.itemId} className="recipe-card__output">
                      <ItemGlyph itemId={output.itemId} size={20} />
                      <span className="mono">×{output.qty}</span>
                    </span>
                  ))}
                </span>
                <span className="recipe-card__line">
                  输入：
                  {recipe.inputs.map((input) => itemName(input.itemId) + ' ×' + input.qty).join(' · ')}
                </span>
                <span className="recipe-card__meta mono">
                  {recipe.durationTicks}s / 批 · 产出{' '}
                  {recipe.outputs.map((output) => itemName(output.itemId) + '×' + output.qty).join('、')}
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="picker__foot">
        <span>
          显示 {filtered.length} / {recipes.length} 项
        </span>
        <span>Esc 关闭</span>
      </div>
    </div>
  );
}
