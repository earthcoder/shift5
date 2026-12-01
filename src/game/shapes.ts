import { ColorName, PrimaryColor, ShapeForm, ShapeItem, ShapeLayer } from './types';

export const COLOR_HEX: Record<ColorName, string> = {
  red: '#EF4444',
  blue: '#3B82F6',
  yellow: '#FACC15',
  orange: '#F97316',
  green: '#10B981',
  purple: '#A855F7',
};

export const COLOR_DARK: Record<ColorName, string> = {
  red: '#991B1B',
  blue: '#1E40AF',
  yellow: '#A16207',
  orange: '#9A3412',
  green: '#065F46',
  purple: '#6B21A8',
};

export const COLOR_LABEL: Record<ColorName, string> = {
  red: 'Red',
  blue: 'Blue',
  yellow: 'Yellow',
  orange: 'Orange',
  green: 'Green',
  purple: 'Purple',
};

export const FORM_LABEL: Record<ShapeForm, string> = {
  circle: 'Circle',
  square: 'Square',
  triangle: 'Triangle',
};

/** Short colorblind-friendly single-letter codes rendered subtly when needed */
export const COLOR_CODE: Record<ColorName, string> = {
  red: 'R',
  blue: 'B',
  yellow: 'Y',
  orange: 'O',
  green: 'G',
  purple: 'P',
};

export function isPrimary(c: ColorName): c is PrimaryColor {
  return c === 'red' || c === 'blue' || c === 'yellow';
}

/**
 * Combines two primary colors into a secondary color,
 * or applies dye color B onto shape color A if not a distinct primary pair.
 */
export function mixColors(base: ColorName, dye: ColorName): ColorName {
  if (base === dye) return base;
  const pair = new Set<ColorName>([base, dye]);
  if (pair.has('red') && pair.has('yellow')) return 'orange';
  if (pair.has('blue') && pair.has('yellow')) return 'green';
  if (pair.has('red') && pair.has('blue')) return 'purple';
  // Otherwise apply dye color directly
  return dye;
}

export function cloneShape(shape: Omit<ShapeItem, 'id'>, id: number): ShapeItem {
  return {
    id,
    layers: shape.layers.map((l) => ({ ...l })),
  };
}

export function rotateShape(shape: ShapeItem, nextId: number): ShapeItem {
  return {
    id: nextId,
    layers: shape.layers.map((l) => ({
      ...l,
      rot: (((l.rot + 90) % 360) as 0 | 90 | 180 | 270),
    })),
  };
}

/**
 * Slices a shape vertically into a Left half (rot: 180) and Right half (rot: 0).
 */
export function cutShape(
  shape: ShapeItem,
  leftId: number,
  rightId: number
): [ShapeItem, ShapeItem] {
  const leftLayers: ShapeLayer[] = shape.layers.map((l) => ({
    ...l,
    half: 'half',
    rot: 180,
  }));
  const rightLayers: ShapeLayer[] = shape.layers.map((l) => ({
    ...l,
    half: 'half',
    rot: 0,
  }));
  return [
    { id: leftId, layers: leftLayers },
    { id: rightId, layers: rightLayers },
  ];
}

/**
 * Applies dye/color mixing from dyeShape onto baseShape (colors all layers of baseShape).
 */
export function paintShape(
  baseShape: ShapeItem,
  dyeShape: ShapeItem,
  nextId: number
): ShapeItem {
  const dyeColor = dyeShape.layers[dyeShape.layers.length - 1]?.color ?? 'red';
  return {
    id: nextId,
    layers: baseShape.layers.map((l) => ({
      ...l,
      color: mixColors(l.color, dyeColor),
    })),
  };
}

/**
 * Stacks topShape on top of baseShape (max 2 layers).
 */
export function stackShapes(
  baseShape: ShapeItem,
  topShape: ShapeItem,
  nextId: number
): ShapeItem {
  const baseLayer = { ...baseShape.layers[0] };
  const topLayer = { ...topShape.layers[topShape.layers.length - 1] };
  return {
    id: nextId,
    layers: [baseLayer, topLayer],
  };
}

function normalizeLayer(l: ShapeLayer): string {
  // Full circles and full squares are rotationally invariant
  const effectiveRot = l.half === 'full' && (l.form === 'circle' || l.form === 'square') ? 0 : l.rot;
  return `${l.form}:${l.color}:${l.half}:${effectiveRot}`;
}

export function shapeSignature(shape: Omit<ShapeItem, 'id'>): string {
  return shape.layers.map(normalizeLayer).join('|');
}

export function shapesMatch(a: Omit<ShapeItem, 'id'>, b: Omit<ShapeItem, 'id'>): boolean {
  return shapeSignature(a) === shapeSignature(b);
}

export function describeLayer(l: ShapeLayer): string {
  const color = COLOR_LABEL[l.color];
  const form = FORM_LABEL[l.form];
  if (l.half === 'half') {
    const dirMap: Record<0 | 90 | 180 | 270, string> = {
      0: 'Right Half',
      90: 'Bottom Half',
      180: 'Left Half',
      270: 'Top Half',
    };
    return `${color} ${dirMap[l.rot]} ${form}`;
  }
  if (l.form === 'triangle' && l.rot !== 0) {
    const rotMap: Record<0 | 90 | 180 | 270, string> = {
      0: '',
      90: 'East ',
      180: 'Inverted ',
      270: 'West ',
    };
    return `${color} ${rotMap[l.rot]}${form}`;
  }
  return `${color} ${form}`;
}

export function describeShape(shape: Omit<ShapeItem, 'id'>): string {
  if (shape.layers.length === 1) {
    return describeLayer(shape.layers[0]);
  }
  return `${describeLayer(shape.layers[0])} + ${describeLayer(shape.layers[1])}`;
}

export function makeRawShape(form: ShapeForm, color: PrimaryColor): Omit<ShapeItem, 'id'> {
  return {
    layers: [{ form, color, half: 'full', rot: 0 }],
  };
}

export function formatShiftTime(ticks: number): string {
  const clamped = Math.max(0, ticks);
  const totalTenths = Math.round(clamped);
  const mins = Math.floor(totalTenths / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
