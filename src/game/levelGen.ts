import {
  GRID_H,
  GRID_W,
  HopperConfig,
  LevelConfig,
  PortConfig,
  RecipeStep,
} from './types';
import { makeRawShape } from './shapes';

/** Mulberry32 deterministic PRNG */
export function hashSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seedStr: string): () => number {
  let a = hashSeed(seedStr) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function randomPracticeSeed(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'PRAC-';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function hasPath(
  pillars: Set<string>,
  startX: number,
  startY: number,
  goalX: number,
  goalY: number
): boolean {
  const visited = new Set<string>();
  const queue: [number, number][] = [[startX, startY]];
  visited.add(`${startX},${startY}`);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (queue.length > 0) {
    const [cx, cy] = queue.shift()!;
    if (cx === goalX && cy === goalY) return true;
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
      const k = `${nx},${ny}`;
      if (visited.has(k) || pillars.has(k)) continue;
      visited.add(k);
      queue.push([nx, ny]);
    }
  }
  return false;
}

const RED_CIRCLE = makeRawShape('circle', 'red');
const BLUE_SQUARE = makeRawShape('square', 'blue');
const YELLOW_TRIANGLE = makeRawShape('triangle', 'yellow');

interface ScenarioTemplate {
  title: string;
  difficulty: string;
  ports: { yRange: [number, number]; shape: typeof RED_CIRCLE; label: string }[];
  buildHoppers: (rng: () => number) => HopperConfig[];
}

const SCENARIOS: ScenarioTemplate[] = [
  {
    title: 'Green Core Assembly',
    difficulty: 'Standard Sprint',
    ports: [
      { yRange: [2, 3], shape: BLUE_SQUARE, label: 'Blue Square' },
      { yRange: [6, 7], shape: YELLOW_TRIANGLE, label: 'Yellow Triangle' },
      { yRange: [10, 11], shape: RED_CIRCLE, label: 'Red Circle' },
    ],
    buildHoppers: (rng) => {
      const y = 5 + Math.floor(rng() * 4);
      const greenSquare = {
        layers: [{ form: 'square' as const, color: 'green' as const, half: 'full' as const, rot: 0 as const }],
      };
      const target = {
        layers: [
          { form: 'square' as const, color: 'green' as const, half: 'full' as const, rot: 0 as const },
          { form: 'circle' as const, color: 'red' as const, half: 'full' as const, rot: 0 as const },
        ],
      };
      const steps: RecipeStep[] = [
        {
          machine: 'painter',
          inputs: [BLUE_SQUARE, YELLOW_TRIANGLE],
          output: greenSquare,
          note: 'Feed Blue Square into back, Yellow Triangle into side to mix Green Square.',
        },
        {
          machine: 'stacker',
          inputs: [greenSquare, RED_CIRCLE],
          output: target,
          note: 'Feed Green Square into back (Base), Red Circle into side (Top).',
        },
      ];
      return [
        {
          id: 'H1',
          y,
          target,
          quota: 24,
          productName: 'Green Red-Core Square',
          recipeSteps: steps,
        },
      ];
    },
  },
  {
    title: 'Orange Half-Dome Line',
    difficulty: 'Precision Cut',
    ports: [
      { yRange: [3, 4], shape: RED_CIRCLE, label: 'Red Circle' },
      { yRange: [9, 10], shape: YELLOW_TRIANGLE, label: 'Yellow Triangle' },
    ],
    buildHoppers: (rng) => {
      const y = 5 + Math.floor(rng() * 4);
      const leftHalf = {
        layers: [{ form: 'circle' as const, color: 'red' as const, half: 'half' as const, rot: 180 as const }],
      };
      const topHalf = {
        layers: [{ form: 'circle' as const, color: 'red' as const, half: 'half' as const, rot: 270 as const }],
      };
      const target = {
        layers: [{ form: 'circle' as const, color: 'orange' as const, half: 'half' as const, rot: 270 as const }],
      };
      const steps: RecipeStep[] = [
        {
          machine: 'cutter',
          inputs: [RED_CIRCLE],
          output: leftHalf,
          note: 'Cut Red Circle. Keep top/left output; incinerate the right half with Trash.',
        },
        {
          machine: 'rotator',
          inputs: [leftHalf],
          output: topHalf,
          note: 'Rotate Left Half 90° CW into a Top Half-Circle.',
        },
        {
          machine: 'painter',
          inputs: [topHalf, YELLOW_TRIANGLE],
          output: target,
          note: 'Mix Top Half-Circle (back) with Yellow Triangle (side) for Orange.',
        },
      ];
      return [
        {
          id: 'H1',
          y,
          target,
          quota: 28,
          productName: 'Orange Top Half-Circle',
          recipeSteps: steps,
        },
      ];
    },
  },
  {
    title: 'Dual Dye & Orient',
    difficulty: 'Dual Hopper',
    ports: [
      { yRange: [2, 3], shape: BLUE_SQUARE, label: 'Blue Square' },
      { yRange: [6, 7], shape: RED_CIRCLE, label: 'Red Circle' },
      { yRange: [10, 11], shape: YELLOW_TRIANGLE, label: 'Yellow Triangle' },
    ],
    buildHoppers: (rng) => {
      const y1 = 3 + Math.floor(rng() * 2);
      const y2 = 9 + Math.floor(rng() * 2);
      const purpleSquare = {
        layers: [{ form: 'square' as const, color: 'purple' as const, half: 'full' as const, rot: 0 as const }],
      };
      const eastTriangle = {
        layers: [{ form: 'triangle' as const, color: 'yellow' as const, half: 'full' as const, rot: 90 as const }],
      };
      return [
        {
          id: 'H1',
          y: y1,
          target: purpleSquare,
          quota: 18,
          productName: 'Purple Square',
          recipeSteps: [
            {
              machine: 'painter',
              inputs: [BLUE_SQUARE, RED_CIRCLE],
              output: purpleSquare,
              note: 'Mix Blue Square (back) with Red Circle (side) to make Purple Square.',
            },
          ],
        },
        {
          id: 'H2',
          y: y2,
          target: eastTriangle,
          quota: 22,
          productName: 'East Yellow Triangle',
          recipeSteps: [
            {
              machine: 'rotator',
              inputs: [YELLOW_TRIANGLE],
              output: eastTriangle,
              note: 'Rotate Yellow Triangle 90° CW so it points East.',
            },
          ],
        },
      ];
    },
  },
  {
    title: 'Purple Shield Stack',
    difficulty: 'Multi-Stage',
    ports: [
      { yRange: [2, 3], shape: BLUE_SQUARE, label: 'Blue Square' },
      { yRange: [6, 7], shape: RED_CIRCLE, label: 'Red Circle' },
      { yRange: [10, 11], shape: YELLOW_TRIANGLE, label: 'Yellow Triangle' },
    ],
    buildHoppers: (rng) => {
      const y = 5 + Math.floor(rng() * 4);
      const purpleSquare = {
        layers: [{ form: 'square' as const, color: 'purple' as const, half: 'full' as const, rot: 0 as const }],
      };
      const leftTri = {
        layers: [{ form: 'triangle' as const, color: 'yellow' as const, half: 'half' as const, rot: 180 as const }],
      };
      const target = {
        layers: [
          { form: 'square' as const, color: 'purple' as const, half: 'full' as const, rot: 0 as const },
          { form: 'triangle' as const, color: 'yellow' as const, half: 'half' as const, rot: 180 as const },
        ],
      };
      return [
        {
          id: 'H1',
          y,
          target,
          quota: 22,
          productName: 'Purple Shield Crest',
          recipeSteps: [
            {
              machine: 'painter',
              inputs: [BLUE_SQUARE, RED_CIRCLE],
              output: purpleSquare,
              note: 'Mix Blue Square (back) + Red Circle (side) into Purple Square.',
            },
            {
              machine: 'cutter',
              inputs: [YELLOW_TRIANGLE],
              output: leftTri,
              note: 'Cut Yellow Triangle; keep Left Half and Trash Right Half.',
            },
            {
              machine: 'stacker',
              inputs: [purpleSquare, leftTri],
              output: target,
              note: 'Stack Yellow Left Half-Triangle (side) onto Purple Square (back).',
            },
          ],
        },
      ];
    },
  },
  {
    title: 'Green Cross-Square',
    difficulty: 'Daily Classic',
    ports: [
      { yRange: [2, 3], shape: BLUE_SQUARE, label: 'Blue Square' },
      { yRange: [6, 7], shape: YELLOW_TRIANGLE, label: 'Yellow Triangle' },
      { yRange: [10, 11], shape: RED_CIRCLE, label: 'Red Circle' },
    ],
    buildHoppers: (rng) => {
      const y = 5 + Math.floor(rng() * 4);
      const greenSquare = {
        layers: [{ form: 'square' as const, color: 'green' as const, half: 'full' as const, rot: 0 as const }],
      };
      const eastTri = {
        layers: [{ form: 'triangle' as const, color: 'yellow' as const, half: 'full' as const, rot: 90 as const }],
      };
      const target = {
        layers: [
          { form: 'square' as const, color: 'green' as const, half: 'full' as const, rot: 0 as const },
          { form: 'triangle' as const, color: 'yellow' as const, half: 'full' as const, rot: 90 as const },
        ],
      };
      return [
        {
          id: 'H1',
          y,
          target,
          quota: 26,
          productName: 'Green Chevron-Square',
          recipeSteps: [
            {
              machine: 'splitter',
              inputs: [YELLOW_TRIANGLE],
              output: YELLOW_TRIANGLE,
              note: 'Split Yellow Triangles: send one branch to paint Green, one to Rotate.',
            },
            {
              machine: 'painter',
              inputs: [BLUE_SQUARE, YELLOW_TRIANGLE],
              output: greenSquare,
              note: 'Mix Blue Square (back) + Yellow Triangle (side) into Green Square.',
            },
            {
              machine: 'rotator',
              inputs: [YELLOW_TRIANGLE],
              output: eastTri,
              note: 'Rotate the second Yellow Triangle branch 90° CW.',
            },
            {
              machine: 'stacker',
              inputs: [greenSquare, eastTri],
              output: target,
              note: 'Stack East Yellow Triangle (side) onto Green Square (back).',
            },
          ],
        },
      ];
    },
  },
  {
    title: 'Twin Spectrum Split',
    difficulty: 'Dual Hopper',
    ports: [
      { yRange: [3, 4], shape: RED_CIRCLE, label: 'Red Circle' },
      { yRange: [9, 10], shape: YELLOW_TRIANGLE, label: 'Yellow Triangle' },
    ],
    buildHoppers: (rng) => {
      const y1 = 3 + Math.floor(rng() * 2);
      const y2 = 9 + Math.floor(rng() * 2);
      const orangeCircle = {
        layers: [{ form: 'circle' as const, color: 'orange' as const, half: 'full' as const, rot: 0 as const }],
      };
      const orangeTri = {
        layers: [{ form: 'triangle' as const, color: 'orange' as const, half: 'full' as const, rot: 0 as const }],
      };
      return [
        {
          id: 'H1',
          y: y1,
          target: orangeCircle,
          quota: 16,
          productName: 'Orange Circle',
          recipeSteps: [
            {
              machine: 'painter',
              inputs: [RED_CIRCLE, YELLOW_TRIANGLE],
              output: orangeCircle,
              note: 'Split inputs; mix Red Circle (back) + Yellow Triangle (side).',
            },
          ],
        },
        {
          id: 'H2',
          y: y2,
          target: orangeTri,
          quota: 16,
          productName: 'Orange Triangle',
          recipeSteps: [
            {
              machine: 'painter',
              inputs: [YELLOW_TRIANGLE, RED_CIRCLE],
              output: orangeTri,
              note: 'Mix Yellow Triangle (back) + Red Circle (side) for Orange Triangle.',
            },
          ],
        },
      ];
    },
  },
];

export function generateLevel(seed: string, isDaily: boolean): LevelConfig {
  const rng = createRng(`SHIFT5::${seed}`);

  // Pick deterministic scenario
  const scenarioIdx = Math.floor(rng() * SCENARIOS.length);
  const scenario = SCENARIOS[scenarioIdx];

  // Build Input Ports on left edge
  const usedPortYs = new Set<number>();
  const ports: PortConfig[] = scenario.ports.map((p, idx) => {
    let y = p.yRange[0] + Math.floor(rng() * (p.yRange[1] - p.yRange[0] + 1));
    while (usedPortYs.has(y)) {
      y = (y + 1) % GRID_H;
    }
    usedPortYs.add(y);
    return {
      id: `P${idx + 1}`,
      y,
      shape: p.shape,
      label: p.label,
    };
  });

  // Build Output Hoppers on right edge
  const hoppers = scenario.buildHoppers(rng);

  // Place 6–10 obstacle pillars avoiding port/hopper clear zones & ensuring connectivity
  const targetPillars = 6 + Math.floor(rng() * 5); // 6..10
  const pillarSet = new Set<string>();
  const pillars: { x: number; y: number }[] = [];

  let attempts = 0;
  while (pillars.length < targetPillars && attempts < 250) {
    attempts++;
    // Keep columns 0-1 and 14-15 clear for port/hopper ingress/egress
    const x = 2 + Math.floor(rng() * (GRID_W - 4));
    const y = 1 + Math.floor(rng() * (GRID_H - 2));
    const key = `${x},${y}`;
    if (pillarSet.has(key)) continue;

    // Avoid tight 2x2 pillar clumps that create ugly dead zones
    let adjacentCount = 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (pillarSet.has(`${x + dx},${y + dy}`)) adjacentCount++;
    }
    if (adjacentCount >= 2) continue;

    // Tentatively add and verify connectivity from every port to every hopper
    pillarSet.add(key);
    let allConnected = true;
    for (const port of ports) {
      for (const hopper of hoppers) {
        if (!hasPath(pillarSet, 0, port.y, GRID_W - 1, hopper.y)) {
          allConnected = false;
          break;
        }
      }
      if (!allConnected) break;
    }
    if (allConnected) {
      pillars.push({ x, y });
    } else {
      pillarSet.delete(key);
    }
  }

  return {
    seed,
    isDaily,
    dateLabel: isDaily ? seed : `Practice ${seed}`,
    gridW: GRID_W,
    gridH: GRID_H,
    ports,
    hoppers,
    pillars,
    recipeTitle: scenario.title,
    difficultyLabel: scenario.difficulty,
  };
}
