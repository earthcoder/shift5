import {
  ActionEvent,
  BELT_TICKS,
  BLUEPRINT_TICKS,
  CUTTER_TICKS,
  DIR_DX,
  DIR_DY,
  Dir,
  GRID_H,
  GRID_W,
  GridCell,
  ItemSlot,
  LevelConfig,
  MachineType,
  PAINTER_TICKS,
  ROTATOR_TICKS,
  SHIFT_DURATION_TICKS,
  SPAWN_INTERVAL_TICKS,
  SPLITTER_TICKS,
  STACKER_TICKS,
  ShapeItem,
  SimState,
  TRASH_TICKS,
  TileEntity,
  isPerpendicular,
  oppositeDir,
  rotateCCW,
  rotateCW,
} from './types';
import {
  COLOR_HEX,
  cloneShape,
  cutShape,
  paintShape,
  rotateShape,
  shapesMatch,
  stackShapes,
} from './shapes';

export function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

export function inBounds(x: number, y: number): boolean {
  return x >= 0 && x < GRID_W && y >= 0 && y < GRID_H;
}

export function getSecondaryCoord(
  type: MachineType,
  x: number,
  y: number,
  dir: Dir
): { x: number; y: number } | null {
  if (type === 'cutter') {
    const side = rotateCW(dir);
    return { x: x + DIR_DX[side], y: y + DIR_DY[side] };
  }
  if (type === 'stacker') {
    return { x: x + DIR_DX[dir], y: y + DIR_DY[dir] };
  }
  return null;
}

export function getMachineFootprint(
  type: MachineType,
  x: number,
  y: number,
  dir: Dir
): { x: number; y: number; isSecondary: boolean }[] {
  const res = [{ x, y, isSecondary: false }];
  const sec = getSecondaryCoord(type, x, y, dir);
  if (sec) res.push({ x: sec.x, y: sec.y, isSecondary: true });
  return res;
}

export function createSimState(level: LevelConfig): SimState {
  const grid: GridCell[][] = [];
  for (let y = 0; y < GRID_H; y++) {
    const row: GridCell[] = [];
    for (let x = 0; x < GRID_W; x++) {
      row.push({ pillar: false, entityAnchor: null, isSecondary: false });
    }
    grid.push(row);
  }
  for (const p of level.pillars) {
    if (inBounds(p.x, p.y)) {
      grid[p.y][p.x].pillar = true;
    }
  }

  return {
    level,
    phase: 'blueprint',
    tick: 0,
    blueprintTick: 0,
    quotaTick: null,
    grid,
    entities: new Map(),
    portCooldowns: level.ports.map(() => 0),
    portBuffers: level.ports.map(() => null),
    hoppers: level.hoppers.map((h) => ({
      id: h.id,
      delivered: 0,
      rejected: 0,
      lastEventTick: -100,
      lastEventOk: true,
    })),
    nextItemId: 1,
    nextEntityId: 1,
    actionLog: [],
    particles: [],
    notices: [],
    totalDelivered: 0,
    totalRejected: 0,
  };
}

export function getEntityAt(state: SimState, x: number, y: number): TileEntity | null {
  if (!inBounds(x, y)) return null;
  const anchor = state.grid[y][x].entityAnchor;
  if (!anchor) return null;
  return state.entities.get(keyOf(anchor.x, anchor.y)) ?? null;
}

export function canPlaceMachine(
  state: SimState,
  type: MachineType,
  x: number,
  y: number,
  dir: Dir,
  allowReplaceBelts = false
): boolean {
  const footprint = getMachineFootprint(type, x, y, dir);
  for (const cell of footprint) {
    if (!inBounds(cell.x, cell.y)) return false;
    const g = state.grid[cell.y][cell.x];
    if (g.pillar) return false;
    if (g.entityAnchor) {
      if (!allowReplaceBelts) return false;
      const existing = state.entities.get(keyOf(g.entityAnchor.x, g.entityAnchor.y));
      if (!existing || existing.type !== 'belt') return false;
    }
  }
  return true;
}

function removeEntityInternal(state: SimState, anchorX: number, anchorY: number): boolean {
  const k = keyOf(anchorX, anchorY);
  const ent = state.entities.get(k);
  if (!ent) return false;
  const footprint = getMachineFootprint(ent.type, ent.x, ent.y, ent.dir);
  for (const c of footprint) {
    if (inBounds(c.x, c.y)) {
      state.grid[c.y][c.x].entityAnchor = null;
      state.grid[c.y][c.x].isSecondary = false;
    }
  }
  state.entities.delete(k);
  return true;
}

function placeEntityInternal(
  state: SimState,
  type: MachineType,
  x: number,
  y: number,
  dir: Dir,
  dir2?: Dir
): TileEntity | null {
  const footprint = getMachineFootprint(type, x, y, dir);
  // Check bounds & pillars first
  for (const c of footprint) {
    if (!inBounds(c.x, c.y) || state.grid[c.y][c.x].pillar) return null;
  }
  // Remove any overlapping existing entities cleanly
  for (const c of footprint) {
    const anchor = state.grid[c.y][c.x].entityAnchor;
    if (anchor) {
      removeEntityInternal(state, anchor.x, anchor.y);
    }
  }

  const ent: TileEntity = {
    id: state.nextEntityId++,
    type,
    x,
    y,
    dir,
    dir2,
    slotA: null,
    slotB: null,
    outA: null,
    outB: null,
    workProgress: 0,
    toggle: 0,
    pulse: 0,
  };
  state.entities.set(keyOf(x, y), ent);
  for (const c of footprint) {
    state.grid[c.y][c.x].entityAnchor = { x, y };
    state.grid[c.y][c.x].isSecondary = c.isSecondary;
  }
  return ent;
}

export interface ActionResult {
  changed: boolean;
  kind?: 'place' | 'bridge' | 'rotate' | 'delete' | 'start_shift';
}

export function applyAction(
  state: SimState,
  action: Omit<ActionEvent, 'tick' | 'phase'>,
  recordLog = true
): ActionResult {
  const currentTick = state.phase === 'blueprint' ? state.blueprintTick : state.tick;
  const phaseTag: 'blueprint' | 'live' = state.phase === 'blueprint' ? 'blueprint' : 'live';

  if (action.type === 'start_shift') {
    if (state.phase === 'blueprint') {
      state.phase = 'live';
      if (recordLog) {
        state.actionLog.push({
          ...action,
          tick: currentTick,
          phase: phaseTag,
        });
      }
      return { changed: true, kind: 'start_shift' };
    }
    return { changed: false };
  }

  if (!inBounds(action.x, action.y)) return { changed: false };

  if (action.type === 'delete') {
    const existing = getEntityAt(state, action.x, action.y);
    if (!existing) return { changed: false };
    removeEntityInternal(state, existing.x, existing.y);
    if (recordLog) {
      state.actionLog.push({
        tick: currentTick,
        phase: phaseTag,
        type: 'delete',
        x: existing.x,
        y: existing.y,
        dir: existing.dir,
      });
    }
    spawnBurst(state, existing.x + 0.5, existing.y + 0.5, '#94A3B8', 6);
    return { changed: true, kind: 'delete' };
  }

  if (action.type === 'rotate') {
    const existing = getEntityAt(state, action.x, action.y);
    if (!existing) return { changed: false };
    const nextDir = rotateCW(existing.dir);
    if (existing.type === 'bridge' && existing.dir2 !== undefined) {
      existing.dir = nextDir;
      existing.dir2 = rotateCW(existing.dir2);
      if (recordLog) {
        state.actionLog.push({
          tick: currentTick,
          phase: phaseTag,
          type: 'rotate',
          x: existing.x,
          y: existing.y,
          dir: nextDir,
        });
      }
      return { changed: true, kind: 'rotate' };
    }

    // For 2-tile machines, verify rotated secondary footprint fits without hitting pillars or other machines
    const sec = getSecondaryCoord(existing.type, existing.x, existing.y, nextDir);
    if (sec) {
      if (!inBounds(sec.x, sec.y) || state.grid[sec.y][sec.x].pillar) {
        return { changed: false };
      }
      const other = getEntityAt(state, sec.x, sec.y);
      if (other && other.id !== existing.id) {
        return { changed: false };
      }
    }

    // Clear old footprint, update dir, set new footprint
    const oldFoot = getMachineFootprint(existing.type, existing.x, existing.y, existing.dir);
    for (const c of oldFoot) {
      state.grid[c.y][c.x].entityAnchor = null;
      state.grid[c.y][c.x].isSecondary = false;
    }
    existing.dir = nextDir;
    const newFoot = getMachineFootprint(existing.type, existing.x, existing.y, existing.dir);
    for (const c of newFoot) {
      state.grid[c.y][c.x].entityAnchor = { x: existing.x, y: existing.y };
      state.grid[c.y][c.x].isSecondary = c.isSecondary;
    }
    if (recordLog) {
      state.actionLog.push({
        tick: currentTick,
        phase: phaseTag,
        type: 'rotate',
        x: existing.x,
        y: existing.y,
        dir: nextDir,
      });
    }
    return { changed: true, kind: 'rotate' };
  }

  if (action.type === 'bridge') {
    const g = state.grid[action.y][action.x];
    if (g.pillar) return { changed: false };
    const prev = getEntityAt(state, action.x, action.y);
    const preservedSlot = prev && prev.type === 'belt' ? prev.slotA : null;
    const d1 = action.dir;
    const d2 = action.dir2 ?? rotateCW(d1);
    const ent = placeEntityInternal(state, 'bridge', action.x, action.y, d1, d2);
    if (!ent) return { changed: false };
    if (preservedSlot) ent.slotA = preservedSlot;
    if (recordLog) {
      state.actionLog.push({
        tick: currentTick,
        phase: phaseTag,
        type: 'bridge',
        x: action.x,
        y: action.y,
        dir: d1,
        dir2: d2,
        tool: 'bridge',
      });
    }
    spawnBurst(state, action.x + 0.5, action.y + 0.5, '#38BDF8', 7);
    return { changed: true, kind: 'bridge' };
  }

  if (action.type === 'place' && action.tool) {
    const tool = action.tool;
    const existing = getEntityAt(state, action.x, action.y);

    // Avoid redundant no-op overwrite of identical machine+dir
    if (
      existing &&
      existing.type === tool &&
      existing.x === action.x &&
      existing.y === action.y &&
      existing.dir === action.dir
    ) {
      return { changed: false };
    }

    // Preserve live item riding on a belt when reorienting it into a corner
    const preservedBeltSlot =
      tool === 'belt' &&
      existing &&
      existing.type === 'belt' &&
      existing.x === action.x &&
      existing.y === action.y
        ? existing.slotA
        : null;

    // Check footprint validity (allow belts on empty or existing belts; allow machines on empty or belts)
    const footprint = getMachineFootprint(tool, action.x, action.y, action.dir);
    for (const c of footprint) {
      if (!inBounds(c.x, c.y) || state.grid[c.y][c.x].pillar) {
        return { changed: false };
      }
      const occ = getEntityAt(state, c.x, c.y);
      if (occ) {
        // Don't accidentally bulldoze complex machines when dragging belts
        if (tool === 'belt' && occ.type !== 'belt') {
          return { changed: false };
        }
        // For machines, allow overwriting belts, or overwriting same anchor if different tool
        if (tool !== 'belt' && occ.type !== 'belt' && !(occ.x === action.x && occ.y === action.y)) {
          return { changed: false };
        }
      }
    }

    const ent = placeEntityInternal(state, tool, action.x, action.y, action.dir);
    if (!ent) return { changed: false };
    if (preservedBeltSlot) ent.slotA = preservedBeltSlot;
    if (recordLog) {
      state.actionLog.push({
        tick: currentTick,
        phase: phaseTag,
        type: 'place',
        x: action.x,
        y: action.y,
        dir: action.dir,
        tool,
      });
    }
    return { changed: true, kind: 'place' };
  }

  return { changed: false };
}

export function spawnBurst(
  state: SimState,
  x: number,
  y: number,
  color: string,
  count: number
): void {
  if (state.particles.length > 140) return;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (i % 2) * 0.3;
    const speed = 0.04 + ((i * 19) % 10) * 0.008;
    state.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      color,
      life: 14,
      maxLife: 14,
      size: 2.2 + (i % 3) * 0.9,
    });
  }
}

function addNotice(state: SimState, x: number, y: number, text: string, color: string): void {
  if (state.notices.length > 8) state.notices.shift();
  state.notices.push({
    x,
    y,
    text,
    color,
    life: 24,
    maxLife: 24,
  });
}

export interface TickEvents {
  delivered: number;
  rejected: number;
  quotaJustMet: boolean;
  shiftJustStarted: boolean;
  shiftJustEnded: boolean;
}

/**
 * Check if a tile at (tx, ty) can accept an incoming item moving in direction `fromDir`.
 * Returns a string tag indicating which slot accepts it, or null if blocked/incompatible.
 */
function getAcceptSlot(
  state: SimState,
  tx: number,
  ty: number,
  fromDir: Dir
): { target: 'hopper'; hopperIdx: number } | { target: 'entity'; ent: TileEntity; slot: 'A' | 'B' } | null {
  // Check right-wall Output Hoppers
  if (tx === GRID_W && fromDir === 1) {
    const idx = state.level.hoppers.findIndex((h) => h.y === ty);
    if (idx !== -1) return { target: 'hopper', hopperIdx: idx };
    return null;
  }

  if (!inBounds(tx, ty)) return null;
  const cell = state.grid[ty][tx];
  if (cell.pillar || !cell.entityAnchor) return null;
  const ent = state.entities.get(keyOf(cell.entityAnchor.x, cell.entityAnchor.y));
  if (!ent) return null;

  switch (ent.type) {
    case 'belt': {
      // Never accept head-on into its own output face
      if (fromDir === oppositeDir(ent.dir)) return null;
      if (ent.slotA === null) return { target: 'entity', ent, slot: 'A' };
      return null;
    }
    case 'bridge': {
      if (fromDir === ent.dir && ent.slotA === null) {
        return { target: 'entity', ent, slot: 'A' };
      }
      if (ent.dir2 !== undefined && fromDir === ent.dir2 && ent.slotB === null) {
        return { target: 'entity', ent, slot: 'B' };
      }
      return null;
    }
    case 'splitter': {
      if (fromDir === oppositeDir(ent.dir)) return null;
      if (ent.slotA === null) return { target: 'entity', ent, slot: 'A' };
      return null;
    }
    case 'rotator': {
      if (fromDir !== ent.dir) return null;
      if (ent.slotA === null) return { target: 'entity', ent, slot: 'A' };
      return null;
    }
    case 'cutter': {
      // Accepts from back of either primary or secondary tile
      if (fromDir !== ent.dir) return null;
      if (ent.slotA === null) return { target: 'entity', ent, slot: 'A' };
      return null;
    }
    case 'painter': {
      // Back = shape (slotA), perpendicular sides = dye/color (slotB)
      if (fromDir === ent.dir && ent.slotA === null) {
        return { target: 'entity', ent, slot: 'A' };
      }
      if (isPerpendicular(fromDir, ent.dir) && ent.slotB === null) {
        return { target: 'entity', ent, slot: 'B' };
      }
      return null;
    }
    case 'stacker': {
      const isPrimary = !cell.isSecondary;
      // Back of primary tile = Base shape (slotA)
      if (isPrimary && fromDir === ent.dir && ent.slotA === null) {
        return { target: 'entity', ent, slot: 'A' };
      }
      // Perpendicular side of secondary tile = Top shape (slotB)
      if (!isPrimary && isPerpendicular(fromDir, ent.dir) && ent.slotB === null) {
        return { target: 'entity', ent, slot: 'B' };
      }
      return null;
    }
    case 'trash': {
      if (ent.slotA === null) return { target: 'entity', ent, slot: 'A' };
      return null;
    }
  }
}

/** Check whether a neighbor tile is structurally compatible as an output target (ignoring current occupancy) */
function isCompatibleReceiver(state: SimState, tx: number, ty: number, fromDir: Dir): boolean {
  if (tx === GRID_W && fromDir === 1) {
    return state.level.hoppers.some((h) => h.y === ty);
  }
  if (!inBounds(tx, ty)) return false;
  const cell = state.grid[ty][tx];
  if (cell.pillar || !cell.entityAnchor) return false;
  const ent = state.entities.get(keyOf(cell.entityAnchor.x, cell.entityAnchor.y));
  if (!ent) return false;

  switch (ent.type) {
    case 'belt':
    case 'splitter':
      return fromDir !== oppositeDir(ent.dir);
    case 'bridge':
      return fromDir === ent.dir || fromDir === ent.dir2;
    case 'rotator':
    case 'cutter':
      return fromDir === ent.dir;
    case 'painter':
      return fromDir === ent.dir || isPerpendicular(fromDir, ent.dir);
    case 'stacker':
      return (!cell.isSecondary && fromDir === ent.dir) || (cell.isSecondary && isPerpendicular(fromDir, ent.dir));
    case 'trash':
      return true;
  }
}

function getSlotDuration(type: MachineType): number {
  switch (type) {
    case 'belt':
    case 'bridge':
      return BELT_TICKS;
    case 'splitter':
      return SPLITTER_TICKS;
    case 'rotator':
      return ROTATOR_TICKS;
    case 'trash':
      return TRASH_TICKS;
    default:
      return 1;
  }
}

function deliverItem(
  state: SimState,
  target: NonNullable<ReturnType<typeof getAcceptSlot>>,
  shape: ShapeItem,
  fromX: number,
  fromY: number,
  events: TickEvents
): void {
  if (target.target === 'hopper') {
    const cfg = state.level.hoppers[target.hopperIdx];
    const rt = state.hoppers[target.hopperIdx];
    const ok = shapesMatch(shape, cfg.target);
    rt.lastEventTick = state.tick;
    rt.lastEventOk = ok;
    if (ok) {
      rt.delivered++;
      state.totalDelivered++;
      events.delivered++;
      spawnBurst(state, GRID_W - 0.15, cfg.y + 0.5, '#10B981', 10);
    } else {
      rt.rejected++;
      state.totalRejected++;
      events.rejected++;
      spawnBurst(state, GRID_W - 0.15, cfg.y + 0.5, '#EF4444', 6);
      addNotice(state, GRID_W - 1.2, cfg.y + 0.5, 'Mismatch', '#F87171');
    }
    return;
  }

  const { ent, slot } = target;
  const itemSlot: ItemSlot = {
    shape,
    progress: 0,
    duration: getSlotDuration(ent.type),
    fromX,
    fromY,
    movedThisTick: true,
  };
  if (slot === 'A') {
    ent.slotA = itemSlot;
  } else {
    ent.slotB = itemSlot;
  }
}

/**
 * Advances the simulation by exactly 1 deterministic tick (100ms at 1x).
 */
export function stepTick(state: SimState): TickEvents {
  const events: TickEvents = {
    delivered: 0,
    rejected: 0,
    quotaJustMet: false,
    shiftJustStarted: false,
    shiftJustEnded: false,
  };

  // Update visual particles & floating notices in all active phases
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.vx *= 0.88;
    p.vy *= 0.88;
    p.life--;
    if (p.life <= 0) state.particles.splice(i, 1);
  }
  for (let i = state.notices.length - 1; i >= 0; i--) {
    const n = state.notices[i];
    n.y -= 0.03;
    n.life--;
    if (n.life <= 0) state.notices.splice(i, 1);
  }

  if (state.phase === 'finished') {
    return events;
  }

  // Blueprint Phase countdown (45 seconds)
  if (state.phase === 'blueprint') {
    state.blueprintTick++;
    if (state.blueprintTick >= BLUEPRINT_TICKS) {
      state.phase = 'live';
      events.shiftJustStarted = true;
    }
    return events;
  }

  // Live / Overtime Shift tick
  state.tick++;

  const entityList = Array.from(state.entities.values());

  // Phase 1: Reset per-tick move flags, advance timers & internal machine crafts
  for (const ent of entityList) {
    if (ent.pulse > 0) ent.pulse--;
    if (ent.slotA) ent.slotA.movedThisTick = false;
    if (ent.slotB) ent.slotB.movedThisTick = false;
    if (ent.outA) ent.outA.movedThisTick = false;
    if (ent.outB) ent.outB.movedThisTick = false;

    switch (ent.type) {
      case 'belt':
      case 'splitter': {
        if (ent.slotA && ent.slotA.progress < ent.slotA.duration) {
          ent.slotA.progress++;
        }
        break;
      }
      case 'bridge': {
        if (ent.slotA && ent.slotA.progress < ent.slotA.duration) {
          ent.slotA.progress++;
        }
        if (ent.slotB && ent.slotB.progress < ent.slotB.duration) {
          ent.slotB.progress++;
        }
        break;
      }
      case 'rotator': {
        if (ent.slotA && !ent.outA) {
          ent.workProgress++;
          if (ent.workProgress >= ROTATOR_TICKS) {
            const rotated = rotateShape(ent.slotA.shape, state.nextItemId++);
            ent.outA = {
              shape: rotated,
              progress: 1,
              duration: 1,
              fromX: ent.x,
              fromY: ent.y,
              movedThisTick: false,
            };
            ent.slotA = null;
            ent.workProgress = 0;
            ent.pulse = 4;
          }
        }
        break;
      }
      case 'cutter': {
        if (ent.slotA && !ent.outA && !ent.outB) {
          ent.workProgress++;
          if (ent.workProgress >= CUTTER_TICKS) {
            const [leftHalf, rightHalf] = cutShape(
              ent.slotA.shape,
              state.nextItemId++,
              state.nextItemId++
            );
            const sec = getSecondaryCoord('cutter', ent.x, ent.y, ent.dir)!;
            ent.outA = {
              shape: leftHalf,
              progress: 1,
              duration: 1,
              fromX: ent.x,
              fromY: ent.y,
              movedThisTick: false,
            };
            ent.outB = {
              shape: rightHalf,
              progress: 1,
              duration: 1,
              fromX: sec.x,
              fromY: sec.y,
              movedThisTick: false,
            };
            ent.slotA = null;
            ent.workProgress = 0;
            ent.pulse = 5;
          }
        }
        break;
      }
      case 'painter': {
        if (ent.slotA && ent.slotB && !ent.outA) {
          ent.workProgress++;
          if (ent.workProgress >= PAINTER_TICKS) {
            const painted = paintShape(ent.slotA.shape, ent.slotB.shape, state.nextItemId++);
            ent.outA = {
              shape: painted,
              progress: 1,
              duration: 1,
              fromX: ent.x,
              fromY: ent.y,
              movedThisTick: false,
            };
            ent.slotA = null;
            ent.slotB = null;
            ent.workProgress = 0;
            ent.pulse = 5;
            const c = painted.layers[0]?.color ?? 'green';
            spawnBurst(state, ent.x + 0.5, ent.y + 0.5, COLOR_HEX[c], 4);
          }
        }
        break;
      }
      case 'stacker': {
        if (ent.slotA && ent.slotB && !ent.outA) {
          ent.workProgress++;
          if (ent.workProgress >= STACKER_TICKS) {
            const stacked = stackShapes(ent.slotA.shape, ent.slotB.shape, state.nextItemId++);
            const sec = getSecondaryCoord('stacker', ent.x, ent.y, ent.dir)!;
            ent.outA = {
              shape: stacked,
              progress: 1,
              duration: 1,
              fromX: sec.x,
              fromY: sec.y,
              movedThisTick: false,
            };
            ent.slotA = null;
            ent.slotB = null;
            ent.workProgress = 0;
            ent.pulse = 6;
            spawnBurst(state, sec.x + 0.5, sec.y + 0.5, '#F59E0B', 5);
          }
        }
        break;
      }
      case 'trash': {
        if (ent.slotA) {
          ent.workProgress++;
          if (ent.workProgress >= TRASH_TICKS) {
            ent.slotA = null;
            ent.workProgress = 0;
            ent.pulse = 4;
            spawnBurst(state, ent.x + 0.5, ent.y + 0.5, '#F97316', 4);
          }
        }
        break;
      }
    }
  }

  // Phase 2: Iterative lockstep handoffs (resolves full conveyor chains in the same tick)
  for (let pass = 0; pass < 4; pass++) {
    let anyMoved = false;

    for (const ent of entityList) {
      if (ent.type === 'belt') {
        if (ent.slotA && !ent.slotA.movedThisTick && ent.slotA.progress >= ent.slotA.duration) {
          const tx = ent.x + DIR_DX[ent.dir];
          const ty = ent.y + DIR_DY[ent.dir];
          const acc = getAcceptSlot(state, tx, ty, ent.dir);
          if (acc) {
            deliverItem(state, acc, ent.slotA.shape, ent.x, ent.y, events);
            ent.slotA = null;
            anyMoved = true;
          }
        }
      } else if (ent.type === 'bridge') {
        if (ent.slotA && !ent.slotA.movedThisTick && ent.slotA.progress >= ent.slotA.duration) {
          const tx = ent.x + DIR_DX[ent.dir];
          const ty = ent.y + DIR_DY[ent.dir];
          const acc = getAcceptSlot(state, tx, ty, ent.dir);
          if (acc) {
            deliverItem(state, acc, ent.slotA.shape, ent.x, ent.y, events);
            ent.slotA = null;
            anyMoved = true;
          }
        }
        if (
          ent.dir2 !== undefined &&
          ent.slotB &&
          !ent.slotB.movedThisTick &&
          ent.slotB.progress >= ent.slotB.duration
        ) {
          const tx = ent.x + DIR_DX[ent.dir2];
          const ty = ent.y + DIR_DY[ent.dir2];
          const acc = getAcceptSlot(state, tx, ty, ent.dir2);
          if (acc) {
            deliverItem(state, acc, ent.slotB.shape, ent.x, ent.y, events);
            ent.slotB = null;
            anyMoved = true;
          }
        }
      } else if (ent.type === 'splitter') {
        if (ent.slotA && !ent.slotA.movedThisTick && ent.slotA.progress >= ent.slotA.duration) {
          // Determine entry direction so we don't bounce item backwards
          const dx = ent.x - ent.slotA.fromX;
          const dy = ent.y - ent.slotA.fromY;
          let inDir: Dir | null = null;
          if (dx === 1) inDir = 1;
          else if (dx === -1) inDir = 3;
          else if (dy === 1) inDir = 2;
          else if (dy === -1) inDir = 0;

          const baseDirs: Dir[] = [rotateCCW(ent.dir), ent.dir, rotateCW(ent.dir)];
          const candidateDirs = baseDirs.filter((d) => {
            if (inDir !== null && d === oppositeDir(inDir)) return false;
            return isCompatibleReceiver(state, ent.x + DIR_DX[d], ent.y + DIR_DY[d], d);
          });

          if (candidateDirs.length > 0) {
            const startIdx = ent.toggle % candidateDirs.length;
            let sent = false;
            for (let offset = 0; offset < candidateDirs.length; offset++) {
              const d = candidateDirs[(startIdx + offset) % candidateDirs.length];
              const acc = getAcceptSlot(state, ent.x + DIR_DX[d], ent.y + DIR_DY[d], d);
              if (acc) {
                deliverItem(state, acc, ent.slotA.shape, ent.x, ent.y, events);
                ent.slotA = null;
                ent.toggle = (startIdx + offset + 1) % candidateDirs.length;
                ent.pulse = 3;
                anyMoved = true;
                sent = true;
                break;
              }
            }
            if (!sent) {
              // Wait cleanly until next tick
            }
          }
        }
      } else if (ent.type === 'rotator' || ent.type === 'painter') {
        if (ent.outA && !ent.outA.movedThisTick) {
          const tx = ent.x + DIR_DX[ent.dir];
          const ty = ent.y + DIR_DY[ent.dir];
          const acc = getAcceptSlot(state, tx, ty, ent.dir);
          if (acc) {
            deliverItem(state, acc, ent.outA.shape, ent.x, ent.y, events);
            ent.outA = null;
            anyMoved = true;
          }
        }
      } else if (ent.type === 'cutter') {
        if (ent.outA && !ent.outA.movedThisTick) {
          const tx = ent.x + DIR_DX[ent.dir];
          const ty = ent.y + DIR_DY[ent.dir];
          const acc = getAcceptSlot(state, tx, ty, ent.dir);
          if (acc) {
            deliverItem(state, acc, ent.outA.shape, ent.x, ent.y, events);
            ent.outA = null;
            anyMoved = true;
          }
        }
        if (ent.outB && !ent.outB.movedThisTick) {
          const sec = getSecondaryCoord('cutter', ent.x, ent.y, ent.dir)!;
          const tx = sec.x + DIR_DX[ent.dir];
          const ty = sec.y + DIR_DY[ent.dir];
          const acc = getAcceptSlot(state, tx, ty, ent.dir);
          if (acc) {
            deliverItem(state, acc, ent.outB.shape, sec.x, sec.y, events);
            ent.outB = null;
            anyMoved = true;
          }
        }
      } else if (ent.type === 'stacker') {
        if (ent.outA && !ent.outA.movedThisTick) {
          const sec = getSecondaryCoord('stacker', ent.x, ent.y, ent.dir)!;
          const tx = sec.x + DIR_DX[ent.dir];
          const ty = sec.y + DIR_DY[ent.dir];
          const acc = getAcceptSlot(state, tx, ty, ent.dir);
          if (acc) {
            deliverItem(state, acc, ent.outA.shape, sec.x, sec.y, events);
            ent.outA = null;
            anyMoved = true;
          }
        }
      }
    }

    if (!anyMoved) break;
  }

  // Phase 3: Input Ports spawn raw resources every 10 simulation ticks
  for (let i = 0; i < state.level.ports.length; i++) {
    const port = state.level.ports[i];
    if (state.portCooldowns[i] > 0) {
      state.portCooldowns[i]--;
    }
    if (state.portCooldowns[i] === 0 && !state.portBuffers[i]) {
      state.portBuffers[i] = cloneShape(port.shape, state.nextItemId++);
      state.portCooldowns[i] = SPAWN_INTERVAL_TICKS;
    }
    const buffered = state.portBuffers[i];
    if (buffered) {
      const acc = getAcceptSlot(state, 0, port.y, 1);
      if (acc) {
        deliverItem(state, acc, buffered, -1, port.y, events);
        state.portBuffers[i] = null;
      }
    }
  }

  // Phase 4: Check quota completion & 5-minute clock expiration
  if (state.quotaTick === null) {
    const allMet = state.level.hoppers.every(
      (h, idx) => state.hoppers[idx].delivered >= h.quota
    );
    if (allMet) {
      state.quotaTick = state.tick;
      state.phase = 'overtime';
      events.quotaJustMet = true;
    }
  }

  if (state.tick >= SHIFT_DURATION_TICKS) {
    state.phase = 'finished';
    events.shiftJustEnded = true;
  }

  return events;
}

/**
 * Generates a Wordle-style compact 8x7 emoji grid representing the player's 16x14 factory layout
 * plus completion summary for clipboard sharing.
 */
export function buildShareText(state: SimState): string {
  const { level, quotaTick, totalDelivered } = state;
  const rows: string[] = [];
  for (let by = 0; by < 7; by++) {
    let line = '';
    for (let bx = 0; bx < 8; bx++) {
      // Sample 2x2 block for highest-priority tile
      let icon = '⬛';
      let priority = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const x = bx * 2 + dx;
          const y = by * 2 + dy;
          const cell = state.grid[y][x];
          if (cell.pillar && priority < 1) {
            icon = '🪨';
            priority = 1;
          }
          const ent = getEntityAt(state, x, y);
          if (ent) {
            if (ent.type === 'belt' && priority < 2) {
              icon = '🟦';
              priority = 2;
            } else if ((ent.type === 'bridge' || ent.type === 'splitter') && priority < 3) {
              icon = '🟨';
              priority = 3;
            } else if (ent.type === 'trash' && priority < 3) {
              icon = '🟥';
              priority = 3;
            } else if (
              (ent.type === 'cutter' ||
                ent.type === 'rotator' ||
                ent.type === 'painter' ||
                ent.type === 'stacker') &&
              priority < 4
            ) {
              icon = '🟧';
              priority = 4;
            }
          }
        }
      }
      line += icon;
    }
    rows.push(line);
  }

  const timeStr =
    quotaTick !== null
      ? `${String(Math.floor(quotaTick / 600)).padStart(2, '0')}:${String(
          Math.floor((quotaTick % 600) / 10)
        ).padStart(2, '0')}.${quotaTick % 10}`
      : 'DNF';

  const totalQuota = level.hoppers.reduce((sum, h) => sum + h.quota, 0);
  return [
    `SHIFT // 5 — ${level.dateLabel}`,
    `${level.recipeTitle} · Quota ${timeStr}`,
    `Shipped: ${totalDelivered}/${totalQuota} · Machines: ${state.entities.size}`,
    '',
    ...rows,
  ].join('\n');
}
