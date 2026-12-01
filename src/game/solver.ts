import {
  ActionEvent,
  DIR_DX,
  DIR_DY,
  Dir,
  GRID_H,
  GRID_W,
  HintTile,
  LevelConfig,
  MachineType,
  SHIFT_DURATION_TICKS,
  isPerpendicular,
} from './types';
import {
  applyAction,
  createSimState,
  getEntityAt,
  getMachineFootprint,
  inBounds,
  keyOf,
  stepTick,
} from './engine';

export interface SolvedBlueprint {
  hintTiles: HintTile[];
  actionLog: ActionEvent[];
  quotaTicks: number | null;
  totalDelivered: number;
  machineCount: number;
}

interface PlannedStep {
  x: number;
  y: number;
  dir: Dir;
  tool: MachineType;
}

/**
 * Finds a belt path from (sx, sy) to (gx, gy) avoiding pillars and machines.
 * Allows crossing perpendicular existing belts cleanly via auto-bridges!
 */
function routeBeltAStar(
  pillars: Set<string>,
  machines: Set<string>,
  belts: Map<string, Dir>,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  preferredEndDir?: Dir
): { x: number; y: number; dir: Dir }[] | null {
  if (!inBounds(sx, sy) || !inBounds(gx, gy)) return null;
  if (pillars.has(keyOf(sx, sy)) || machines.has(keyOf(sx, sy))) return null;
  if (pillars.has(keyOf(gx, gy)) || machines.has(keyOf(gx, gy))) return null;

  interface Node {
    x: number;
    y: number;
    g: number;
    f: number;
    parent: Node | null;
    inDir: Dir | null;
  }

  const open: Node[] = [
    {
      x: sx,
      y: sy,
      g: 0,
      f: Math.abs(gx - sx) + Math.abs(gy - sy),
      parent: null,
      inDir: null,
    },
  ];
  const bestG = new Map<string, number>();
  bestG.set(keyOf(sx, sy), 0);

  const dirs: Dir[] = [1, 0, 2, 3];

  while (open.length > 0) {
    let bestIdx = 0;
    for (let i = 1; i < open.length; i++) {
      if (open[i].f < open[bestIdx].f) bestIdx = i;
    }
    const cur = open.splice(bestIdx, 1)[0];
    if (cur.x === gx && cur.y === gy) {
      // Reconstruct path
      const coords: { x: number; y: number }[] = [];
      let n: Node | null = cur;
      while (n) {
        coords.push({ x: n.x, y: n.y });
        n = n.parent;
      }
      coords.reverse();
      const result: { x: number; y: number; dir: Dir }[] = [];
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        let d: Dir = preferredEndDir ?? 1;
        if (i < coords.length - 1) {
          const next = coords[i + 1];
          if (next.x > c.x) d = 1;
          else if (next.x < c.x) d = 3;
          else if (next.y > c.y) d = 2;
          else d = 0;
        }
        result.push({ x: c.x, y: c.y, dir: d });
      }
      return result;
    }

    for (const d of dirs) {
      const nx = cur.x + DIR_DX[d];
      const ny = cur.y + DIR_DY[d];
      if (!inBounds(nx, ny)) continue;
      const nk = keyOf(nx, ny);
      if (pillars.has(nk) || machines.has(nk)) continue;

      // Check existing belt collision: allow perpendicular crossing (bridge) with slight cost penalty
      let stepCost = 1;
      const existingDir = belts.get(nk);
      if (existingDir !== undefined) {
        if (!isPerpendicular(existingDir, d)) continue;
        // Don't allow bridge on the very start or end tile if another belt already occupies it
        if ((nx === gx && ny === gy) || (cur.x === sx && cur.y === sy)) continue;
        stepCost = 4;
      }
      // Slight turn penalty for cleaner straight industrial runs
      if (cur.inDir !== null && cur.inDir !== d) {
        stepCost += 0.35;
      }

      const ng = cur.g + stepCost;
      const prevBest = bestG.get(nk);
      if (prevBest === undefined || ng < prevBest) {
        bestG.set(nk, ng);
        open.push({
          x: nx,
          y: ny,
          g: ng,
          f: ng + Math.abs(gx - nx) + Math.abs(gy - ny),
          parent: cur,
          inDir: d,
        });
      }
    }
  }
  return null;
}

function findOpenSlot(
  pillars: Set<string>,
  machines: Set<string>,
  belts: Map<string, Dir>,
  tool: MachineType,
  dir: Dir,
  preferX: number,
  preferY: number,
  extraClearOffsets: [number, number][] = []
): { x: number; y: number } | null {
  let best: { x: number; y: number; dist: number } | null = null;
  for (let x = 2; x <= GRID_W - 3; x++) {
    for (let y = 1; y <= GRID_H - 2; y++) {
      const foot = getMachineFootprint(tool, x, y, dir);
      let ok = true;
      for (const f of foot) {
        if (!inBounds(f.x, f.y) || f.x < 1 || f.x > GRID_W - 2) {
          ok = false;
          break;
        }
        const k = keyOf(f.x, f.y);
        if (pillars.has(k) || machines.has(k) || belts.has(k)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const [ox, oy] of extraClearOffsets) {
        const cx = x + ox;
        const cy = y + oy;
        if (!inBounds(cx, cy)) {
          ok = false;
          break;
        }
        const ck = keyOf(cx, cy);
        if (pillars.has(ck) || machines.has(ck)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const dist = Math.abs(x - preferX) * 1.4 + Math.abs(y - preferY);
      if (!best || dist < best.dist) {
        best = { x, y, dist };
      }
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

/**
 * Deterministically solves any generated SHIFT // 5 level into a working factory layout,
 * extracts the 3-tile Blueprint Ghost Hint, and simulates the #1 Ghost Replay to get exact timings.
 */
export function solveLevelBlueprint(level: LevelConfig): SolvedBlueprint {
  const pillars = new Set(level.pillars.map((p) => keyOf(p.x, p.y)));
  const machines = new Set<string>();
  const belts = new Map<string, Dir>();
  const steps: PlannedStep[] = [];

  const reserveMachine = (tool: MachineType, x: number, y: number, dir: Dir) => {
    const foot = getMachineFootprint(tool, x, y, dir);
    for (const f of foot) machines.add(keyOf(f.x, f.y));
    steps.push({ x, y, dir, tool });
  };

  const commitPath = (path: { x: number; y: number; dir: Dir }[] | null) => {
    if (!path) return;
    for (const seg of path) {
      const k = keyOf(seg.x, seg.y);
      if (!belts.has(k)) {
        belts.set(k, seg.dir);
      }
      steps.push({ x: seg.x, y: seg.y, dir: seg.dir, tool: 'belt' });
    }
  };

  const findPort = (form: string, color: string) =>
    level.ports.find(
      (p) => p.shape.layers[0].form === form && p.shape.layers[0].color === color
    );

  let firstBeltPath: { x: number; y: number; dir: Dir }[] | null = null;

  // Solve each scenario cleanly using real machines + A* belt routing around today's pillars
  if (level.recipeTitle === 'Green Core Assembly') {
    const pBlue = findPort('square', 'blue')!;
    const pYellow = findPort('triangle', 'yellow')!;
    const pRed = findPort('circle', 'red')!;
    const h1 = level.hoppers[0];

    const painter = findOpenSlot(pillars, machines, belts, 'painter', 1, 5, pBlue.y, [
      [-1, 0],
      [0, 1],
      [1, 0],
    ]);
    if (painter) reserveMachine('painter', painter.x, painter.y, 1);

    const stacker = findOpenSlot(pillars, machines, belts, 'stacker', 1, 10, h1.y, [
      [-1, 0],
      [1, 1],
      [2, 0],
    ]);
    if (stacker) reserveMachine('stacker', stacker.x, stacker.y, 1);

    if (painter && stacker) {
      firstBeltPath = routeBeltAStar(pillars, machines, belts, 0, pBlue.y, painter.x - 1, painter.y, 1);
      commitPath(firstBeltPath);
      const dyeEntryY = pYellow.y > painter.y ? painter.y + 1 : painter.y - 1;
      const dyeDir: Dir = pYellow.y > painter.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pYellow.y, painter.x, dyeEntryY, dyeDir));
      commitPath(routeBeltAStar(pillars, machines, belts, painter.x + 1, painter.y, stacker.x - 1, stacker.y, 1));
      const topEntryY = pRed.y > stacker.y ? stacker.y + 1 : stacker.y - 1;
      const topDir: Dir = pRed.y > stacker.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pRed.y, stacker.x + 1, topEntryY, topDir));
      commitPath(routeBeltAStar(pillars, machines, belts, stacker.x + 2, stacker.y, GRID_W - 1, h1.y, 1));
    }
  } else if (level.recipeTitle === 'Orange Half-Dome Line') {
    const pRed = findPort('circle', 'red')!;
    const pYellow = findPort('triangle', 'yellow')!;
    const h1 = level.hoppers[0];

    const cutter = findOpenSlot(pillars, machines, belts, 'cutter', 1, 4, pRed.y, [
      [-1, 0],
      [1, 0],
      [1, 1],
    ]);
    if (cutter) {
      reserveMachine('cutter', cutter.x, cutter.y, 1);
      reserveMachine('trash', cutter.x + 1, cutter.y + 1, 1);
    }

    const rotator = findOpenSlot(pillars, machines, belts, 'rotator', 1, 7, cutter ? cutter.y : pRed.y, [
      [-1, 0],
      [1, 0],
    ]);
    if (rotator) reserveMachine('rotator', rotator.x, rotator.y, 1);

    const painter = findOpenSlot(pillars, machines, belts, 'painter', 1, 11, h1.y, [
      [-1, 0],
      [0, 1],
      [1, 0],
    ]);
    if (painter) reserveMachine('painter', painter.x, painter.y, 1);

    if (cutter && rotator && painter) {
      firstBeltPath = routeBeltAStar(pillars, machines, belts, 0, pRed.y, cutter.x - 1, cutter.y, 1);
      commitPath(firstBeltPath);
      commitPath(routeBeltAStar(pillars, machines, belts, cutter.x + 1, cutter.y, rotator.x - 1, rotator.y, 1));
      commitPath(routeBeltAStar(pillars, machines, belts, rotator.x + 1, rotator.y, painter.x - 1, painter.y, 1));
      const dyeY = pYellow.y > painter.y ? painter.y + 1 : painter.y - 1;
      const dyeDir: Dir = pYellow.y > painter.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pYellow.y, painter.x, dyeY, dyeDir));
      commitPath(routeBeltAStar(pillars, machines, belts, painter.x + 1, painter.y, GRID_W - 1, h1.y, 1));
    }
  } else if (level.recipeTitle === 'Dual Dye & Orient') {
    const pBlue = findPort('square', 'blue')!;
    const pRed = findPort('circle', 'red')!;
    const pYellow = findPort('triangle', 'yellow')!;
    const h1 = level.hoppers[0];
    const h2 = level.hoppers[1];

    const painter = findOpenSlot(pillars, machines, belts, 'painter', 1, 7, h1.y, [
      [-1, 0],
      [0, 1],
      [1, 0],
    ]);
    if (painter) reserveMachine('painter', painter.x, painter.y, 1);

    const rotator = findOpenSlot(pillars, machines, belts, 'rotator', 1, 7, h2.y, [
      [-1, 0],
      [1, 0],
    ]);
    if (rotator) reserveMachine('rotator', rotator.x, rotator.y, 1);

    if (painter && rotator) {
      firstBeltPath = routeBeltAStar(pillars, machines, belts, 0, pBlue.y, painter.x - 1, painter.y, 1);
      commitPath(firstBeltPath);
      const dyeY = pRed.y > painter.y ? painter.y + 1 : painter.y - 1;
      const dyeDir: Dir = pRed.y > painter.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pRed.y, painter.x, dyeY, dyeDir));
      commitPath(routeBeltAStar(pillars, machines, belts, painter.x + 1, painter.y, GRID_W - 1, h1.y, 1));
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pYellow.y, rotator.x - 1, rotator.y, 1));
      commitPath(routeBeltAStar(pillars, machines, belts, rotator.x + 1, rotator.y, GRID_W - 1, h2.y, 1));
    }
  } else if (level.recipeTitle === 'Purple Shield Stack') {
    const pBlue = findPort('square', 'blue')!;
    const pRed = findPort('circle', 'red')!;
    const pYellow = findPort('triangle', 'yellow')!;
    const h1 = level.hoppers[0];

    const painter = findOpenSlot(pillars, machines, belts, 'painter', 1, 5, pBlue.y, [
      [-1, 0],
      [0, 1],
      [1, 0],
    ]);
    if (painter) reserveMachine('painter', painter.x, painter.y, 1);

    const cutter = findOpenSlot(pillars, machines, belts, 'cutter', 1, 5, Math.min(11, pYellow.y), [
      [-1, 0],
      [1, 0],
      [1, 1],
    ]);
    if (cutter) {
      reserveMachine('cutter', cutter.x, cutter.y, 1);
      reserveMachine('trash', cutter.x + 1, cutter.y + 1, 1);
    }

    const stacker = findOpenSlot(pillars, machines, belts, 'stacker', 1, 10, h1.y, [
      [-1, 0],
      [1, 1],
      [2, 0],
    ]);
    if (stacker) reserveMachine('stacker', stacker.x, stacker.y, 1);

    if (painter && cutter && stacker) {
      firstBeltPath = routeBeltAStar(pillars, machines, belts, 0, pBlue.y, painter.x - 1, painter.y, 1);
      commitPath(firstBeltPath);
      const dyeY = pRed.y > painter.y ? painter.y + 1 : painter.y - 1;
      const dyeDir: Dir = pRed.y > painter.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pRed.y, painter.x, dyeY, dyeDir));
      commitPath(routeBeltAStar(pillars, machines, belts, painter.x + 1, painter.y, stacker.x - 1, stacker.y, 1));

      commitPath(routeBeltAStar(pillars, machines, belts, 0, pYellow.y, cutter.x - 1, cutter.y, 1));
      const topY = cutter.y > stacker.y ? stacker.y + 1 : stacker.y - 1;
      const topDir: Dir = cutter.y > stacker.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, cutter.x + 1, cutter.y, stacker.x + 1, topY, topDir));
      commitPath(routeBeltAStar(pillars, machines, belts, stacker.x + 2, stacker.y, GRID_W - 1, h1.y, 1));
    }
  } else if (level.recipeTitle === 'Green Cross-Square') {
    const pBlue = findPort('square', 'blue')!;
    const pYellow = findPort('triangle', 'yellow')!;
    const h1 = level.hoppers[0];

    const splitter = findOpenSlot(pillars, machines, belts, 'splitter', 1, 3, pYellow.y, [
      [-1, 0],
      [0, -1],
      [0, 1],
    ]);
    if (splitter) reserveMachine('splitter', splitter.x, splitter.y, 1);

    const painter = findOpenSlot(pillars, machines, belts, 'painter', 1, 6, pBlue.y, [
      [-1, 0],
      [0, 1],
      [1, 0],
    ]);
    if (painter) reserveMachine('painter', painter.x, painter.y, 1);

    const rotator = findOpenSlot(pillars, machines, belts, 'rotator', 1, 7, Math.min(11, pYellow.y + 2), [
      [-1, 0],
      [1, 0],
    ]);
    if (rotator) reserveMachine('rotator', rotator.x, rotator.y, 1);

    const stacker = findOpenSlot(pillars, machines, belts, 'stacker', 1, 11, h1.y, [
      [-1, 0],
      [1, 1],
      [2, 0],
    ]);
    if (stacker) reserveMachine('stacker', stacker.x, stacker.y, 1);

    if (splitter && painter && rotator && stacker) {
      firstBeltPath = routeBeltAStar(pillars, machines, belts, 0, pBlue.y, painter.x - 1, painter.y, 1);
      commitPath(firstBeltPath);
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pYellow.y, splitter.x - 1, splitter.y, 1));
      // Branch 1 (North out of splitter) -> Painter dye side
      const dyeY = painter.y < splitter.y ? painter.y + 1 : painter.y - 1;
      const dyeDir: Dir = painter.y < splitter.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, splitter.x, splitter.y - 1, painter.x, dyeY, dyeDir));
      // Branch 2 (South out of splitter) -> Rotator
      commitPath(routeBeltAStar(pillars, machines, belts, splitter.x, splitter.y + 1, rotator.x - 1, rotator.y, 1));
      // Painter -> Stacker base
      commitPath(routeBeltAStar(pillars, machines, belts, painter.x + 1, painter.y, stacker.x - 1, stacker.y, 1));
      // Rotator -> Stacker top
      const topY = rotator.y > stacker.y ? stacker.y + 1 : stacker.y - 1;
      const topDir: Dir = rotator.y > stacker.y ? 0 : 2;
      commitPath(routeBeltAStar(pillars, machines, belts, rotator.x + 1, rotator.y, stacker.x + 1, topY, topDir));
      // Stacker -> Hopper
      commitPath(routeBeltAStar(pillars, machines, belts, stacker.x + 2, stacker.y, GRID_W - 1, h1.y, 1));
    }
  } else {
    // Twin Spectrum Split
    const pRed = findPort('circle', 'red')!;
    const pYellow = findPort('triangle', 'yellow')!;
    const h1 = level.hoppers[0];
    const h2 = level.hoppers[1];

    const splitRed = findOpenSlot(pillars, machines, belts, 'splitter', 1, 3, pRed.y, [
      [-1, 0],
      [1, 0],
      [0, 1],
    ]);
    if (splitRed) reserveMachine('splitter', splitRed.x, splitRed.y, 1);

    const splitYel = findOpenSlot(pillars, machines, belts, 'splitter', 1, 3, pYellow.y, [
      [-1, 0],
      [1, 0],
      [0, -1],
    ]);
    if (splitYel) reserveMachine('splitter', splitYel.x, splitYel.y, 1);

    const p1 = findOpenSlot(pillars, machines, belts, 'painter', 1, 9, h1.y, [
      [-1, 0],
      [0, 1],
      [1, 0],
    ]);
    if (p1) reserveMachine('painter', p1.x, p1.y, 1);

    const p2 = findOpenSlot(pillars, machines, belts, 'painter', 1, 9, h2.y, [
      [-1, 0],
      [0, -1],
      [1, 0],
    ]);
    if (p2) reserveMachine('painter', p2.x, p2.y, 1);

    if (splitRed && splitYel && p1 && p2) {
      firstBeltPath = routeBeltAStar(pillars, machines, belts, 0, pRed.y, splitRed.x - 1, splitRed.y, 1);
      commitPath(firstBeltPath);
      commitPath(routeBeltAStar(pillars, machines, belts, 0, pYellow.y, splitYel.x - 1, splitYel.y, 1));
      // Red straight -> p1 back; Red south -> p2 north side
      commitPath(routeBeltAStar(pillars, machines, belts, splitRed.x + 1, splitRed.y, p1.x - 1, p1.y, 1));
      commitPath(routeBeltAStar(pillars, machines, belts, splitRed.x, splitRed.y + 1, p2.x, p2.y - 1, 2));
      // Yellow straight -> p2 back; Yellow north -> p1 south side
      commitPath(routeBeltAStar(pillars, machines, belts, splitYel.x + 1, splitYel.y, p2.x - 1, p2.y, 1));
      commitPath(routeBeltAStar(pillars, machines, belts, splitYel.x, splitYel.y - 1, p1.x, p1.y + 1, 0));
      // Outputs -> Hoppers
      commitPath(routeBeltAStar(pillars, machines, belts, p1.x + 1, p1.y, GRID_W - 1, h1.y, 1));
      commitPath(routeBeltAStar(pillars, machines, belts, p2.x + 1, p2.y, GRID_W - 1, h2.y, 1));
    }
  }

  // Extract first 3 belt tiles as the optimal Blueprint Ghost Hint
  const hintTiles: HintTile[] = [];
  if (firstBeltPath && firstBeltPath.length > 0) {
    for (let i = 0; i < Math.min(3, firstBeltPath.length); i++) {
      hintTiles.push({
        x: firstBeltPath[i].x,
        y: firstBeltPath[i].y,
        dir: firstBeltPath[i].dir,
      });
    }
  } else if (level.ports.length > 0) {
    const py = level.ports[0].y;
    for (let x = 0; x < 3; x++) {
      hintTiles.push({ x, y: py, dir: 1 });
    }
  }

  // Convert planned steps into realistic timed blueprint ActionEvents and simulate headless!
  const sim = createSimState(level);
  const actionLog: ActionEvent[] = [];
  let bpTick = 3;

  for (const s of steps) {
    sim.blueprintTick = bpTick;
    // Detect if belt crossing creates a bridge
    const existing = getEntityAt(sim, s.x, s.y);
    if (s.tool === 'belt' && existing && existing.type === 'belt' && isPerpendicular(existing.dir, s.dir)) {
      applyAction(
        sim,
        { type: 'bridge', x: s.x, y: s.y, dir: existing.dir, dir2: s.dir, tool: 'bridge' },
        true
      );
    } else {
      applyAction(sim, { type: 'place', x: s.x, y: s.y, dir: s.dir, tool: s.tool }, true);
    }
    bpTick = Math.min(420, bpTick + 2);
  }

  // Start shift early right after building!
  sim.blueprintTick = Math.min(440, bpTick + 5);
  applyAction(sim, { type: 'start_shift', x: 0, y: 0, dir: 1 }, true);

  // Copy exact recorded action log
  for (const ev of sim.actionLog) {
    actionLog.push({ ...ev });
  }

  // Headless fast-forward simulation to measure exact real quotaTicks & totalDelivered
  for (let t = 0; t < SHIFT_DURATION_TICKS; t++) {
    stepTick(sim);
    if (sim.phase === 'finished') break;
  }

  return {
    hintTiles,
    actionLog,
    quotaTicks: sim.quotaTick,
    totalDelivered: sim.totalDelivered,
    machineCount: sim.entities.size,
  };
}
