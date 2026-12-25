import { useEffect, useState, type CSSProperties } from 'react';
import type { BuildingType } from '../domain/types';
import {
  getBuildingAnimationMeta,
  getBuildingCanvasStillUrl,
  getBuildingWorkingStripUrl,
} from '../assets/assetMap';
import { AssetImage } from './AssetImage';

interface BuildingSpriteProps {
  buildingType: BuildingType;
  working: boolean;
  size?: number;
  className?: string;
  label?: string;
}

/**
 * Animated work loops are purely presentational: only three approved types have
 * sprite strips; storage always uses its approved static asset. Offscreen nodes
 * are not mounted because React Flow renders only visible elements. CSS handles
 * prefers-reduced-motion by stopping the steps animation on frame 1.
 */
export function BuildingSprite({
  buildingType,
  working,
  size = 72,
  className = '',
  label,
}: BuildingSpriteProps) {
  const [stripFailed, setStripFailed] = useState(false);
  const meta = getBuildingAnimationMeta(buildingType);
  const strip = getBuildingWorkingStripUrl(buildingType);
  const still = getBuildingCanvasStillUrl(buildingType);

  useEffect(() => {
    setStripFailed(false);
  }, [strip]);

  useEffect(() => {
    if (!working || !strip || stripFailed) return;
    let cancelled = false;
    const image = new Image();
    image.onerror = () => {
      if (!cancelled) setStripFailed(true);
    };
    image.src = strip;
    return () => {
      cancelled = true;
    };
  }, [working, strip, stripFailed]);

  if (working && meta && strip && !stripFailed) {
    const style: CSSProperties & Record<'--factory-sprite-width', string> = {
      width: size,
      height: size,
      backgroundImage: 'url(' + strip + ')',
      backgroundSize: String(size * meta.frameCount) + 'px ' + size + 'px',
      animationDuration: String(meta.frameCount * meta.frameDurationMs) + 'ms',
      '--factory-sprite-width': String(size * meta.frameCount) + 'px',
    };
    return (
      <div
        className={'building-sprite is-working ' + className}
        style={style}
        role="img"
        aria-label={label ? label + '（运行动画）' : '建筑运行动画'}
      />
    );
  }

  return (
    <AssetImage
      src={still}
      alt={label ?? ''}
      width={size}
      height={size}
      className={'building-asset ' + className}
      fallbackGlyph="▣"
    />
  );
}
