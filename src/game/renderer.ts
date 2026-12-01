import {
  DIR_DX,
  DIR_DY,
  Dir,
  GRID_H,
  GRID_W,
  HintTile,
  ItemSlot,
  MachineType,
  ShapeItem,
  ShapeLayer,
  SimState,
  TileEntity,
  ToolType,
  oppositeDir,
  rotateCCW,
  rotateCW,
} from './types';
import { COLOR_DARK, COLOR_HEX } from './shapes';
import { canPlaceMachine, getEntityAt, getMachineFootprint, getSecondaryCoord, inBounds } from './engine';

export interface BoardMetrics {
  tileSize: number;
  originX: number;
  originY: number;
  boardW: number;
  boardH: number;
}

export interface HoverPreview {
  x: number;
  y: number;
  tool: ToolType;
  dir: Dir;
}

export function computeBoardMetrics(width: number, height: number): BoardMetrics {
  // Leave room for left input ports (1.35 tiles) and right output hoppers (1.65 tiles)
  const totalCols = GRID_W + 3.15;
  const totalRows = GRID_H + 0.55;
  const tileSize = Math.max(16, Math.floor(Math.min(width / totalCols, height / totalRows)));
  const boardW = tileSize * GRID_W;
  const boardH = tileSize * GRID_H;
  const leftMargin = tileSize * 1.4;
  const rightMargin = tileSize * 1.75;
  const totalW = leftMargin + boardW + rightMargin;
  const originX = Math.floor((width - totalW) / 2 + leftMargin);
  const originY = Math.floor((height - boardH) / 2);
  return { tileSize, originX, originY, boardW, boardH };
}

export function screenToGrid(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  metrics: BoardMetrics
): { x: number; y: number; inside: boolean } {
  const lx = clientX - rect.left;
  const ly = clientY - rect.top;
  const gx = Math.floor((lx - metrics.originX) / metrics.tileSize);
  const gy = Math.floor((ly - metrics.originY) / metrics.tileSize);
  return { x: gx, y: gy, inside: inBounds(gx, gy) };
}

function dirToAngle(dir: Dir): number {
  // 0: N (-PI/2), 1: E (0), 2: S (PI/2), 3: W (PI)
  return ((dir - 1) * Math.PI) / 2;
}

/**
 * Draws a single ShapeLayer centered at (0, 0) with given radius.
 */
function drawShapeLayer(ctx: CanvasRenderingContext2D, layer: ShapeLayer, r: number): void {
  ctx.save();

  const fill = COLOR_HEX[layer.color];
  const strokeDark = COLOR_DARK[layer.color];

  if (layer.half === 'half') {
    // Rotate so clip region always clips the right half (x >= 0) for rot=0
    ctx.rotate((layer.rot * Math.PI) / 180);
    ctx.beginPath();
    ctx.rect(0, -r * 1.25, r * 1.25, r * 2.5);
    ctx.clip();
  } else if (layer.form === 'triangle') {
    ctx.rotate((layer.rot * Math.PI) / 180);
  }

  ctx.beginPath();
  if (layer.form === 'circle') {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
  } else if (layer.form === 'square') {
    const s = r * 0.92;
    const corner = r * 0.16;
    ctx.roundRect(-s, -s, s * 2, s * 2, corner);
  } else {
    // Crisp directional equilateral-ish triangle pointing UP (N) at rot=0
    ctx.moveTo(0, -r * 1.04);
    ctx.lineTo(r * 0.96, r * 0.82);
    ctx.lineTo(-r * 0.96, r * 0.82);
    ctx.closePath();
  }

  ctx.fillStyle = fill;
  ctx.fill();

  // Outer crisp industrial outline
  ctx.lineWidth = Math.max(1.5, r * 0.14);
  ctx.strokeStyle = '#090E1A';
  ctx.stroke();

  // Inner subtle bevel highlight for depth & contrast
  ctx.lineWidth = Math.max(1, r * 0.08);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.stroke();

  // Colorblind-friendly subtle center mark for secondary colors
  if (layer.color === 'green' || layer.color === 'orange' || layer.color === 'purple') {
    ctx.save();
    ctx.strokeStyle = strokeDark;
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    const offsetX = layer.half === 'half' ? r * 0.36 : 0;
    const dotR = Math.max(1.6, r * 0.14);
    if (layer.color === 'green') {
      // Small plus mark
      ctx.lineWidth = Math.max(1.2, r * 0.11);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.moveTo(offsetX - dotR, 0);
      ctx.lineTo(offsetX + dotR, 0);
      ctx.moveTo(offsetX, -dotR);
      ctx.lineTo(offsetX, dotR);
      ctx.stroke();
    } else if (layer.color === 'orange') {
      // Small hollow ring
      ctx.lineWidth = Math.max(1.2, r * 0.1);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
      ctx.beginPath();
      ctx.arc(offsetX, 0, dotR * 0.85, 0, Math.PI * 2);
      ctx.stroke();
    } else if (layer.color === 'purple') {
      // Small diamond pip
      ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ctx.beginPath();
      ctx.moveTo(offsetX, -dotR);
      ctx.lineTo(offsetX + dotR, 0);
      ctx.lineTo(offsetX, dotR);
      ctx.lineTo(offsetX - dotR, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Crisp cut-edge highlight line for half shapes
  if (layer.half === 'half') {
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.96);
    ctx.lineTo(0, r * 0.96);
    ctx.lineWidth = Math.max(1.5, r * 0.13);
    ctx.strokeStyle = '#F8FAFC';
    ctx.stroke();
  }

  ctx.restore();
}

export function drawShapeItem(
  ctx: CanvasRenderingContext2D,
  shape: Omit<ShapeItem, 'id'>,
  cx: number,
  cy: number,
  radius: number
): void {
  ctx.save();
  ctx.translate(cx, cy);

  // Subtle shadow under item
  ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
  ctx.beginPath();
  ctx.arc(0, radius * 0.1, radius * 0.96, 0, Math.PI * 2);
  ctx.fill();

  if (shape.layers.length >= 1) {
    drawShapeLayer(ctx, shape.layers[0], radius);
  }
  if (shape.layers.length >= 2) {
    // Crisp dark separator plate before top stacked layer
    ctx.fillStyle = 'rgba(9, 14, 26, 0.72)';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.58, 0, Math.PI * 2);
    ctx.fill();
    drawShapeLayer(ctx, shape.layers[1], radius * 0.52);
  }

  ctx.restore();
}

function isFeedingInto(
  state: SimState,
  targetX: number,
  targetY: number,
  neighborSide: Dir
): boolean {
  // Expected travel direction from the neighbor into (targetX, targetY)
  const intoDir = oppositeDir(neighborSide);
  const nx = targetX + DIR_DX[neighborSide];
  const ny = targetY + DIR_DY[neighborSide];

  // Left-wall Input Ports feed East (intoDir === 1) into column 0
  if (nx === -1 && intoDir === 1) {
    return state.level.ports.some((p) => p.y === targetY);
  }
  if (!inBounds(nx, ny)) return false;

  const ent = getEntityAt(state, nx, ny);
  if (!ent) return false;

  switch (ent.type) {
    case 'belt':
    case 'rotator':
    case 'painter':
      return ent.dir === intoDir;
    case 'bridge':
      return ent.dir === intoDir || ent.dir2 === intoDir;
    case 'splitter':
      // Splitter can output to front, left, or right (anything except its own back)
      return intoDir !== oppositeDir(ent.dir);
    case 'cutter':
      // Both primary and secondary tiles output in ent.dir
      return ent.dir === intoDir;
    case 'stacker': {
      // Only the secondary (front) tile outputs in ent.dir
      const sec = getSecondaryCoord('stacker', ent.x, ent.y, ent.dir);
      return sec !== null && sec.x === nx && sec.y === ny && ent.dir === intoDir;
    }
    case 'trash':
      return false;
  }
}

function drawChevronShape(
  ctx: CanvasRenderingContext2D,
  chevW: number,
  chevH: number
): void {
  ctx.beginPath();
  ctx.moveTo(-chevW * 0.65, -chevH);
  ctx.lineTo(chevW * 0.55, 0);
  ctx.lineTo(-chevW * 0.65, chevH);
  ctx.stroke();
}

function drawBeltTrack(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ts: number,
  dir: Dir,
  animPhase: number,
  isElevated = false,
  openLeft = false,
  openRight = false
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dirToAngle(dir));

  const half = ts / 2;
  const beltW = ts * (isElevated ? 0.62 : 0.72);
  const beltHalf = beltW / 2;
  const railH = Math.max(2, ts * 0.08);
  const bedColor = isElevated ? '#1E293B' : '#172235';
  const railColor = isElevated ? '#64748B' : '#334155';
  const railHi = isElevated ? 'rgba(148,163,184,0.45)' : 'rgba(148,163,184,0.22)';

  // Belt base housing (slightly overdrawn by 0.5px along flow to eliminate subpixel seams)
  ctx.fillStyle = bedColor;
  ctx.fillRect(-half - 0.5, -beltHalf, ts + 1, beltW);

  // Open side feeder stubs for T-merges
  if (openLeft) {
    ctx.fillRect(-beltHalf, -half - 0.5, beltW, half - beltHalf + 1);
  }
  if (openRight) {
    ctx.fillRect(-beltHalf, beltHalf - 0.5, beltW, half - beltHalf + 1);
  }

  // Side rails (left = -Y, right = +Y)
  ctx.fillStyle = railColor;
  if (!openLeft) {
    ctx.fillRect(-half - 0.5, -beltHalf, ts + 1, railH);
    ctx.fillStyle = railHi;
    ctx.fillRect(-half - 0.5, -beltHalf, ts + 1, 1);
    ctx.fillStyle = railColor;
  } else {
    // Split rail segments leaving a clean opening for the incoming branch
    const stubW = half - beltHalf;
    ctx.fillRect(-half - 0.5, -beltHalf, stubW + 0.5, railH);
    ctx.fillRect(beltHalf, -beltHalf, stubW + 0.5, railH);
    ctx.fillRect(-beltHalf, -half - 0.5, railH, stubW + 0.5);
    ctx.fillRect(beltHalf - railH, -half - 0.5, railH, stubW + 0.5);
  }

  if (!openRight) {
    ctx.fillRect(-half - 0.5, beltHalf - railH, ts + 1, railH);
    ctx.fillStyle = railHi;
    ctx.fillRect(-half - 0.5, beltHalf - 1, ts + 1, 1);
  } else {
    const stubW = half - beltHalf;
    ctx.fillRect(-half - 0.5, beltHalf - railH, stubW + 0.5, railH);
    ctx.fillRect(beltHalf, beltHalf - railH, stubW + 0.5, railH);
    ctx.fillRect(-beltHalf, beltHalf, railH, stubW + 0.5);
    ctx.fillRect(beltHalf - railH, beltHalf, railH, stubW + 0.5);
  }

  // Tile-periodic animated chevrons (exactly 2 per tile so adjacent tiles match seamlessly)
  ctx.save();
  ctx.beginPath();
  ctx.rect(-half, -beltHalf + railH, ts, beltW - railH * 2);
  ctx.clip();

  const spacing = ts * 0.5;
  const offset = (((animPhase % 0.5) + 0.5) % 0.5) * ts;
  ctx.strokeStyle = isElevated ? '#38BDF8' : '#64748B';
  ctx.lineWidth = Math.max(1.5, ts * 0.065);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const chevH = beltW * 0.22;
  const chevW = ts * 0.16;
  for (let x = -half - spacing * 0.5 + offset; x <= half + spacing; x += spacing) {
    ctx.save();
    ctx.translate(x, 0);
    drawChevronShape(ctx, chevW, chevH);
    ctx.restore();
  }
  ctx.restore();

  ctx.restore();
}

/**
 * Draws a true seamless 90-degree curved conveyor elbow.
 * `fromSide`: 'left' enters from local -Y and curves to +X; 'right' enters from local +Y and curves to +X.
 */
function drawBeltCorner(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ts: number,
  dir: Dir,
  fromSide: 'left' | 'right',
  animPhase: number
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dirToAngle(dir));
  if (fromSide === 'right') {
    ctx.scale(1, -1);
  }

  const half = ts / 2;
  const beltW = ts * 0.72;
  const beltHalf = beltW / 2;
  const railW = Math.max(2, ts * 0.08);

  // Clip cleanly to the tile cell so curved strokes end flush at both edges
  ctx.beginPath();
  ctx.rect(-half - 0.5, -half - 0.5, ts + 1, ts + 1);
  ctx.clip();

  // Pivot sits at top-right corner (+half, -half)
  const px = half;
  const py = -half;
  const rInner = half - beltHalf;
  const rMid = half;
  const rOuter = half + beltHalf;

  // 1. Curved belt bed (annular sector from angle PI to PI/2)
  ctx.beginPath();
  ctx.arc(px, py, rOuter, Math.PI, Math.PI / 2, true);
  ctx.arc(px, py, rInner, Math.PI / 2, Math.PI, false);
  ctx.closePath();
  ctx.fillStyle = '#172235';
  ctx.fill();

  // 2. Curved outer rail & inner rail matching straight belt rail thickness exactly
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = railW;
  ctx.lineCap = 'butt';

  ctx.beginPath();
  ctx.arc(px, py, rOuter - railW / 2, Math.PI + 0.04, Math.PI / 2 - 0.04, true);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(px, py, rInner + railW / 2, Math.PI + 0.04, Math.PI / 2 - 0.04, true);
  ctx.stroke();

  // Crisp subtle rail highlights
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(px, py, rOuter - 0.5, Math.PI, Math.PI / 2, true);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(px, py, rInner + 0.5, Math.PI, Math.PI / 2, true);
  ctx.stroke();

  // 3. Curved animated chevrons riding smoothly along the quarter-circle centerline
  ctx.save();
  ctx.beginPath();
  ctx.arc(px, py, rOuter - railW, Math.PI, Math.PI / 2, true);
  ctx.arc(px, py, rInner + railW, Math.PI / 2, Math.PI, false);
  ctx.closePath();
  ctx.clip();

  const phaseMod = ((animPhase % 0.5) + 0.5) % 0.5;
  ctx.strokeStyle = '#64748B';
  ctx.lineWidth = Math.max(1.5, ts * 0.065);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const chevH = beltW * 0.21;
  const chevW = ts * 0.15;

  for (let u = -0.25 + phaseMod; u <= 1.25; u += 0.5) {
    const theta = Math.PI - u * (Math.PI / 2);
    const x = px + Math.cos(theta) * rMid;
    const y = py + Math.sin(theta) * rMid;
    const tangent = theta - Math.PI / 2;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tangent);
    drawChevronShape(ctx, chevW, chevH);
    ctx.restore();
  }
  ctx.restore();

  ctx.restore();
}

function drawMiniArrow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: Dir,
  size: number,
  color: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(dirToAngle(dir));
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(size * 0.65, 0);
  ctx.lineTo(-size * 0.45, -size * 0.5);
  ctx.lineTo(-size * 0.2, 0);
  ctx.lineTo(-size * 0.45, size * 0.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawMachineBody(
  ctx: CanvasRenderingContext2D,
  state: SimState,
  ent: TileEntity,
  m: BoardMetrics,
  animPhase: number
): void {
  const ts = m.tileSize;
  const cx = m.originX + (ent.x + 0.5) * ts;
  const cy = m.originY + (ent.y + 0.5) * ts;

  if (ent.type === 'belt') {
    const backSide = oppositeDir(ent.dir);
    const leftSide = rotateCCW(ent.dir);
    const rightSide = rotateCW(ent.dir);

    const inBack = isFeedingInto(state, ent.x, ent.y, backSide);
    const inLeft = isFeedingInto(state, ent.x, ent.y, leftSide);
    const inRight = isFeedingInto(state, ent.x, ent.y, rightSide);

    if (inLeft && !inBack && !inRight) {
      drawBeltCorner(ctx, cx, cy, ts, ent.dir, 'left', animPhase);
    } else if (inRight && !inBack && !inLeft) {
      drawBeltCorner(ctx, cx, cy, ts, ent.dir, 'right', animPhase);
    } else {
      drawBeltTrack(ctx, cx, cy, ts, ent.dir, animPhase, false, inLeft, inRight);
    }
    return;
  }

  if (ent.type === 'bridge') {
    // Bottom belt lane (dir)
    drawBeltTrack(ctx, cx, cy, ts, ent.dir, animPhase, false);
    // Arch shadow under top overpass
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(dirToAngle(ent.dir2 ?? rotateCW(ent.dir)));
    ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
    ctx.fillRect(-ts * 0.48, -ts * 0.36, ts * 0.96, ts * 0.72);
    ctx.restore();
    return;
  }

  if (ent.type === 'splitter') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(dirToAngle(ent.dir));

    const pad = ts * 0.08;
    const s = ts - pad * 2;
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(1.5, ts * 0.055);
    ctx.beginPath();
    ctx.roundRect(-s / 2, -s / 2, s, s, ts * 0.12);
    ctx.fill();
    ctx.stroke();

    // Inner branching lines
    ctx.strokeStyle = '#FCD34D';
    ctx.lineWidth = Math.max(1.5, ts * 0.06);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.32, 0);
    ctx.lineTo(s * 0.25, 0);
    ctx.moveTo(0, -s * 0.28);
    ctx.lineTo(0, s * 0.28);
    ctx.stroke();

    // Directional tips
    drawMiniArrow(ctx, s * 0.3, 0, 1, ts * 0.16, '#F59E0B');
    drawMiniArrow(ctx, 0, -s * 0.3, 0, ts * 0.14, '#38BDF8');
    drawMiniArrow(ctx, 0, s * 0.3, 2, ts * 0.14, '#38BDF8');
    ctx.restore();
    return;
  }

  if (ent.type === 'rotator') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(dirToAngle(ent.dir));

    const pad = ts * 0.08;
    const s = ts - pad * 2;
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = Math.max(1.5, ts * 0.055);
    ctx.beginPath();
    ctx.roundRect(-s / 2, -s / 2, s, s, ts * 0.14);
    ctx.fill();
    ctx.stroke();

    // Turntable ring
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.34, 0, Math.PI * 2);
    ctx.fill();

    // 90 deg CW arc
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = Math.max(1.8, ts * 0.07);
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.22, -Math.PI * 0.75, Math.PI * 0.45);
    ctx.stroke();

    // Output chevron
    drawMiniArrow(ctx, s * 0.34, 0, 1, ts * 0.16, '#38BDF8');
    ctx.restore();
    return;
  }

  if (ent.type === 'painter') {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(dirToAngle(ent.dir));

    const pad = ts * 0.06;
    const s = ts - pad * 2;
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#A855F7';
    ctx.lineWidth = Math.max(1.5, ts * 0.055);
    ctx.beginPath();
    ctx.roundRect(-s / 2, -s / 2, s, s, ts * 0.14);
    ctx.fill();
    ctx.stroke();

    // Side dye inlet nozzles (top & bottom in local E coords)
    ctx.fillStyle = '#C084FC';
    ctx.fillRect(-ts * 0.1, -s / 2 - ts * 0.03, ts * 0.2, ts * 0.12);
    ctx.fillRect(-ts * 0.1, s / 2 - ts * 0.09, ts * 0.2, ts * 0.12);

    // Mixing chamber vat
    const activeColor = ent.slotB
      ? COLOR_HEX[ent.slotB.shape.layers[0]?.color ?? 'purple']
      : '#334155';
    ctx.fillStyle = activeColor;
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#F8FAFC';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Back input & Front output arrows
    drawMiniArrow(ctx, -s * 0.34, 0, 1, ts * 0.14, '#94A3B8');
    drawMiniArrow(ctx, s * 0.34, 0, 1, ts * 0.15, '#E2E8F0');

    // Progress arc
    if (ent.workProgress > 0) {
      ctx.strokeStyle = '#FACC15';
      ctx.lineWidth = Math.max(2, ts * 0.07);
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.31, -Math.PI / 2, -Math.PI / 2 + (ent.workProgress / 8) * Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (ent.type === 'trash') {
    ctx.save();
    ctx.translate(cx, cy);
    const pad = ts * 0.09;
    const s = ts - pad * 2;
    ctx.fillStyle = '#1E1B24';
    ctx.strokeStyle = ent.pulse > 0 ? '#FB923C' : '#EF4444';
    ctx.lineWidth = Math.max(1.5, ts * 0.055);
    ctx.beginPath();
    ctx.roundRect(-s / 2, -s / 2, s, s, ts * 0.12);
    ctx.fill();
    ctx.stroke();

    // Incinerator grate
    ctx.fillStyle = ent.pulse > 0 ? 'rgba(249, 115, 22, 0.55)' : 'rgba(239, 68, 68, 0.22)';
    ctx.fillRect(-s * 0.32, -s * 0.32, s * 0.64, s * 0.64);
    ctx.strokeStyle = '#F87171';
    ctx.lineWidth = Math.max(1.5, ts * 0.06);
    ctx.beginPath();
    ctx.moveTo(-s * 0.22, -s * 0.22);
    ctx.lineTo(s * 0.22, s * 0.22);
    ctx.moveTo(s * 0.22, -s * 0.22);
    ctx.lineTo(-s * 0.22, s * 0.22);
    ctx.stroke();
    ctx.restore();
    return;
  }

  if (ent.type === 'cutter') {
    // 1x2 machine: spans anchor (x, y) and secondary (x + rightDx, y + rightDy)
    const sec = getSecondaryCoord('cutter', ent.x, ent.y, ent.dir)!;
    const midX = m.originX + ((ent.x + sec.x) / 2 + 0.5) * ts;
    const midY = m.originY + ((ent.y + sec.y) / 2 + 0.5) * ts;

    ctx.save();
    ctx.translate(midX, midY);
    ctx.rotate(dirToAngle(ent.dir));

    const w = ts * 0.88;
    const h = ts * 1.88;
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#FB923C';
    ctx.lineWidth = Math.max(1.6, ts * 0.055);
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, ts * 0.14);
    ctx.fill();
    ctx.stroke();

    // Laser / saw blade divider along middle seam (y = 0)
    ctx.strokeStyle = ent.workProgress > 0 ? '#FACC15' : '#FB923C';
    ctx.lineWidth = Math.max(2, ts * 0.07);
    ctx.setLineDash([ts * 0.12, ts * 0.08]);
    ctx.beginPath();
    ctx.moveTo(-w * 0.36, 0);
    ctx.lineTo(w * 0.36, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    // Input arrow on primary bay (-ts/2), dual output arrows on both bays
    drawMiniArrow(ctx, -w * 0.36, -ts * 0.5, 1, ts * 0.14, '#94A3B8');
    drawMiniArrow(ctx, w * 0.35, -ts * 0.5, 1, ts * 0.15, '#FCD34D');
    drawMiniArrow(ctx, w * 0.35, ts * 0.5, 1, ts * 0.15, '#FB923C');

    // Progress bar on blade
    if (ent.workProgress > 0) {
      const p = ent.workProgress / 8;
      ctx.fillStyle = '#FACC15';
      ctx.fillRect(-w * 0.34, -ts * 0.05, w * 0.68 * p, ts * 0.1);
    }

    // Subtle L / R labels
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `700 ${Math.max(8, Math.floor(ts * 0.24))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('L', 0, -ts * 0.5);
    ctx.fillText('R', 0, ts * 0.5);

    ctx.restore();
    return;
  }

  if (ent.type === 'stacker') {
    // 2x1 machine along dir: anchor (back/BASE) -> secondary (front/TOP + OUT)
    const sec = getSecondaryCoord('stacker', ent.x, ent.y, ent.dir)!;
    const midX = m.originX + ((ent.x + sec.x) / 2 + 0.5) * ts;
    const midY = m.originY + ((ent.y + sec.y) / 2 + 0.5) * ts;

    ctx.save();
    ctx.translate(midX, midY);
    ctx.rotate(dirToAngle(ent.dir));

    const w = ts * 1.88;
    const h = ts * 0.88;
    ctx.fillStyle = '#1E293B';
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = Math.max(1.6, ts * 0.055);
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, ts * 0.14);
    ctx.fill();
    ctx.stroke();

    // Base bay divider
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -h * 0.42);
    ctx.lineTo(0, h * 0.42);
    ctx.stroke();

    // Press gantry frame on front (right) bay
    ctx.strokeStyle = ent.workProgress > 0 ? '#34D399' : '#059669';
    ctx.lineWidth = Math.max(1.6, ts * 0.06);
    ctx.strokeRect(ts * 0.12, -h * 0.32, ts * 0.66, h * 0.64);

    // Side TOP inlets on front bay
    ctx.fillStyle = '#34D399';
    ctx.fillRect(ts * 0.34, -h / 2 - ts * 0.03, ts * 0.22, ts * 0.11);
    ctx.fillRect(ts * 0.34, h / 2 - ts * 0.08, ts * 0.22, ts * 0.11);

    // Arrows: Base IN on left, OUT on right
    drawMiniArrow(ctx, -w * 0.42, 0, 1, ts * 0.14, '#94A3B8');
    drawMiniArrow(ctx, w * 0.42, 0, 1, ts * 0.16, '#34D399');

    // Progress fill
    if (ent.workProgress > 0) {
      const p = ent.workProgress / 10;
      ctx.fillStyle = 'rgba(16, 185, 129, 0.35)';
      ctx.fillRect(ts * 0.14, -h * 0.3, ts * 0.62 * p, h * 0.6);
    }

    ctx.fillStyle = '#94A3B8';
    ctx.font = `700 ${Math.max(7, Math.floor(ts * 0.2))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('B', -ts * 0.48, 0);
    ctx.fillStyle = '#34D399';
    ctx.fillText('T', ts * 0.45, 0);

    ctx.restore();
  }
}

function getInterpolatedPos(
  slot: ItemSlot,
  destX: number,
  destY: number,
  outDir: Dir,
  alpha: number
): { x: number; y: number } {
  const effectiveProg =
    slot.progress < slot.duration ? Math.min(slot.duration, slot.progress + alpha) : slot.duration;
  const t = Math.max(0, Math.min(1, effectiveProg / Math.max(1, slot.duration)));
  // Smooth quadratic Bezier from entry edge -> tile center -> exit edge (hugs curved corners!)
  const p0x = (slot.fromX + destX) / 2;
  const p0y = (slot.fromY + destY) / 2;
  const p1x = destX;
  const p1y = destY;
  const p2x = destX + DIR_DX[outDir] * 0.5;
  const p2y = destY + DIR_DY[outDir] * 0.5;
  const u = 1 - t;
  return {
    x: u * u * p0x + 2 * u * t * p1x + t * t * p2x,
    y: u * u * p0y + 2 * u * t * p1y + t * t * p2y,
  };
}

export function renderFactoryCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: SimState,
  alpha: number,
  hover: HoverPreview | null,
  hintTiles: HintTile[] | null
): BoardMetrics {
  const m = computeBoardMetrics(width, height);
  const ts = m.tileSize;

  // 1. Deep slate industrial background
  ctx.fillStyle = '#0B1220';
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient blueprint grid lines across whole canvas
  ctx.strokeStyle = 'rgba(30, 45, 69, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = m.originX % ts; x < width; x += ts) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
  }
  for (let y = m.originY % ts; y < height; y += ts) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
  }
  ctx.stroke();

  // 2. Factory floor slab (16x14)
  ctx.fillStyle = '#101A2D';
  ctx.fillRect(m.originX, m.originY, m.boardW, m.boardH);

  // Crisp grid lines inside floor
  ctx.strokeStyle = '#1C2C46';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= GRID_W; x++) {
    const px = m.originX + x * ts + 0.5;
    ctx.moveTo(px, m.originY);
    ctx.lineTo(px, m.originY + m.boardH);
  }
  for (let y = 0; y <= GRID_H; y++) {
    const py = m.originY + y * ts + 0.5;
    ctx.moveTo(m.originX, py);
    ctx.lineTo(m.originX + m.boardW, py);
  }
  ctx.stroke();

  // Blueprint registration crosshairs every 4 tiles
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 1;
  for (let x = 4; x < GRID_W; x += 4) {
    for (let y = 2; y < GRID_H; y += 4) {
      const px = m.originX + x * ts;
      const py = m.originY + y * ts;
      ctx.beginPath();
      ctx.moveTo(px - 4, py);
      ctx.lineTo(px + 4, py);
      ctx.moveTo(px, py - 4);
      ctx.lineTo(px, py + 4);
      ctx.stroke();
    }
  }

  // Outer machined floor border
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(m.originX - 1, m.originY - 1, m.boardW + 2, m.boardH + 2);

  // 3. Blueprint Ghost Hint overlay (if active)
  if (hintTiles && hintTiles.length > 0) {
    const pulse = 0.45 + 0.25 * Math.sin((performance.now() / 260) % (Math.PI * 2));
    for (let i = 0; i < hintTiles.length; i++) {
      const ht = hintTiles[i];
      if (state.grid[ht.y][ht.x].entityAnchor) continue; // Already built!
      const hx = m.originX + ht.x * ts;
      const hy = m.originY + ht.y * ts;
      ctx.save();
      ctx.fillStyle = `rgba(56, 189, 248, ${pulse * 0.28})`;
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.65 + pulse * 0.3})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(hx + 2, hy + 2, ts - 4, ts - 4);
      ctx.fillRect(hx + 2, hy + 2, ts - 4, ts - 4);
      ctx.setLineDash([]);
      drawMiniArrow(ctx, hx + ts / 2, hy + ts / 2, ht.dir, ts * 0.24, '#38BDF8');
      ctx.restore();
    }
  }

  // 4. Obstacle Pillars
  for (const p of state.level.pillars) {
    const px = m.originX + p.x * ts;
    const py = m.originY + p.y * ts;
    const pad = Math.max(2, ts * 0.08);
    ctx.save();
    ctx.fillStyle = '#090F1C';
    ctx.fillRect(px + pad + 2, py + pad + 3, ts - pad * 2, ts - pad * 2);

    ctx.fillStyle = '#253349';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(px + pad, py + pad, ts - pad * 2, ts - pad * 2, ts * 0.1);
    ctx.fill();
    ctx.stroke();

    // Subtle caution diagonal hatch
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px + pad + 4, py + ts - pad - 4);
    ctx.lineTo(px + ts - pad - 4, py + pad + 4);
    ctx.stroke();

    // Corner rivets
    ctx.fillStyle = '#64748B';
    const rOff = pad + ts * 0.14;
    for (const [rx, ry] of [
      [px + rOff, py + rOff],
      [px + ts - rOff, py + rOff],
      [px + rOff, py + ts - rOff],
      [px + ts - rOff, py + ts - rOff],
    ]) {
      ctx.beginPath();
      ctx.arc(rx, ry, Math.max(1.2, ts * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Left Wall Input Ports
  for (let i = 0; i < state.level.ports.length; i++) {
    const port = state.level.ports[i];
    const py = m.originY + port.y * ts;
    const w = ts * 1.24;
    const px = m.originX - w - 2;

    ctx.save();
    ctx.fillStyle = '#172338';
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(px, py + ts * 0.04, w, ts * 0.92, ts * 0.14);
    ctx.fill();
    ctx.stroke();

    // Chute mouth into column 0
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(m.originX - 4, py + ts * 0.22, 6, ts * 0.56);

    // Raw shape emblem
    drawShapeItem(ctx, port.shape, px + w * 0.44, py + ts * 0.5, ts * 0.27);
    drawMiniArrow(ctx, px + w * 0.85, py + ts * 0.5, 1, ts * 0.16, '#38BDF8');

    // Spawn interval bar at bottom of port during live shift
    if (state.phase === 'live' || state.phase === 'overtime') {
      const cd = state.portCooldowns[i];
      const frac = 1 - cd / 10;
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(px + 4, py + ts * 0.84, w - 8, 3);
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(px + 4, py + ts * 0.84, (w - 8) * frac, 3);
    }
    ctx.restore();
  }

  // 6. Right Wall Output Hoppers
  for (let i = 0; i < state.level.hoppers.length; i++) {
    const hopper = state.level.hoppers[i];
    const rt = state.hoppers[i];
    const py = m.originY + hopper.y * ts;
    const w = ts * 1.58;
    const px = m.originX + m.boardW + 2;
    const met = rt.delivered >= hopper.quota;
    const recentFlash = state.tick - rt.lastEventTick < 5;

    ctx.save();
    ctx.fillStyle = met ? '#0A2E25' : '#172338';
    ctx.strokeStyle = recentFlash
      ? rt.lastEventOk
        ? '#34D399'
        : '#F87171'
      : met
      ? '#10B981'
      : '#F59E0B';
    ctx.lineWidth = recentFlash ? 2.5 : 1.8;
    ctx.beginPath();
    ctx.roundRect(px, py - ts * 0.08, w, ts * 1.16, ts * 0.16);
    ctx.fill();
    ctx.stroke();

    // Intake lip from column 15
    ctx.fillStyle = met ? '#10B981' : '#F59E0B';
    ctx.fillRect(m.originX + m.boardW - 2, py + ts * 0.2, 6, ts * 0.6);

    // Target shape preview
    drawShapeItem(ctx, hopper.target, px + ts * 0.48, py + ts * 0.44, ts * 0.28);

    // Quota readout
    ctx.fillStyle = met ? '#34D399' : '#F8FAFC';
    ctx.font = `700 ${Math.max(9, Math.floor(ts * 0.27))}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${rt.delivered}/${hopper.quota}`, px + ts * 1.16, py + ts * 0.44);

    // Mini progress bar
    const frac = Math.min(1, rt.delivered / Math.max(1, hopper.quota));
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(px + 5, py + ts * 0.88, w - 10, 4);
    ctx.fillStyle = met ? '#10B981' : '#F59E0B';
    ctx.fillRect(px + 5, py + ts * 0.88, (w - 10) * frac, 4);
    ctx.restore();
  }

  // 7. Machines & Belts (Base layer)
  const animPhase =
    state.phase === 'live' || state.phase === 'overtime'
      ? (state.tick + alpha) / 4
      : 0;
  const entities = Array.from(state.entities.values());

  for (const ent of entities) {
    drawMachineBody(ctx, state, ent, m, animPhase);
  }

  // 8. Items moving on ground layer (belts, splitters, bridge lower lane, machine outputs)
  const itemR = ts * 0.28;
  for (const ent of entities) {
    if (ent.type === 'belt' || ent.type === 'splitter') {
      if (ent.slotA) {
        const pos = getInterpolatedPos(ent.slotA, ent.x, ent.y, ent.dir, alpha);
        drawShapeItem(
          ctx,
          ent.slotA.shape,
          m.originX + (pos.x + 0.5) * ts,
          m.originY + (pos.y + 0.5) * ts,
          itemR
        );
      }
    } else if (ent.type === 'bridge') {
      // Lower lane passes under overpass
      if (ent.slotA) {
        const pos = getInterpolatedPos(ent.slotA, ent.x, ent.y, ent.dir, alpha);
        drawShapeItem(
          ctx,
          ent.slotA.shape,
          m.originX + (pos.x + 0.5) * ts,
          m.originY + (pos.y + 0.5) * ts,
          itemR * 0.92
        );
      }
    } else if (ent.type === 'rotator' || ent.type === 'painter' || ent.type === 'trash') {
      const displaySlot = ent.outA ?? ent.slotA;
      if (displaySlot) {
        drawShapeItem(
          ctx,
          displaySlot.shape,
          m.originX + (ent.x + 0.5) * ts,
          m.originY + (ent.y + 0.5) * ts,
          itemR * 0.86
        );
      }
    } else if (ent.type === 'cutter') {
      const sec = getSecondaryCoord('cutter', ent.x, ent.y, ent.dir)!;
      if (ent.outA) {
        drawShapeItem(
          ctx,
          ent.outA.shape,
          m.originX + (ent.x + 0.5) * ts,
          m.originY + (ent.y + 0.5) * ts,
          itemR * 0.85
        );
      }
      if (ent.outB) {
        drawShapeItem(
          ctx,
          ent.outB.shape,
          m.originX + (sec.x + 0.5) * ts,
          m.originY + (sec.y + 0.5) * ts,
          itemR * 0.85
        );
      }
      if (!ent.outA && !ent.outB && ent.slotA) {
        const midX = m.originX + ((ent.x + sec.x) / 2 + 0.5) * ts;
        const midY = m.originY + ((ent.y + sec.y) / 2 + 0.5) * ts;
        drawShapeItem(ctx, ent.slotA.shape, midX, midY, itemR * 0.82);
      }
    } else if (ent.type === 'stacker') {
      const sec = getSecondaryCoord('stacker', ent.x, ent.y, ent.dir)!;
      if (ent.slotA) {
        drawShapeItem(
          ctx,
          ent.slotA.shape,
          m.originX + (ent.x + 0.5) * ts,
          m.originY + (ent.y + 0.5) * ts,
          itemR * 0.78
        );
      }
      if (ent.outA) {
        drawShapeItem(
          ctx,
          ent.outA.shape,
          m.originX + (sec.x + 0.5) * ts,
          m.originY + (sec.y + 0.5) * ts,
          itemR * 0.88
        );
      } else if (ent.slotB) {
        drawShapeItem(
          ctx,
          ent.slotB.shape,
          m.originX + (sec.x + 0.5) * ts,
          m.originY + (sec.y + 0.5) * ts,
          itemR * 0.72
        );
      }
    }
  }

  // 9. Smart Bridge Overpass Decks + Top Lane Items (drawn above lower items!)
  for (const ent of entities) {
    if (ent.type === 'bridge' && ent.dir2 !== undefined) {
      const cx = m.originX + (ent.x + 0.5) * ts;
      const cy = m.originY + (ent.y + 0.5) * ts;
      drawBeltTrack(ctx, cx, cy, ts, ent.dir2, animPhase, true);
      if (ent.slotB) {
        const pos = getInterpolatedPos(ent.slotB, ent.x, ent.y, ent.dir2, alpha);
        drawShapeItem(
          ctx,
          ent.slotB.shape,
          m.originX + (pos.x + 0.5) * ts,
          m.originY + (pos.y + 0.5) * ts,
          itemR * 0.96
        );
      }
    }
  }

  // 10. Placement Ghost Preview under hover pointer
  if (hover && inBounds(hover.x, hover.y)) {
    ctx.save();
    if (hover.tool === 'bulldoze') {
      const hx = m.originX + hover.x * ts;
      const hy = m.originY + hover.y * ts;
      ctx.fillStyle = 'rgba(239, 68, 68, 0.25)';
      ctx.strokeStyle = '#EF4444';
      ctx.lineWidth = 2;
      ctx.fillRect(hx + 2, hy + 2, ts - 4, ts - 4);
      ctx.strokeRect(hx + 2, hy + 2, ts - 4, ts - 4);
    } else {
      const machineTool = hover.tool as MachineType;
      const footprint = getMachineFootprint(machineTool, hover.x, hover.y, hover.dir);
      const valid = canPlaceMachine(state, machineTool, hover.x, hover.y, hover.dir, true);

      for (const f of footprint) {
        if (!inBounds(f.x, f.y)) continue;
        const hx = m.originX + f.x * ts;
        const hy = m.originY + f.y * ts;
        ctx.fillStyle = valid ? 'rgba(56, 189, 248, 0.18)' : 'rgba(239, 68, 68, 0.26)';
        ctx.strokeStyle = valid ? '#38BDF8' : '#EF4444';
        ctx.lineWidth = 2;
        ctx.fillRect(hx + 2, hy + 2, ts - 4, ts - 4);
        ctx.strokeRect(hx + 2, hy + 2, ts - 4, ts - 4);
      }

      // Draw directional ghost arrow(s)
      const cx = m.originX + (hover.x + 0.5) * ts;
      const cy = m.originY + (hover.y + 0.5) * ts;
      drawMiniArrow(ctx, cx, cy, hover.dir, ts * 0.28, valid ? '#FACC15' : '#F87171');

      // Show dye / top side inlet guide arrows for painter & stacker
      if (machineTool === 'painter' && valid) {
        const side1 = rotateCW(hover.dir);
        const side2 = ((hover.dir + 3) % 4) as Dir;
        drawMiniArrow(
          ctx,
          cx + DIR_DX[side1] * ts * 0.42,
          cy + DIR_DY[side1] * ts * 0.42,
          ((side1 + 2) % 4) as Dir,
          ts * 0.14,
          '#C084FC'
        );
        drawMiniArrow(
          ctx,
          cx + DIR_DX[side2] * ts * 0.42,
          cy + DIR_DY[side2] * ts * 0.42,
          ((side2 + 2) % 4) as Dir,
          ts * 0.14,
          '#C084FC'
        );
      } else if (machineTool === 'stacker' && valid) {
        const sec = getSecondaryCoord('stacker', hover.x, hover.y, hover.dir)!;
        const scx = m.originX + (sec.x + 0.5) * ts;
        const scy = m.originY + (sec.y + 0.5) * ts;
        const side1 = rotateCW(hover.dir);
        const side2 = ((hover.dir + 3) % 4) as Dir;
        drawMiniArrow(
          ctx,
          scx + DIR_DX[side1] * ts * 0.42,
          scy + DIR_DY[side1] * ts * 0.42,
          ((side1 + 2) % 4) as Dir,
          ts * 0.14,
          '#34D399'
        );
        drawMiniArrow(
          ctx,
          scx + DIR_DX[side2] * ts * 0.42,
          scy + DIR_DY[side2] * ts * 0.42,
          ((side2 + 2) % 4) as Dir,
          ts * 0.14,
          '#34D399'
        );
      }
    }
    ctx.restore();
  }

  // 11. Particles & Floating Notices
  for (const p of state.particles) {
    const a = p.life / p.maxLife;
    ctx.fillStyle = p.color;
    ctx.globalAlpha = a;
    ctx.beginPath();
    ctx.arc(m.originX + p.x * ts, m.originY + p.y * ts, p.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (const n of state.notices) {
    const a = Math.min(1, (n.life / n.maxLife) * 1.4);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = n.color;
    ctx.font = `700 ${Math.max(10, Math.floor(ts * 0.28))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText(n.text, m.originX + n.x * ts, m.originY + n.y * ts);
    ctx.restore();
  }

  return m;
}
