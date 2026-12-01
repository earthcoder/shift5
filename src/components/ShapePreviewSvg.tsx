import React from 'react';
import { ShapeItem, ShapeLayer } from '../game/types';
import { COLOR_HEX } from '../game/shapes';

interface ShapePreviewSvgProps {
  shape: Omit<ShapeItem, 'id'>;
  size?: number;
  className?: string;
}

function renderLayer(layer: ShapeLayer, r: number, clipId: string) {
  const fill = COLOR_HEX[layer.color];
  const inner = (() => {
    if (layer.form === 'circle') {
      return <circle cx="0" cy="0" r={r} fill={fill} stroke="#090E1A" strokeWidth={r * 0.14} />;
    }
    if (layer.form === 'square') {
      const s = r * 0.9;
      return (
        <rect
          x={-s}
          y={-s}
          width={s * 2}
          height={s * 2}
          rx={r * 0.18}
          fill={fill}
          stroke="#090E1A"
          strokeWidth={r * 0.14}
        />
      );
    }
    // Triangle pointing up at rot=0
    const pts = `0,${-r * 1.04} ${r * 0.96},${r * 0.82} ${-r * 0.96},${r * 0.82}`;
    return <polygon points={pts} fill={fill} stroke="#090E1A" strokeWidth={r * 0.14} strokeLinejoin="round" />;
  })();

  if (layer.half === 'half') {
    return (
      <g transform={`rotate(${layer.rot})`}>
        <defs>
          <clipPath id={clipId}>
            <rect x="0" y={-r * 1.3} width={r * 1.3} height={r * 2.6} />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>{inner}</g>
        <line x1="0" y1={-r * 0.96} x2="0" y2={r * 0.96} stroke="#F8FAFC" strokeWidth={r * 0.14} />
      </g>
    );
  }

  return <g transform={layer.form === 'triangle' ? `rotate(${layer.rot})` : undefined}>{inner}</g>;
}

export const ShapePreviewSvg: React.FC<ShapePreviewSvgProps> = ({
  shape,
  size = 32,
  className = '',
}) => {
  const uid = React.useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="-24 -24 48 48"
      className={className}
      aria-hidden="true"
    >
      {shape.layers[0] && renderLayer(shape.layers[0], 19, `${uid}_l0`)}
      {shape.layers[1] && (
        <>
          <circle cx="0" cy="0" r="11.5" fill="rgba(9, 14, 26, 0.78)" />
          {renderLayer(shape.layers[1], 10, `${uid}_l1`)}
        </>
      )}
    </svg>
  );
};
