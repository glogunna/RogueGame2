import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as roguelikeGeneratorModule from '@rng/level/roguelike';

type Direction = 'up' | 'down' | 'left' | 'right';
type Point = { x: number; y: number };
type SpecialRoomType = 'shop' | 'treasure' | 'trap';
type DecorationType = 'gold' | 'chest' | 'bones' | 'skeleton' | 'torch' | 'crate' | 'barrel' | 'sign' | 'rubble';
type TileCell = {
  tileId: string;
  isWall: boolean;
  roomId?: number;
  decoration?: DecorationType;
  item?: string;
};
type TileDefinition = { id: string; label: string; url?: string; fallbackColor: string };
type ItemDefinition = { id: string; label: string; frames: string[]; url?: string; fallbackColor: string };
type CharacterState = 'Idle' | 'Running' | 'Attack1' | 'Attack2';
type RoguelikeLevel = {
  width: number;
  height: number;
  enter?: { x: number; y: number; room_id: number };
  exit?: { x: number; y: number; room_id: number };
  deadends: number[];
  special?: { room_id: number; door_id: number } | null;
  door_count: number;
  doors: Record<string, { id: number; x: number; y: number; rooms?: number[] }>;
  room_count: number;
  rooms: Record<string, { left: number; top: number; width: number; height: number; id: number }>;
  walls: unknown[];
  world: number[][];
};

type LevelData = { map: TileCell[][]; start: Point; roomCount: number };

const TILE_SIZE = 64;
const PLAYER_RADIUS = 40;
const STORAGE_KEY = 'rogue-game2-room-map-v1';

const importedTiles = import.meta.glob('@tileset/*.{png,jpg,jpeg,svg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const importedCharacterSheets = import.meta.glob('@newcharacter/Sprites/**/*.{png,jpg,jpeg,svg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const TILESET_TILES: TileDefinition[] = Object.entries(importedTiles).map(([filePath, url]) => {
  const fileName = filePath.split('/').pop() ?? filePath;
  return {
    id: fileName,
    label: fileName.replace(/\.[^.]+$/, '').replace(/[_-]/g, ' '),
    url,
    fallbackColor: '#20242b',
  };
});
type CharacterState = 'Idle' | 'Running' | 'Attack1' | 'Attack2';

const TILE_DEFINITIONS: TileDefinition[] = [
  { id: 'floor', label: 'Floor', fallbackColor: '#1f2937' },
  { id: 'wall', label: 'Wall', fallbackColor: '#0f172a' },
  ...TILESET_TILES,
];

const NEW_CHARACTER_SHEETS: Record<CharacterState, Partial<Record<Direction, string>>> = {
  Idle: {},
  Running: {},
  Attack1: {},
  Attack2: {},
};
Object.entries(importedCharacterSheets).forEach(([filePath, url]) => {
  const match = /@newcharacter\/Sprites\/([^/]+)\/([^/]+)\.(png|jpe?g|svg)$/i.exec(filePath);
  if (!match) return;
  const [, folder, fileName] = match;
  const normalized = folder.trim().toUpperCase();
  const direction = fileName.includes('down')
    ? 'down'
    : fileName.includes('up')
    ? 'up'
    : fileName.includes('left')
    ? 'left'
    : fileName.includes('right')
    ? 'right'
    : undefined;
  if (!direction) return;

  if (normalized === 'IDLE') {
    NEW_CHARACTER_SHEETS.Idle[direction] = url;
  } else if (normalized === 'RUN') {
    NEW_CHARACTER_SHEETS.Running[direction] = url;
  } else if (normalized === 'ATTACK 1') {
    NEW_CHARACTER_SHEETS.Attack1[direction] = url;
  } else if (normalized === 'ATTACK 2') {
    NEW_CHARACTER_SHEETS.Attack2[direction] = url;
  }
});

const NEW_CHARACTER_SHEETS: Record<CharacterState, Partial<Record<Direction, string>>> = {
  Idle: {},
  Running: {},
  Attack1: {},
  Attack2: {},
};

Object.entries(importedCharacterSheets).forEach(([filePath, url]) => {
  const match = /@newcharacter\/Sprites\/([^/]+)\/([^/]+)\.(png|jpe?g|svg)$/i.exec(filePath);
  if (!match) return;
  const [, folder, fileName] = match;
  const normalized = folder.trim().toUpperCase();
  const direction = fileName.includes('down')
    ? 'down'
    : fileName.includes('up')
    ? 'up'
    : fileName.includes('left')
    ? 'left'
    : fileName.includes('right')
    ? 'right'
    : undefined;
  if (!direction) return;

  if (normalized === 'IDLE') {
    NEW_CHARACTER_SHEETS.Idle[direction] = url;
  } else if (normalized === 'RUN') {
    NEW_CHARACTER_SHEETS.Running[direction] = url;
  } else if (normalized === 'ATTACK 1') {
    NEW_CHARACTER_SHEETS.Attack1[direction] = url;
  } else if (normalized === 'ATTACK 2') {
    NEW_CHARACTER_SHEETS.Attack2[direction] = url;
  }
});

const NEW_CHARACTER_SHEETS: Record<CharacterState, Partial<Record<Direction, string>>> = {
  Idle: {},
  Running: {},
  Attack1: {},
  Attack2: {},
};

Object.entries(importedCharacterSheets).forEach(([filePath, url]) => {
  const match = /@newcharacter\/Sprites\/([^/]+)\/([^/]+)\.(png|jpe?g|svg)(\?.*)?$/i.exec(filePath);
  if (!match) return;
  const [, folder, fileName] = match;
  const normalized = folder.trim().toUpperCase();
  const direction = fileName.includes('down')
    ? 'down'
    : fileName.includes('up')
    ? 'up'
    : fileName.includes('left')
    ? 'left'
    : fileName.includes('right')
    ? 'right'
    : undefined;
  if (!direction) return;

  if (normalized === 'IDLE') {
    NEW_CHARACTER_SHEETS.Idle[direction] = url;
  } else if (normalized === 'RUN') {
    NEW_CHARACTER_SHEETS.Running[direction] = url;
  } else if (normalized === 'ATTACK 1') {
    NEW_CHARACTER_SHEETS.Attack1[direction] = url;
  } else if (normalized === 'ATTACK 2') {
    NEW_CHARACTER_SHEETS.Attack2[direction] = url;
  }
});

const ITEM_DEFINITIONS: ItemDefinition[] = [
  {
    id: 'candleA',
    label: 'Candle A',
    fallbackColor: '#f3d17f',
    frames: ['candleA_01.png', 'candleA_02.png', 'candleA_03.png', 'candleA_04.png'],
  },
  {
    id: 'candleB',
    label: 'Candle B',
    fallbackColor: '#f6e2a3',
    frames: ['candleB_01.png', 'candleB_02.png', 'candleB_03.png', 'candleB_04.png'],
  },
  {
    id: 'spike',
    label: 'Spike',
    fallbackColor: '#888',
    frames: ['spike_0.png', 'spike_1.png', 'spike_2.png', 'spike_3.png', 'spike_4.png'],
  },
  {
    id: 'torch',
    label: 'Torch',
    fallbackColor: '#f9bd5e',
    frames: ['torch_1.png', 'torch_2.png', 'torch_3.png', 'torch_4.png'],
  },
]
  .map((item) => {
    const frames = item.frames.map((name) => importedTiles[`@tileset/${name}`] ?? '');
    return {
      ...item,
      frames,
      url: frames[0] || item.url,
    };
  });

const ROOM_CONFIG = {
  width: 51,
  height: 51,
  retry: 500,
  special: true,
  room: {
    ideal: 30,
    min_width: 3,
    max_width: 13,
    min_height: 3,
    max_height: 13,
  },
};

const decorationOptions: Record<SpecialRoomType | 'corridor', DecorationType[]> = {
  shop: ['crate', 'barrel', 'sign'],
  treasure: ['gold', 'chest', 'torch'],
  trap: ['bones', 'skeleton', 'rubble'],
  corridor: ['torch', 'bones'],
};

const SPRITE_DIRECTIONS: Record<Direction, string> = {
  up: 'north',
  down: 'south',
  left: 'west',
  right: 'east',
};
const SPRITE_FRAMES = Array.from({ length: 8 }, (_, frame) => `frame_${String(frame).padStart(3, '0')}.png`);
const directionVector: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const keyDirections: Record<string, Direction> = {
  w: 'up',
  W: 'up',
  ArrowUp: 'up',
  s: 'down',
  S: 'down',
  ArrowDown: 'down',
  a: 'left',
  A: 'left',
  ArrowLeft: 'left',
  d: 'right',
  D: 'right',
  ArrowRight: 'right',
};

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function shuffle<T>(items: T[]) {
  const array = [...items];
  for (let i = array.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [array[i], array[j]] = [array[j], array[i]];
  }
  return array;
}

function getTileCoords(point: Point) {
  return {
    column: Math.floor(point.x / TILE_SIZE),
    row: Math.floor(point.y / TILE_SIZE),
  };
}

function isDoorTile(cell: TileCell) {
  return cell.tileId === 'door' || cell.tileId === 'special-door';
}

function getRoomIdAtPosition(map: TileCell[][], point: Point, preferredDirection?: Direction): number | undefined {
  const { column, row } = getTileCoords(point);
  if (!map[row] || !map[row][column]) return undefined;
  const cell = map[row][column];
  if (cell.roomId != null) return cell.roomId;

  const neighborOffsets = [
    { dx: 1, dy: 0, direction: 'right' as Direction },
    { dx: -1, dy: 0, direction: 'left' as Direction },
    { dx: 0, dy: 1, direction: 'down' as Direction },
    { dx: 0, dy: -1, direction: 'up' as Direction },
  ];

  if (preferredDirection) {
    const offset = neighborOffsets.find((entry) => entry.direction === preferredDirection);
    const neighbor = map[row + (offset?.dy ?? 0)]?.[column + (offset?.dx ?? 0)];
    if (neighbor?.roomId != null) return neighbor.roomId;
  }

  for (const offset of neighborOffsets) {
    const neighbor = map[row + offset.dy]?.[column + offset.dx];
    if (neighbor?.roomId != null) return neighbor.roomId;
  }

  return undefined;
}

function isVisibleCell(cell: TileCell, x: number, y: number, currentRoomId: number | undefined, map: TileCell[][]) {
  if (currentRoomId == null) return false;
  if (cell.roomId === currentRoomId) return true;

  const adjacentToCurrentRoom = [
    { dx: 1, dy: 0 },
    { dx: -1, dy: 0 },
    { dx: 0, dy: 1 },
    { dx: 0, dy: -1 },
  ].some(({ dx, dy }) => map[y + dy]?.[x + dx]?.roomId === currentRoomId);

  if (cell.isWall && adjacentToCurrentRoom) return true;
  if (isDoorTile(cell) && adjacentToCurrentRoom) return true;

  return false;
}

function getRoguelikeGenerator() {
  return (roguelikeGeneratorModule as any)?.default ?? (roguelikeGeneratorModule as any);
}

function buildLevelMap(): LevelData {
  const roguelike = getRoguelikeGenerator();
  const level = roguelike(ROOM_CONFIG) as RoguelikeLevel;
  const width = level.width;
  const height = level.height;
  const map: TileCell[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ tileId: 'wall', isWall: true })),
  );

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = level.world[y][x];
      if (value === 0 || value === 2) {
        map[y][x] = { tileId: 'wall', isWall: true };
      } else if (value === 1) {
        map[y][x] = { tileId: 'floor', isWall: false };
      } else if (value === 3) {
        map[y][x] = { tileId: 'door', isWall: false };
      } else if (value === 4) {
        map[y][x] = { tileId: 'special-door', isWall: false };
      } else if (value === 5) {
        map[y][x] = { tileId: 'enter', isWall: false };
      } else if (value === 6) {
        map[y][x] = { tileId: 'exit', isWall: false };
      } else {
        map[y][x] = { tileId: 'wall', isWall: true };
      }
    }
  }

  const roomTypes = new Map<number, SpecialRoomType>();
  const specialDeadends = shuffle(level.deadends.slice());

  for (let index = 0; index < specialDeadends.length; index += 1) {
    const roomId = specialDeadends[index];
    if (index === 0) roomTypes.set(roomId, 'shop');
    else if (index === 1) roomTypes.set(roomId, 'treasure');
    else roomTypes.set(roomId, 'trap');
  }

  if (level.special?.room_id != null && !roomTypes.has(level.special.room_id)) {
    roomTypes.set(level.special.room_id, 'treasure');
  }

  for (const [roomIndex, room] of Object.entries(level.rooms)) {
    const parsedRoom = room as { left: number; top: number; width: number; height: number };
    const roomId = Number(roomIndex);
    for (let y = parsedRoom.top; y < parsedRoom.top + parsedRoom.height; y += 1) {
      for (let x = parsedRoom.left; x < parsedRoom.left + parsedRoom.width; x += 1) {
        map[y][x].roomId = roomId;
      }
    }
  }

  for (const [roomIdString, roomType] of roomTypes.entries()) {
    const room = level.rooms[String(roomIdString)];
    if (!room) return { map, start: { x: TILE_SIZE * 2, y: TILE_SIZE * 2 }, roomCount: level.room_count };
    const parsedRoom = room as { left: number; top: number; width: number; height: number };

    const floorTiles: Point[] = [];
    for (let y = parsedRoom.top + 1; y < parsedRoom.top + parsedRoom.height - 1; y += 1) {
      for (let x = parsedRoom.left + 1; x < parsedRoom.left + parsedRoom.width - 1; x += 1) {
        const cell = map[y][x];
        if (!cell.isWall) {
          floorTiles.push({ x, y });
        }
      }
    }

    const decorations = shuffle(decorationOptions[roomType]);
    const decorationCount = Math.max(1, Math.floor(floorTiles.length / 12));
    for (let index = 0; index < decorationCount && index < floorTiles.length; index += 1) {
      const tile = floorTiles[index];
      const cell = map[tile.y][tile.x];
      if (cell.tileId === 'floor') {
        cell.decoration = decorations[index % decorations.length];
      }
    }
  }

  const corridorCandidates: Point[] = [];
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const cell = map[y][x];
      if (!cell.isWall && cell.roomId == null && cell.tileId === 'floor') {
        corridorCandidates.push({ x, y });
      }
    }
  }
  shuffle(corridorCandidates)
    .slice(0, Math.ceil(corridorCandidates.length / 25))
    .forEach((tile, index) => {
      map[tile.y][tile.x].decoration = decorationOptions.corridor[index % decorationOptions.corridor.length];
    });

  const enterTile = map
    .flatMap((row, y) => row.map((cell, x) => ({ x, y, cell })))
    .find((entry) => entry.cell.tileId === 'enter');

  const start = enterTile
    ? { x: (enterTile.x + 0.5) * TILE_SIZE, y: (enterTile.y + 0.5) * TILE_SIZE }
    : { x: TILE_SIZE * 2, y: TILE_SIZE * 2 };

  return { map, start, roomCount: level.room_count };
}

function loadSavedLevel(): LevelData {
  if (typeof window === 'undefined') {
    return buildLevelMap();
  }

  try {
    const serialized = window.localStorage.getItem(STORAGE_KEY);
    if (!serialized) return buildLevelMap();

    const parsed = JSON.parse(serialized) as { map: TileCell[][] };
    if (!Array.isArray(parsed?.map) || !parsed.map.every(Array.isArray)) return buildLevelMap();

    const enterTile = parsed.map
      .flatMap((row, y) => row.map((cell, x) => ({ x, y, cell })))
      .find((entry) => entry.cell.tileId === 'enter');

    const start = enterTile
      ? { x: (enterTile.x + 0.5) * TILE_SIZE, y: (enterTile.y + 0.5) * TILE_SIZE }
      : { x: TILE_SIZE * 2, y: TILE_SIZE * 2 };

    return { map: parsed.map, start, roomCount: 0 };
  } catch {
    return buildLevelMap();
  }
}

function saveLevel(map: TileCell[][]) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ map }));
}

function getCharacterSheet(state: CharacterState, direction: Direction) {
  return NEW_CHARACTER_SHEETS[state][direction];
}

function getCharacterSheet(state: CharacterState, direction: Direction) {
  return NEW_CHARACTER_SHEETS[state][direction];
}

function spritePath(state: 'Idle' | 'Running', direction: Direction, frameFile: string) {
  return `${import.meta.env.BASE_URL}ourcharacter/${state}/animations/${SPRITE_DIRECTIONS[direction]}/${frameFile}`;
}

function canOccupy(map: TileCell[][], point: Point, blockDoors = false) {
  const minColumn = Math.floor((point.x - PLAYER_RADIUS) / TILE_SIZE);
  const maxColumn = Math.floor((point.x + PLAYER_RADIUS) / TILE_SIZE);
  const minRow = Math.floor((point.y - PLAYER_RADIUS) / TILE_SIZE);
  const maxRow = Math.floor((point.y + PLAYER_RADIUS) / TILE_SIZE);

  for (let row = minRow; row <= maxRow; row += 1) {
    for (let column = minColumn; column <= maxColumn; column += 1) {
      if (row < 0 || row >= map.length || column < 0 || column >= map[row].length) return false;
      const cell = map[row][column];
      if (cell.isWall) return false;
      if (blockDoors && isDoorTile(cell)) return false;
    }
  }
  return true;
}

function getTileAt(map: TileCell[][], column: number, row: number) {
  return map[row]?.[column];
}

function tryTraverseDoor(map: TileCell[][], point: Point, direction: Direction): Point | undefined {
  const { column, row } = getTileCoords(point);
  const currentCell = getTileAt(map, column, row);
  if (!currentCell || !isDoorTile(currentCell)) return undefined;

  const offset = directionVector[direction];
  const targetColumn = column + offset.x;
  const targetRow = row + offset.y;
  const targetCell = getTileAt(map, targetColumn, targetRow);
  if (!targetCell || targetCell.isWall) return undefined;

  const targetPoint = { x: (targetColumn + 0.5) * TILE_SIZE, y: (targetRow + 0.5) * TILE_SIZE };
  return canOccupy(map, targetPoint) ? targetPoint : undefined;
}

function App() {
  const initial = useMemo(loadSavedLevel, []);
  const [map, setMap] = useState<TileCell[][]>(initial.map);
  const [player, setPlayer] = useState<Point>(initial.start);
  const [viewport, setViewport] = useState({ width: 1280, height: 720 });
  const [activeDirections, setActiveDirections] = useState<Direction[]>([]);
  const [isMoving, setIsMoving] = useState(false);
  const [facing, setFacing] = useState<Direction>('down');
  const [animationFrame, setAnimationFrame] = useState(0);
  const [editorOpen, setEditorOpen] = useState(false);
  const [selectedTileId, setSelectedTileId] = useState(TILE_DEFINITIONS[0].id);
  const [selectedItemId, setSelectedItemId] = useState(ITEM_DEFINITIONS[0].id);
  const [editorTab, setEditorTab] = useState<'tiles' | 'items'>('tiles');
  const [wallMode, setWallMode] = useState(false);
  const [historyState, setHistoryState] = useState<{ stack: TileCell[][][]; index: number }>(() => ({
    stack: [initial.map],
    index: 0,
  }));
  const playerRef = useRef<Point>(initial.start);
  const keysRef = useRef<Set<Direction>>(new Set());
  const movementDirectionRef = useRef<Direction | null>(null);
  const frameRef = useRef<number | undefined>(undefined);
  const lastFrameRef = useRef<number | undefined>(undefined);
  const animationClockRef = useRef(0);
  const transitionTimeoutRef = useRef<number | undefined>(undefined);
  const comboTimeoutRef = useRef<number | undefined>(undefined);
  const attackTimeoutRef = useRef<number | undefined>(undefined);
  const playfieldRef = useRef<HTMLDivElement>(null);
  const [isDoorTransitioning, setIsDoorTransitioning] = useState(false);
  const [fadeState, setFadeState] = useState<'in' | 'out' | null>(null);
  const [attackState, setAttackState] = useState<CharacterState | null>(null);
  const nextAttackRef = useRef<CharacterState>('Attack1');

  const startDoorTransition = useCallback((target: Point) => {
    if (transitionTimeoutRef.current) {
      window.clearTimeout(transitionTimeoutRef.current);
    }

    setIsDoorTransitioning(true);
    setFadeState('in');

    transitionTimeoutRef.current = window.setTimeout(() => {
      playerRef.current = target;
      setPlayer(target);
      setFadeState('out');

      transitionTimeoutRef.current = window.setTimeout(() => {
        setIsDoorTransitioning(false);
        setFadeState(null);
        transitionTimeoutRef.current = undefined;
      }, 260);
    }, 260);
  }, []);

  const handleAttack = useCallback(() => {
    if (editorOpen || isDoorTransitioning) return;

    const nextAttack = nextAttackRef.current;
    setAttackState(nextAttack);
    setIsMoving(false);
    setAnimationFrame(0);

    if (attackTimeoutRef.current) {
      window.clearTimeout(attackTimeoutRef.current);
    }
    attackTimeoutRef.current = window.setTimeout(() => {
      setAttackState(null);
      attackTimeoutRef.current = undefined;
    }, 500);

    if (comboTimeoutRef.current) {
      window.clearTimeout(comboTimeoutRef.current);
    }
    comboTimeoutRef.current = window.setTimeout(() => {
      nextAttackRef.current = 'Attack1';
      comboTimeoutRef.current = undefined;
    }, 3000);

    nextAttackRef.current = nextAttack === 'Attack1' ? 'Attack2' : 'Attack1';
  }, [editorOpen, isDoorTransitioning]);

  const world = useMemo(
    () => ({ width: (map[0]?.length ?? 0) * TILE_SIZE, height: map.length * TILE_SIZE }),
    [map],
  );

  const currentRoomId = useMemo(() => getRoomIdAtPosition(map, player), [map, player]);
  const selectedTile = TILE_DEFINITIONS.find((tile) => tile.id === selectedTileId) ?? TILE_DEFINITIONS[0];
  const selectedItem = ITEM_DEFINITIONS.find((item) => item.id === selectedItemId) ?? ITEM_DEFINITIONS[0];
  const canUndo = historyState.index > 0;
  const canRedo = historyState.index < historyState.stack.length - 1;
  const setDirection = useCallback((direction: Direction, active: boolean) => {
    if (active) {
      keysRef.current.add(direction);
      movementDirectionRef.current = direction;
      setFacing(direction);
    } else {
      keysRef.current.delete(direction);
      const remaining = Array.from(keysRef.current);
      movementDirectionRef.current = remaining.length > 0 ? remaining[remaining.length - 1] : null;
    }
    setActiveDirections(Array.from(keysRef.current));
  }, []);

  useEffect(() => {
    const updateViewport = () => {
      if (!playfieldRef.current) return;
      const rect = playfieldRef.current.getBoundingClientRect();
      setViewport({ width: rect.width, height: rect.height });
    };
    updateViewport();
    const observer = new ResizeObserver(updateViewport);
    if (playfieldRef.current) observer.observe(playfieldRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Backquote' && import.meta.env.DEV) {
        event.preventDefault();
        setEditorOpen((open) => !open);
        return;
      }
      if (editorOpen) return;
      const direction = keyDirections[event.key];
      if (!direction) return;
      event.preventDefault();
      setDirection(direction, true);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (editorOpen) return;
      const direction = keyDirections[event.key];
      if (!direction) return;
      event.preventDefault();
      setDirection(direction, false);
    };

    const clearKeys = () => {
      keysRef.current.clear();
      setActiveDirections([]);
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (editorOpen || isDoorTransitioning) return;
      if (event.button !== 0) return;
      handleAttack();
    };

    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp, { passive: false });
    window.addEventListener('pointerdown', handlePointerDown, { passive: false });
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', clearKeys);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', clearKeys);
    };
  }, [editorOpen, handleAttack, setDirection]);

  useEffect(() => {
    const preload = SPRITE_FRAMES.flatMap((frameFile) =>
      (['Idle', 'Running'] as const).map((state) => {
        const image = new Image();
        image.src = spritePath(state, facing, frameFile);
        return image;
      }),
    );
    return () => preload.forEach((image) => {
      image.src = '';
    });
  }, [facing]);

  useEffect(() => {
    const tick = (timestamp: number) => {
      const previous = lastFrameRef.current ?? timestamp;
      const elapsed = Math.min(40, timestamp - previous);
      lastFrameRef.current = timestamp;

      if (editorOpen || isDoorTransitioning) {
        setIsMoving(false);
        frameRef.current = requestAnimationFrame(tick);
        return;
      }

      if (attackState) {
        animationClockRef.current += elapsed;
        if (animationClockRef.current >= 90) {
          animationClockRef.current = 0;
          setAnimationFrame((frame) => (frame + 1) % SPRITE_FRAMES.length);
        }
        frameRef.current = requestAnimationFrame(tick);
        return;
      }

      const held = Array.from(keysRef.current);
      let dx = 0;
      let dy = 0;
      held.forEach((direction) => {
        dx += directionVector[direction].x;
        dy += directionVector[direction].y;
      });
      const length = Math.hypot(dx, dy);
      const direction = movementDirectionRef.current ?? held[0];

      if (length > 0 && direction) {
        const currentCoords = getTileCoords(playerRef.current);
        const doorCell = getTileAt(map, currentCoords.column + directionVector[direction].x, currentCoords.row + directionVector[direction].y);
        const beyondCell = getTileAt(map, currentCoords.column + directionVector[direction].x * 2, currentCoords.row + directionVector[direction].y * 2);

        if (doorCell && isDoorTile(doorCell) && beyondCell && !beyondCell.isWall) {
          const stopPosition = {
            x: (currentCoords.column + 0.5) * TILE_SIZE,
            y: (currentCoords.row + 0.5) * TILE_SIZE,
          };
          if (canOccupy(map, stopPosition, true)) {
            playerRef.current = stopPosition;
            setPlayer(stopPosition);
          }
          const target = {
            x: (currentCoords.column + directionVector[direction].x * 2 + 0.5) * TILE_SIZE,
            y: (currentCoords.row + directionVector[direction].y * 2 + 0.5) * TILE_SIZE,
          };
          startDoorTransition(target);
          setIsMoving(false);
          setAnimationFrame(0);
          frameRef.current = requestAnimationFrame(tick);
          return;
        }

        const distance = 0.35 * elapsed;
        const next = {
          x: clamp(playerRef.current.x + (dx / length) * distance, PLAYER_RADIUS, world.width - PLAYER_RADIUS),
          y: clamp(playerRef.current.y + (dy / length) * distance, PLAYER_RADIUS, world.height - PLAYER_RADIUS),
        };
        const moved = canOccupy(map, next, true);
        if (moved) {
          playerRef.current = next;
          setPlayer(next);
        }
        setIsMoving(moved);
        animationClockRef.current += elapsed;
        if (moved) {
          if (animationClockRef.current >= 90) {
            animationClockRef.current = 0;
            setAnimationFrame((frame) => (frame + 1) % SPRITE_FRAMES.length);
          }
        } else if (animationClockRef.current >= 180) {
          animationClockRef.current = 0;
          setAnimationFrame((frame) => (frame + 1) % SPRITE_FRAMES.length);
        }
      } else {
        setIsMoving(false);
        animationClockRef.current += elapsed;
        if (animationClockRef.current >= 180) {
          animationClockRef.current = 0;
          setAnimationFrame((frame) => (frame + 1) % SPRITE_FRAMES.length);
        }
      }
      frameRef.current = requestAnimationFrame(tick);
    };

    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [editorOpen, map, world.width, world.height]);

  useEffect(() => {
    saveLevel(map);
  }, [map]);

  useEffect(() => {
    return () => {
      if (transitionTimeoutRef.current) {
        window.clearTimeout(transitionTimeoutRef.current);
      }
    };
  }, []);

  const updateMap = useCallback((nextMap: TileCell[][]) => {
    setHistoryState(({ stack, index }) => {
      const nextStack = stack.slice(0, index + 1);
      return { stack: [...nextStack, nextMap], index: nextStack.length };
    });
    setMap(nextMap);
  }, []);

  const setTile = useCallback(
    (column: number, row: number) => {
      const nextMap = map.map((mapRow, y) =>
        mapRow.map((cell, x) => {
          if (x !== column || y !== row) return cell;
          if (editorTab === 'items') {
            if (cell.isWall) return cell;
            return {
              ...cell,
              item: selectedItem.id,
            };
          }
          return {
            ...cell,
            tileId: wallMode ? 'wall' : selectedTile.id,
            isWall: wallMode || selectedTile.id === 'wall',
            decoration: undefined,
          };
        }),
      );
      updateMap(nextMap);
    },
    [editorTab, map, selectedItem.id, selectedTile.id, wallMode, updateMap],
  );

  const handleUndo = useCallback(() => {
    setHistoryState(({ stack, index }) => {
      const nextIndex = Math.max(index - 1, 0);
      setMap(stack[nextIndex]);
      return { stack, index: nextIndex };
    });
  }, []);

  const handleRedo = useCallback(() => {
    setHistoryState(({ stack, index }) => {
      const nextIndex = Math.min(index + 1, stack.length - 1);
      setMap(stack[nextIndex]);
      return { stack, index: nextIndex };
    });
  }, []);

  const camera = useMemo(
    () => ({
      x: clamp(viewport.width / 2 - player.x, viewport.width - world.width, 0),
      y: clamp(viewport.height / 2 - player.y, viewport.height - world.height, 0),
    }),
    [player, viewport, world.width, world.height],
  );

  const currentSpritePath = spritePath(isDoorTransitioning ? 'Idle' : isMoving ? 'Running' : 'Idle', facing, SPRITE_FRAMES[animationFrame]);

  const dpadButton = (direction: Direction, label: string) => (
    <button
      className={`dpad-button dpad-${direction}${activeDirections.includes(direction) ? ' is-active' : ''}`}
      type="button"
      aria-label={`Move ${label}`}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDirection(direction, true);
      }}
      onPointerUp={() => setDirection(direction, false)}
      onPointerCancel={() => setDirection(direction, false)}
      onPointerLeave={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) return;
        setDirection(direction, false);
      }}
    >
      <span aria-hidden="true">{label === 'up' ? '↑' : label === 'down' ? '↓' : label === 'left' ? '←' : '→'}</span>
    </button>
  );

  return (
    <main className="game-app" data-testid="game-app">
      <section className="playfield" ref={playfieldRef} aria-label="Generated roguelike world">
        <div className="world-viewport">
          <div className="world" style={{ transform: `translate3d(${camera.x}px, ${camera.y}px, 0)` }}>
            <div className="tile-map" aria-label="Generated tile map" style={{ pointerEvents: editorOpen ? 'auto' : 'none' }}>
              {map.flatMap((row, y) =>
                row.map((cell, x) => {
                  const visible = isVisibleCell(cell, x, y, currentRoomId, map);
                  const definition = TILE_DEFINITIONS.find((tile) => tile.id === cell.tileId);
                  const backgroundColor = !visible
                    ? '#000'
                    : cell.isWall
                    ? '#0f172a'
                    : cell.tileId === 'door'
                    ? '#6b7280'
                    : cell.tileId === 'special-door'
                    ? '#b16f2f'
                    : cell.tileId === 'enter'
                    ? '#16a34a'
                    : cell.tileId === 'exit'
                    ? '#7c3aed'
                    : definition?.fallbackColor ?? '#1f2937';

                  const itemDefinition = ITEM_DEFINITIONS.find((item) => item.id === cell.item);
                  const itemFrameUrl = itemDefinition?.frames[animationFrame % (itemDefinition.frames.length || 1)];
                  return (
                    <button
                      key={`${x}-${y}`}
                      type="button"
                      className={`map-tile${cell.isWall ? ' map-tile--wall-marked' : ''}${!visible ? ' map-tile--fog' : ''}`}
                      onClick={() => {
                        if (!editorOpen) return;
                        setTile(x, y);
                      }}
                      style={{
                        left: x * TILE_SIZE,
                        top: y * TILE_SIZE,
                        backgroundColor,
                        backgroundImage:
                          visible && definition?.url && !cell.isWall ? `url(${definition.url})` : undefined,
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                      }}
                      aria-label={`Map tile ${x + 1}, ${y + 1} ${cell.tileId}`}
                    >
                                {visible && cell.decoration ? <span className={`map-tile__decoration map-tile__decoration--${cell.decoration}`} /> : null}
                      {visible && itemDefinition && itemFrameUrl ? (
                        <img className="map-item" src={itemFrameUrl} alt={itemDefinition.label} draggable={false} />
                      ) : null}
                    </button>
                  );
                }),
              )}
            </div>
            <div className={`player${isMoving ? ' is-moving' : ''}`} style={{ left: player.x, top: player.y }} data-testid="player-character" aria-label="Our character">
              <img className="player-sprite" src={currentSpritePath} alt="" draggable={false} />
            </div>
          </div>
        </div>
        <div className={`screen-fade${fadeState ? ` screen-fade--${fadeState}` : ''}`} aria-hidden="true" />

        <div className="dpad" aria-label="Touch movement controls">
          {dpadButton('up', 'up')}
          {dpadButton('left', 'left')}
          <span className="dpad-button dpad-center" aria-hidden="true" />
          {dpadButton('right', 'right')}
          {dpadButton('down', 'down')}
        </div>
      </section>

      {import.meta.env.DEV ? (
        <div className={`map-editor ${editorOpen ? 'map-editor--open' : 'map-editor--closed'}`}>
          <div className="map-editor__panel">
            <div className="map-editor__header">
              <div>
                <h2>Map Editor</h2>
                <p>Press ` to toggle editor. Click tiles to paint or mark walls.</p>
              </div>
              <button type="button" className="map-editor__close" onClick={() => setEditorOpen(false)}>
                Close
              </button>
            </div>
            <div className="map-editor__actions">
              <button type="button" disabled={!canUndo} onClick={handleUndo}>
                Undo
              </button>
              <button type="button" disabled={!canRedo} onClick={handleRedo}>
                Redo
              </button>
              <div className="map-editor__tabs">
                <button type="button" className={editorTab === 'tiles' ? 'is-active' : ''} onClick={() => setEditorTab('tiles')}>
                  Tiles
                </button>
                <button type="button" className={editorTab === 'items' ? 'is-active' : ''} onClick={() => setEditorTab('items')}>
                  Items
                </button>
              </div>
              {editorTab === 'tiles' ? (
                <label className="map-editor__toggle">
                  <input type="checkbox" checked={wallMode} onChange={(event) => setWallMode(event.target.checked)} />
                  Mark walls
                </label>
              ) : null}
              <div className="map-editor__selected">
                Selected {editorTab === 'items' ? 'item' : 'tile'}: <strong>{editorTab === 'items' ? selectedItem.label : selectedTile.label}</strong>
              </div>
            </div>
            <div className="map-editor__palette" role="list">
              {(editorTab === 'tiles' ? TILE_DEFINITIONS : ITEM_DEFINITIONS).map((tile) => {
                const isItem = editorTab === 'items';
                const selectedId = isItem ? selectedItem.id : selectedTile.id;
                return (
                  <button
                    key={tile.id}
                    type="button"
                    className={`map-editor__tile ${selectedId === tile.id ? 'is-selected' : ''}`}
                    onClick={() => {
                      if (isItem) setSelectedItemId(tile.id);
                      else setSelectedTileId(tile.id);
                    }}
                  >
                    {tile.url ? (
                      <img src={tile.url} alt={tile.label} />
                    ) : (
                      <span className="map-editor__tile-fallback" style={{ backgroundColor: tile.fallbackColor }} />
                    )}
                    <span>{tile.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

export default App;
