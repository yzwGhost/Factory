import type { LucideIcon, LucideProps } from 'lucide-react';

export interface IconProps extends Omit<LucideProps, 'ref'> {
  icon: LucideIcon;
}

/**
 * Single wrapper for UI chrome icons. Game art (ores/buildings) stays on the
 * pixel asset map; Lucide is only for functional UI icons.
 */
export function Icon({
  icon: Glyph,
  size = 16,
  strokeWidth = 1.8,
  className = '',
  ...rest
}: IconProps) {
  return (
    <Glyph
      size={size}
      strokeWidth={strokeWidth}
      className={'ui-icon' + (className ? ' ' + className : '')}
      aria-hidden="true"
      focusable="false"
      {...rest}
    />
  );
}
