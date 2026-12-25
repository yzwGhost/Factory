import { useEffect, useState, type CSSProperties } from 'react';
import { getItemDef } from '../domain/registry';
import { getOreIconUrl } from '../assets/assetMap';

interface ItemGlyphProps {
  itemId: string;
  size?: number;
  className?: string;
}

/**
 * Approved ore icons use delivered pixel assets. Products have no approved icon
 * assets in V1 and use temporary symbol glyphs, as noted in the UI spec.
 */
export function ItemGlyph({ itemId, size = 28, className = '' }: ItemGlyphProps) {
  const item = getItemDef(itemId);
  const [broken, setBroken] = useState(false);
  const src = item?.kind === 'ore' && item.iconKey ? getOreIconUrl(item.iconKey) : undefined;
  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (src && !broken) {
    return (
      <img
        className={'item-glyph item-glyph--img pixel-asset ' + className}
        style={{ width: size, height: size }}
        src={src}
        alt={item?.name ?? itemId}
        draggable={false}
        onError={() => setBroken(true)}
      />
    );
  }

  const style: CSSProperties = {
    width: size,
    height: size,
    color: item?.color ?? '#9BA4AD',
    fontSize: Math.max(13, Math.round(size * 0.62)),
  };
  return (
    <span
      className={'item-glyph item-glyph--symbol ' + className}
      style={style}
      aria-hidden="true"
      title={item?.name ?? itemId}
    >
      {item?.glyph ?? '◆'}
    </span>
  );
}
