export type Dir = 0 | 1 | 2 | 3; // 0: N, 1: E, 2: S, 3: W

export const DIR_DX: Record<Dir, number> = { 0: 0, 1: 1, 2: 0, 3: -1 };
export const DIR_DY: Record<Dir, number> = { 0: -1, 1: 0, 2: 1, 3: 0 };
export const DIR_LABELS: Record<Dir, string> = { 0: 'N', 1: 'E', 2: 'S', 3: 'W' };

export function oppositeDir(d: Dir): Dir {
  return ((d + 2) % 4) as Dir;
}

export function rotateCW(d: Dir): Dir {
  return ((d + 1) % 4) as Dir;
}

export function rotateCCW(d: Dir): Dir {
  return ((d + 3) % 4) as Dir;
}

export function isPerpendicular(a: Dir, b: Dir): boolean {
  return (a % 2) !== (b % 2);
}

export type PrimaryColor = 'red' | 'blue' | 'yellow';
export type SecondaryColor = 'orange' | 'green' | 'purple';
export type ColorName = PrimaryColor | SecondaryColor;

export type ShapeForm = 'circle' | 'square' | 'triangle';
export type ShapeHalf = 'full' | 'half';

export interface ShapeLayer {
  form: ShapeForm;
  color: ColorName;
  half: ShapeHalf;
  /** Rotation in degrees clockwise: 0, 90, 180, 270.
   * For half='half': 0 = right half, 90 = bottom half, 180 = left half, 270 = top half.
   * For full triangle: 0 = pointing N (up), 90 = E, 180 = S, 270 = W.
   * For full circle/square: normalized to 0 during recipe comparison.
   */
  rot: 0 | 90 | 180 | 270;
}

export interface ShapeItem {
  id: number;
  layers: ShapeLayer[]; // index 0 = base (bottom), index 1 = top (stacked)
}

export type MachineType =
  | 'belt'
  | 'bridge'
  | 'splitter'
  | 'cutter'
  | 'rotator'
  | 'painter'
  | 'stacker'
  | 'trash';

export type ToolType =
  | 'belt'
  | 'splitter'
  | 'cutter'
  | 'rotator'
  | 'painter'
  | 'stacker'
  | 'trash'
  | 'bulldoze';

export interface ItemSlot {
  shape: ShapeItem;
  progress: number;
  duration: number;
  fromX: number;
  fromY: number;
  movedThisTick: boolean;
}

export interface TileEntity {
  id: number;
  type: MachineType;
  x: number; // anchor x
  y: number; // anchor y
  dir: Dir;
  /** Secondary direction for smart bridges */
  dir2?: Dir;
  /** Primary item slot (or base slot for stacker / shape slot for painter / input slot for cutter) */
  slotA: ItemSlot | null;
  /** Secondary item slot (bridge lane 2, dye slot for painter, top slot for stacker, output 2 for cutter) */
  slotB: ItemSlot | null;
  /** Output buffer for machines that transform items (cutter left out, painter out, stacker out, rotator out) */
  outA: ItemSlot | null;
  /** Secondary output buffer (cutter right half out) */
  outB: ItemSlot | null;
  /** Processing timer (ticks elapsed during active craft) */
  workProgress: number;
  /** Alternator state for splitter/merger */
  toggle: number;
  /** Visual pulse counter (decays per tick) for animations */
  pulse: number;
}

export interface GridCell {
  pillar: boolean;
  /** Anchor coordinates if this cell is occupied by a machine (1x1 or part of 1x2 / 2x1) */
  entityAnchor: { x: number; y: number } | null;
  /** True if this cell is the secondary tile of a 2-tile machine (cutter or stacker) */
  isSecondary: boolean;
}

export interface PortConfig {
  id: string;
  y: number; // row on left edge (feeds into x=0)
  shape: Omit<ShapeItem, 'id'>;
  label: string;
}

export interface HopperConfig {
  id: string;
  y: number; // row on right edge (accepts from x=15)
  target: Omit<ShapeItem, 'id'>;
  quota: number;
  productName: string;
  recipeSteps: RecipeStep[];
}

export interface RecipeStep {
  machine: MachineType;
  inputs: Omit<ShapeItem, 'id'>[];
  output: Omit<ShapeItem, 'id'>;
  note: string;
}

export interface LevelConfig {
  seed: string;
  isDaily: boolean;
  dateLabel: string;
  gridW: number; // 16
  gridH: number; // 14
  ports: PortConfig[];
  hoppers: HopperConfig[];
  pillars: { x: number; y: number }[];
  recipeTitle: string;
  difficultyLabel: string;
}

export type ActionType = 'place' | 'bridge' | 'rotate' | 'delete' | 'start_shift';

export interface ActionEvent {
  tick: number;
  phase: 'blueprint' | 'live';
  type: ActionType;
  x: number;
  y: number;
  dir: Dir;
  tool?: MachineType;
  dir2?: Dir;
}

export type SimPhase = 'blueprint' | 'live' | 'overtime' | 'finished';

export interface HopperRuntime {
  id: string;
  delivered: number;
  rejected: number;
  lastEventTick: number;
  lastEventOk: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  life: number;
  maxLife: number;
  size: number;
}

export interface FloatingNotice {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface SimState {
  level: LevelConfig;
  phase: SimPhase;
  /** Ticks elapsed in live/overtime shift (0 to 3000 = 5 minutes at 10Hz) */
  tick: number;
  /** Ticks elapsed during blueprint phase (0 to 450 = 45 seconds) */
  blueprintTick: number;
  /** Tick at which all hopper quotas were first met (null if not yet reached) */
  quotaTick: number | null;
  grid: GridCell[][];
  entities: Map<string, TileEntity>;
  portCooldowns: number[];
  portBuffers: (ShapeItem | null)[];
  hoppers: HopperRuntime[];
  nextItemId: number;
  nextEntityId: number;
  actionLog: ActionEvent[];
  particles: Particle[];
  notices: FloatingNotice[];
  /** Stats for summary */
  totalDelivered: number;
  totalRejected: number;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  quotaTicks: number | null; // null = did not hit quota
  totalDelivered: number;
  machineCount: number;
  isPlayer: boolean;
  isGhostAvailable?: boolean;
  actionLog?: ActionEvent[];
  timestamp: number;
}

export interface HintTile {
  x: number;
  y: number;
  dir: Dir;
}

export const GRID_W = 16;
export const GRID_H = 14;
export const TICK_RATE = 10; // 10 ticks per second
export const BLUEPRINT_TICKS = 45 * TICK_RATE; // 45s
export const SHIFT_DURATION_TICKS = 5 * 60 * TICK_RATE; // 3000 ticks = 5:00.0
export const SPAWN_INTERVAL_TICKS = 10;
export const BELT_TICKS = 4;
export const SPLITTER_TICKS = 4;
export const ROTATOR_TICKS = 4;
export const CUTTER_TICKS = 8;
export const PAINTER_TICKS = 8;
export const STACKER_TICKS = 10;
export const TRASH_TICKS = 2;
