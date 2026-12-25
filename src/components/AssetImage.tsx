import { useEffect, useState, type CSSProperties } from 'react';

interface AssetImageProps {
  src?: string;
  alt?: string;
  className?: string;
  fallbackGlyph?: string;
  width?: number | string;
  height?: number | string;
  draggable?: boolean;
}

/**
 * Renders an approved pixel asset and falls back to a clear placeholder if the
 * image is missing or fails to load, without affecting simulation logic.
 */
export function AssetImage({
  src,
  alt = '',
  className = '',
  fallbackGlyph = '▣',
  width,
  height,
  draggable = false,
}: AssetImageProps) {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [src]);

  const style: CSSProperties = {};
  if (width !== undefined) style.width = width;
  if (height !== undefined) style.height = height;

  if (!src || broken) {
    return (
      <span
        className={'asset-fallback ' + className}
        style={style}
        role="img"
        aria-label={alt || '资源占位图标'}
      >
        {fallbackGlyph}
      </span>
    );
  }
  return (
    <img
      className={'pixel-asset ' + className}
      style={style}
      src={src}
      alt={alt}
      draggable={draggable}
      onError={() => setBroken(true)}
    />
  );
}
