import { type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  itemOffset?: { x: number; y: number };
};
type TileDefinition = {
  id: string;
  label: string;
  url?: string;
  fallbackColor: string;
  sheet?: {
    x: number;
    y: number;
    columns: number;
    rows: number;
    tileSize: number;
    scale: number;
  };
};
type ItemDefinition = {
  id: string;
  label: string;
  frames?: string[];
  url?: string;
  fallbackColor: string;
  sheet?: TileDefinition['sheet'];
  renderSize?: number;
  renderOffset?: { x: number; y: number };
};
type CharacterState = 'Idle' | 'Running' | 'Attack1' | 'Attack2' | 'Dash' | 'Hurt' | 'Death' | 'Heal';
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

type RoomInfo = { id: number; left: number; top: number; width: number; height: number };
type RoomTemplate = {
  id: number;
  name: string;
  width: number;
  height: number;
  map: TileCell[][];
};

type LevelData = { map: TileCell[][]; start: Point; roomCount: number };

const TILE_SIZE = 64;
const PLAYER_RADIUS = 40;
const STORAGE_KEY = 'rogue-game2-room-map-v1';
const ROOM_TEMPLATES_KEY = 'rogue-game2-room-templates-v1';

const importedTiles = {
  ...import.meta.glob('@tileset/*.{png,jpg,jpeg,svg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
  ...import.meta.glob('@tileset/**/*.{png,jpg,jpeg,svg}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>,
};
const TILESET_TILE_SIZE = 16;
const TILESET_SCALE = TILE_SIZE / TILESET_TILE_SIZE;
const TILESET_COLUMNS = 64;
const TILESET_ROWS = 40;

const PROP_RENDER_OVERRIDES: Record<string, { size: number; offset?: { x: number; y: number } }> = {
  candlea: { size: 28 },
  candleb: { size: 28 },
  torch0: { size: 42 },
  torch1: { size: 34 },
  spike1: { size: 28 },
};

function getPropRenderInfo(id: string) {
  const override = PROP_RENDER_OVERRIDES[id];
  const size = override?.size ?? 52;
  return {
    size,
    offset: override?.offset ?? { x: (TILE_SIZE - size) / 2, y: (TILE_SIZE - size) / 2 },
  };
}

function createSheetTiles(url: string, idPrefix: string, labelPrefix: string, columns: number, rows: number): TileDefinition[] {
  return Array.from({ length: rows }, (_, row) =>
    Array.from({ length: columns }, (_, column) => ({
      id: `${idPrefix}-${row}-${column}`,
      label: `${labelPrefix} ${row}, ${column}`,
      url,
      fallbackColor: '#20242b',
      sheet: {
        x: column,
        y: row,
        columns,
        rows,
        tileSize: TILESET_TILE_SIZE,
        scale: TILESET_SCALE,
      },
    })),
  ).flat();
}

function normalizeLabel(name: string) {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]/g, ' ')
    .replace(/\b\w/g, (match) => match.toUpperCase());
}

const mainlevbuildUrl = new URL('../../../Tileset/mainlevbuild.png', import.meta.url).href;
const decorativeUrl = new URL('../../../Tileset/decorative.png', import.meta.url).href;

const MAINLEVBUILD_TILES: TileDefinition[] = createSheetTiles(mainlevbuildUrl, 'mainlevbuild', 'Mainlevbuild', TILESET_COLUMNS, TILESET_ROWS);
const DECORATIVE_TILES: TileDefinition[] = createSheetTiles(decorativeUrl, 'decorative', 'Decorative', TILESET_COLUMNS, TILESET_ROWS);

const propsStaticEntries = Object.entries(importedTiles).filter(([filePath]) => filePath.includes('/Props/Static/'));
const propsAnimatedFrameEntries = Object.entries(importedTiles).filter(([filePath]) => filePath.includes('/Props/Animated/Frames/'));
const propsAnimatedStripEntries = Object.entries(importedTiles).filter(
  ([filePath]) => filePath.includes('/Props/Animated/') && /_strip\.(png|jpe?g|svg)$/i.test(filePath),
);

function createPropItemDefinition({ id, label, url, frames, sheet }: { id: string; label: string; url: string; frames?: string[]; sheet?: TileDefinition['sheet'] }): ItemDefinition {
  const normalizedId = id.toLowerCase();
  const renderInfo = getPropRenderInfo(normalizedId);
  return {
    id: normalizedId,
    label,
    fallbackColor: '#fbbf24',
    url,
    frames,
    sheet,
    renderSize: renderInfo.size,
    renderOffset: renderInfo.offset,
  };
}

const STATIC_PROP_ITEMS: ItemDefinition[] = propsStaticEntries.map(([filePath, url]) => {
  const fileName = filePath.split('/').pop() ?? filePath;
  const id = fileName.replace(/\.[^.]+$/, '').toLowerCase();
  return createPropItemDefinition({
    id,
    label: normalizeLabel(fileName),
    url,
    frames: [url],
  });
});

const STRIP_FRAME_COUNTS: Record<string, number> = {
  'torch_strip.png': 3,
  'trap1_strip.png': 7,
};

const STRIP_PROP_ITEMS: ItemDefinition[] = propsAnimatedStripEntries.map(([filePath, url]) => {
  const fileName = filePath.split('/').pop() ?? filePath;
  const groupId = fileName.replace(/\.[^.]+$/, '').toLowerCase();
  const frameCount = STRIP_FRAME_COUNTS[fileName] ?? 1;
  return createPropItemDefinition({
    id: groupId,
    label: normalizeLabel(fileName),
    url,
    sheet: {
      x: 0,
      y: 0,
      columns: frameCount,
      rows: 1,
      tileSize: TILESET_TILE_SIZE,
      scale: TILESET_SCALE,
    },
  });
});

const ANIMATED_PROP_ITEMS: ItemDefinition[] = Array.from(
  propsAnimatedFrameEntries.reduce((map, [filePath, url]) => {
    const parts = filePath.split('/');
    const groupName = parts[parts.length - 2] ?? parts[parts.length - 1];
    const entries = map.get(groupName) ?? [];
    entries.push([filePath, url]);
    map.set(groupName, entries);
    return map;
  }, new Map<string, Array<[string, string]>>()),
).map(([groupName, entries]) => {
  const frames = entries
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map(([, url]) => url);
  const label = normalizeLabel(groupName);
  return createPropItemDefinition({
    id: groupName.toLowerCase(),
    label,
    url: frames[0],
    frames,
  });
});

const DECORATIVE_ITEM_DEFINITIONS: ItemDefinition[] = DECORATIVE_TILES.map((tile) => ({
  id: tile.id,
  label: tile.label,
  fallbackColor: tile.fallbackColor,
  url: tile.url,
  sheet: tile.sheet,
  renderSize: 48,
  renderOffset: { x: 8, y: 8 },
}));

const ITEM_DEFINITIONS: ItemDefinition[] = [
  ...STATIC_PROP_ITEMS,
  ...ANIMATED_PROP_ITEMS,
  ...STRIP_PROP_ITEMS,
  ...DECORATIVE_ITEM_DEFINITIONS,
];

const TILE_DEFINITIONS: TileDefinition[] = [
  { id: 'floor', label: 'Floor', fallbackColor: '#1f2937' },
  { id: 'wall', label: 'Wall', fallbackColor: '#0f172a' },
  ...MAINLEVBUILD_TILES,
];

const NEW_CHARACTER_SHEETS: Record<CharacterState, Partial<Record<Direction, string>>> = {
  Idle: {
    down: new URL('../../../NewCharacter/Sprites/IDLE/idle_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/IDLE/idle_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/IDLE/idle_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/IDLE/idle_up.png', import.meta.url).href,
  },
  Running: {
    down: new URL('../../../NewCharacter/Sprites/RUN/run_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/RUN/run_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/RUN/run_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/RUN/run_up.png', import.meta.url).href,
  },
  Attack1: {
    down: new URL('../../../NewCharacter/Sprites/ATTACK 1/attack1_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/ATTACK 1/attack1_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/ATTACK 1/attack1_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/ATTACK 1/attack1_up.png', import.meta.url).href,
  },
  Attack2: {
    down: new URL('../../../NewCharacter/Sprites/ATTACK 2/attack2_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/ATTACK 2/attack2_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/ATTACK 2/attack2_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/ATTACK 2/attack2_up.png', import.meta.url).href,
  },
  Dash: {
    down: new URL('../../../NewCharacter/Sprites/DASH/dash_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/DASH/dash_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/DASH/dash_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/DASH/dash_up.png', import.meta.url).href,
  },
  Hurt: {
    down: new URL('../../../NewCharacter/Sprites/HURT/hurt_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/HURT/hurt_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/HURT/hurt_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/HURT/hurt_up.png', import.meta.url).href,
  },
  Death: {
    down: new URL('../../../NewCharacter/Sprites/DEATH/death_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/DEATH/death_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/DEATH/death_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/DEATH/death_up.png', import.meta.url).href,
  },
  Heal: {
    down: new URL('../../../NewCharacter/Sprites/HEAL/heal_down.png', import.meta.url).href,
    left: new URL('../../../NewCharacter/Sprites/HEAL/heal_left.png', import.meta.url).href,
    right: new URL('../../../NewCharacter/Sprites/HEAL/heal_right.png', import.meta.url).href,
    up: new URL('../../../NewCharacter/Sprites/HEAL/heal_up.png', import.meta.url).href,
  },
};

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
const SPRITE_SHEET_FRAME_COUNT = 8;
const DASH_SPRITE_FRAME_COUNT = 7;
const DEATH_SPRITE_FRAME_COUNT = 7;
const HURT_SPRITE_FRAME_COUNT = 4;
const SPRITE_SHEET_FRAME_WIDTH = 96;
const SPRITE_SHEET_FRAME_HEIGHT = 80;
const SPRITE_SHEET_SCALE = 160 / SPRITE_SHEET_FRAME_HEIGHT;
const SPRITE_FRAME_DURATION = 90;
const ATTACK_FRAME_DURATION = 87.5;
const ATTACK_ANIMATION_DURATION = SPRITE_SHEET_FRAME_COUNT * ATTACK_FRAME_DURATION;
const DASH_DURATION = 500;
const DASH_FRAME_DURATION = DASH_DURATION / DASH_SPRITE_FRAME_COUNT;
const DASH_TILE_COUNT = 4;
const DASH_COOLDOWN_MS = 500;
const STAMINA_MAX = 100;
const DASH_STAMINA_COST = 30;
const STAMINA_REGEN_PER_SECOND = 28;
const ATTACK_COMBO_WINDOW = 600;
const ATTACK_COMBO_START = 700;
const ATTACK2_COOLDOWN = 500;
const SPRITE_FRAMES = Array.from({ length: SPRITE_SHEET_FRAME_COUNT }, (_, frame) => `frame_${String(frame).padStart(3, '0')}.png`);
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

function getRoomsFromMap(map: TileCell[][]): RoomInfo[] {
  const roomBounds = new Map<number, { left: number; top: number; right: number; bottom: number }>();

  for (let y = 0; y < map.length; y += 1) {
    for (let x = 0; x < map[y].length; x += 1) {
      const roomId = map[y][x].roomId;
      if (roomId == null) continue;
      const bounds = roomBounds.get(roomId) ?? { left: x, top: y, right: x, bottom: y };
      bounds.left = Math.min(bounds.left, x);
      bounds.top = Math.min(bounds.top, y);
      bounds.right = Math.max(bounds.right, x);
      bounds.bottom = Math.max(bounds.bottom, y);
      roomBounds.set(roomId, bounds);
    }
  }

  return Array.from(roomBounds.entries())
    .map(([id, bounds]) => ({
      id,
      left: bounds.left,
      top: bounds.top,
      width: bounds.right - bounds.left + 1,
      height: bounds.bottom - bounds.top + 1,
    }))
    .sort((a, b) => a.id - b.id);
}

function regenerateRoom(map: TileCell[][], roomId: number): TileCell[][] {
  const roomPositions: { x: number; y: number; cell: TileCell }[] = [];
  for (let y = 0; y < map.length; y += 1) {
    for (let x = 0; x < map[y].length; x += 1) {
      const cell = map[y][x];
      if (cell.roomId === roomId) {
        roomPositions.push({ x, y, cell });
      }
    }
  }

  if (roomPositions.length === 0) return map;

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const doorCells = new Map<string, string>();

  roomPositions.forEach(({ x, y, cell }) => {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
    if (isDoorTile(cell) || cell.tileId === 'enter' || cell.tileId === 'exit') {
      doorCells.set(`${x},${y}`, cell.tileId);
    }
  });

  const originalWidth = right - left + 1;
  const originalHeight = bottom - top + 1;
  const minWidth = 5;
  const minHeight = 5;
  const maxWidth = Math.min(24, map[0].length - 2, originalWidth + 4);
  const maxHeight = Math.min(24, map.length - 2, originalHeight + 4);
  const newWidth = randomInt(minWidth, Math.max(minWidth, maxWidth));
  const newHeight = randomInt(minHeight, Math.max(minHeight, maxHeight));

  const availableLeft = Math.max(1, left - 2);
  const availableTop = Math.max(1, top - 2);
  const availableRight = Math.min(map[0].length - newWidth - 2, left + 2);
  const availableBottom = Math.min(map.length - newHeight - 2, top + 2);
  const newLeft = randomInt(availableLeft, Math.max(availableLeft, availableRight));
  const newTop = randomInt(availableTop, Math.max(availableTop, availableBottom));
  const newRight = newLeft + newWidth - 1;
  const newBottom = newTop + newHeight - 1;

  const nextMap = map.map((row) => row.map((cell) => ({ ...cell })));

  roomPositions.forEach(({ x, y }) => {
    const cell = nextMap[y][x];
    cell.tileId = 'wall';
    cell.isWall = true;
    cell.roomId = undefined;
    cell.decoration = undefined;
    cell.item = undefined;
    cell.itemOffset = undefined;
  });

  for (let y = newTop; y <= newBottom; y += 1) {
    for (let x = newLeft; x <= newRight; x += 1) {
      const isBoundary = x === newLeft || x === newRight || y === newTop || y === newBottom;
      const doorType = doorCells.get(`${x},${y}`);
      if (isBoundary && doorType) {
        nextMap[y][x] = {
          tileId: doorType,
          isWall: false,
          roomId,
        };
        continue;
      }

      nextMap[y][x] = {
        tileId: isBoundary ? 'wall' : 'floor',
        isWall: isBoundary,
        roomId,
      };
    }
  }

  return nextMap;
}

function deleteRoomFromMap(map: TileCell[][], roomId: number): TileCell[][] {
  const nextMap = map.map((row) => row.map((cell) => ({ ...cell })));
  for (let y = 0; y < nextMap.length; y += 1) {
    for (let x = 0; x < nextMap[y].length; x += 1) {
      const cell = nextMap[y][x];
      if (cell.roomId === roomId) {
        cell.tileId = 'wall';
        cell.isWall = true;
        cell.roomId = undefined;
        cell.decoration = undefined;
        cell.item = undefined;
        cell.itemOffset = undefined;
      }
    }
  }
  return nextMap;
}

function getRoguelikeGenerator() {
  return (roguelikeGeneratorModule as any)?.default ?? (roguelikeGeneratorModule as any);
}

function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function buildRoomTemplateMap(): LevelData {
  const templates = loadRoomTemplates();
  const width = 51;
  const height = 51;
  const map: TileCell[][] = Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ tileId: 'wall', isWall: true })),
  );

  if (templates.length === 0) {
    return buildRoguelikeLevel();
  }

  const shuffledTemplates = shuffle([...templates]);
  const placedRooms: Array<{ roomId: number; left: number; top: number; width: number; height: number; center: Point }> = [];
  const maxRoomCount = Math.min(templates.length, 6);

  for (let index = 0; index < shuffledTemplates.length && placedRooms.length < maxRoomCount; index += 1) {
    const template = shuffledTemplates[index];
    let placed = false;
    for (let attempt = 0; attempt < 40 && !placed; attempt += 1) {
      const left = randomInt(1, width - template.width - 2);
      const top = randomInt(1, height - template.height - 2);
      const overlap = placedRooms.some((placedRoom) =>
        left < placedRoom.left + placedRoom.width + 1 &&
        left + template.width + 1 > placedRoom.left &&
        top < placedRoom.top + placedRoom.height + 1 &&
        top + template.height + 1 > placedRoom.top,
      );
      if (overlap) continue;

      const roomId = placedRooms.length;
      for (let y = 0; y < template.height; y += 1) {
        for (let x = 0; x < template.width; x += 1) {
          const source = template.map[y][x];
          map[top + y][left + x] = {
            tileId: source.tileId,
            isWall: source.isWall,
            roomId,
            decoration: source.decoration,
            item: source.item,
            itemOffset: source.itemOffset,
          };
        }
      }

      placedRooms.push({
        roomId,
        left,
        top,
        width: template.width,
        height: template.height,
        center: {
          x: (left + template.width / 2) * TILE_SIZE,
          y: (top + template.height / 2) * TILE_SIZE,
        },
      });
      placed = true;
    }
  }

  if (placedRooms.length === 0) {
    return buildRoguelikeLevel();
  }

  for (let index = 1; index < placedRooms.length; index += 1) {
    const previous = placedRooms[index - 1].center;
    const current = placedRooms[index].center;
    const startX = Math.floor(previous.x / TILE_SIZE);
    const startY = Math.floor(previous.y / TILE_SIZE);
    const targetX = Math.floor(current.x / TILE_SIZE);
    const targetY = Math.floor(current.y / TILE_SIZE);

    let x = startX;
    let y = startY;
    while (x !== targetX) {
      x += x < targetX ? 1 : -1;
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        map[y][x] = { tileId: 'floor', isWall: false, roomId: placedRooms[index].roomId };
      }
    }
    while (y !== targetY) {
      y += y < targetY ? 1 : -1;
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        map[y][x] = { tileId: 'floor', isWall: false, roomId: placedRooms[index].roomId };
      }
    }
  }

  const enterRoom = placedRooms[0];
  const exitRoom = placedRooms[placedRooms.length - 1];
  const start = {
    x: ((enterRoom.left + enterRoom.width / 2) * TILE_SIZE),
    y: ((enterRoom.top + enterRoom.height / 2) * TILE_SIZE),
  };

  return { map, start, roomCount: placedRooms.length };
}

function buildRoguelikeLevel(): LevelData {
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

function buildLevelMap(): LevelData {
  const templates = loadRoomTemplates();
  if (templates.length > 0) {
    return buildRoomTemplateMap();
  }
  return buildRoguelikeLevel();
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

function loadRoomTemplates(): RoomTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const serialized = window.localStorage.getItem(ROOM_TEMPLATES_KEY);
    if (!serialized) return [];
    const parsed = JSON.parse(serialized) as RoomTemplate[];
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

function saveRoomTemplates(templates: RoomTemplate[]) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ROOM_TEMPLATES_KEY, JSON.stringify(templates));
}

function makeRoomTemplateMap(width: number, height: number): TileCell[][] {
  const roomMap: TileCell[][] = Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => {
      const border = x === 0 || y === 0 || x === width - 1 || y === height - 1;
      return {
        tileId: border ? 'wall' : 'floor',
        isWall: border,
        roomId: 0,
      } as TileCell;
    }),
  );

  return roomMap;
}

function getCharacterSheet(state: CharacterState, direction: Direction) {
  return NEW_CHARACTER_SHEETS[state][direction];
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
  const [selectedTileId, setSelectedTileId] = useState(TILE_DEFINITIONS[0]?.id ?? 'floor');
  const [selectedItemId, setSelectedItemId] = useState(ITEM_DEFINITIONS[0]?.id ?? '');
  const [editorTab, setEditorTab] = useState<'tiles' | 'items' | 'rooms'>('tiles');
  const [deleteMode, setDeleteMode] = useState(false);
  const [editorMode, setEditorMode] = useState<'paint' | 'delete'>('paint');
  const [wallMode, setWallMode] = useState(false);
  const [roomTemplates, setRoomTemplates] = useState<RoomTemplate[]>(() => loadRoomTemplates());
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | null>(roomTemplates[0]?.id ?? null);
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
  const attackTimeoutRef = useRef<number | undefined>(undefined);
  const dashTimeoutRef = useRef<number | undefined>(undefined);
  const dashCooldownRef = useRef<number | undefined>(undefined);
  const dashAttackWindowTimeoutRef = useRef<number | undefined>(undefined);
  const comboActivationTimeoutRef = useRef<number | undefined>(undefined);
  const comboWindowTimeoutRef = useRef<number | undefined>(undefined);
  const dashStartRef = useRef<Point | null>(null);
  const dashTargetRef = useRef<Point | null>(null);
  const dashElapsedRef = useRef(0);
  const attackCooldownRef = useRef(false);
  const comboWindowActiveRef = useRef(false);
  const dashAttackEligibleRef = useRef(false);
  const attackFacingRef = useRef<Direction>('down');
  const aimDirectionRef = useRef<Direction>('down');
  const staminaRef = useRef<number>(STAMINA_MAX);
  const [stamina, setStamina] = useState<number>(STAMINA_MAX);
  const dashReadyRef = useRef(true);
  const [dashReady, setDashReady] = useState(true);
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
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

  const startAttack2 = useCallback(() => {
    comboWindowActiveRef.current = false;
    if (comboWindowTimeoutRef.current) {
      window.clearTimeout(comboWindowTimeoutRef.current);
      comboWindowTimeoutRef.current = undefined;
    }
    if (attackTimeoutRef.current) {
      window.clearTimeout(attackTimeoutRef.current);
      attackTimeoutRef.current = undefined;
    }

    setAttackState('Attack2');
    setAnimationFrame(0);
    attackTimeoutRef.current = window.setTimeout(() => {
      setAttackState(null);
      attackTimeoutRef.current = undefined;
      attackCooldownRef.current = true;
      window.setTimeout(() => {
        attackCooldownRef.current = false;
      }, ATTACK2_COOLDOWN);
    }, ATTACK_ANIMATION_DURATION);
  }, []);

  const startAttack1 = useCallback(() => {
    if (attackTimeoutRef.current) {
      window.clearTimeout(attackTimeoutRef.current);
      attackTimeoutRef.current = undefined;
    }
    if (comboActivationTimeoutRef.current) {
      window.clearTimeout(comboActivationTimeoutRef.current);
      comboActivationTimeoutRef.current = undefined;
    }
    comboWindowActiveRef.current = false;

    setAttackState('Attack1');
    setIsMoving(false);
    setAnimationFrame(0);

    comboActivationTimeoutRef.current = window.setTimeout(() => {
      comboWindowActiveRef.current = true;
      comboWindowTimeoutRef.current = window.setTimeout(() => {
        comboWindowActiveRef.current = false;
        comboWindowTimeoutRef.current = undefined;
      }, ATTACK_COMBO_WINDOW);
      comboActivationTimeoutRef.current = undefined;
    }, ATTACK_COMBO_START);

    attackTimeoutRef.current = window.setTimeout(() => {
      setAttackState(null);
      attackTimeoutRef.current = undefined;
    }, ATTACK_ANIMATION_DURATION);
  }, []);

  const handleAttack = useCallback(() => {
    if (editorOpen || isDoorTransitioning || attackCooldownRef.current) return;
    if (attackState === 'Attack2') return;

    const isDashAttack = dashAttackEligibleRef.current;
    if (isDashAttack) {
      dashAttackEligibleRef.current = false;
      if (dashAttackWindowTimeoutRef.current) {
        window.clearTimeout(dashAttackWindowTimeoutRef.current);
        dashAttackWindowTimeoutRef.current = undefined;
      }
      // Note: dash attack bonus is tracked here for future damage implementation.
    }

    if (attackState === null && comboWindowActiveRef.current) {
      attackFacingRef.current = aimDirectionRef.current;
      startAttack2();
      return;
    }
    if (attackState === 'Attack1') return;

    attackFacingRef.current = aimDirectionRef.current;
    startAttack1();
  }, [attackState, editorOpen, isDoorTransitioning, startAttack1, startAttack2]);

  const world = useMemo(
    () => ({ width: (map[0]?.length ?? 0) * TILE_SIZE, height: map.length * TILE_SIZE }),
    [map],
  );

  const camera = useMemo(
    () => ({
      x: clamp(viewport.width / 2 - player.x, viewport.width - world.width, 0),
      y: clamp(viewport.height / 2 - player.y, viewport.height - world.height, 0),
    }),
    [player, viewport, world.width, world.height],
  );

  const getPointerDirection = useCallback(
    (event: PointerEvent) => {
      if (!playfieldRef.current) return 'down' as Direction;
      const rect = playfieldRef.current.getBoundingClientRect();
      const mouseX = event.clientX - rect.left - camera.x;
      const mouseY = event.clientY - rect.top - camera.y;
      const dx = mouseX - playerRef.current.x;
      const dy = mouseY - playerRef.current.y;
      if (Math.abs(dx) > Math.abs(dy)) {
        return dx > 0 ? 'right' : 'left';
      }
      return dy > 0 ? 'down' : 'up';
    },
    [camera.x, camera.y],
  );

  const getDashDirection = useCallback(
    (event: PointerEvent) => getPointerDirection(event),
    [getPointerDirection],
  );

  const performDash = useCallback(
    (direction: Direction) => {
      const targetDistance = TILE_SIZE * DASH_TILE_COUNT;
      const target = {
        x: clamp(playerRef.current.x + directionVector[direction].x * targetDistance, PLAYER_RADIUS, world.width - PLAYER_RADIUS),
        y: clamp(playerRef.current.y + directionVector[direction].y * targetDistance, PLAYER_RADIUS, world.height - PLAYER_RADIUS),
      };

      const step = TILE_SIZE / 4;
      const deltaX = directionVector[direction].x * step;
      const deltaY = directionVector[direction].y * step;
      let current = { ...playerRef.current };
      while (Math.abs(current.x - target.x) > 1 || Math.abs(current.y - target.y) > 1) {
        const next = { x: current.x + deltaX, y: current.y + deltaY };
        if (!canOccupy(map, next, true)) break;
        current = next;
      }

      return current;
    },
    [map, world.width, world.height],
  );

  const startDash = useCallback(
    (direction: Direction) => {
      if (attackState || editorOpen || isDoorTransitioning) return;
      if (!dashReadyRef.current || staminaRef.current < DASH_STAMINA_COST) return;
      if (dashTimeoutRef.current) {
        window.clearTimeout(dashTimeoutRef.current);
        dashTimeoutRef.current = undefined;
      }
      if (dashAttackWindowTimeoutRef.current) {
        window.clearTimeout(dashAttackWindowTimeoutRef.current);
        dashAttackWindowTimeoutRef.current = undefined;
      }
      if (dashCooldownRef.current) {
        window.clearTimeout(dashCooldownRef.current);
        dashCooldownRef.current = undefined;
      }

      staminaRef.current = Math.max(0, staminaRef.current - DASH_STAMINA_COST);
      setStamina(staminaRef.current);
      dashReadyRef.current = false;
      setDashReady(false);
      dashCooldownRef.current = window.setTimeout(() => {
        dashReadyRef.current = true;
        setDashReady(true);
        dashCooldownRef.current = undefined;
      }, DASH_COOLDOWN_MS);

      const target = performDash(direction);
      dashStartRef.current = { ...playerRef.current };
      dashTargetRef.current = target;
      dashElapsedRef.current = 0;

      attackFacingRef.current = direction;
      setAttackState('Dash');
      setFacing(direction);
      setAnimationFrame(0);

      dashTimeoutRef.current = window.setTimeout(() => {
        setAttackState(null);
        dashTimeoutRef.current = undefined;
        dashAttackEligibleRef.current = true;
        dashAttackWindowTimeoutRef.current = window.setTimeout(() => {
          dashAttackEligibleRef.current = false;
          dashAttackWindowTimeoutRef.current = undefined;
        }, 600);
      }, DASH_DURATION);
    },
    [attackState, editorOpen, isDoorTransitioning, performDash],
  );

  const handleDash = useCallback(
    (event: PointerEvent) => {
      event.preventDefault();
      const direction = getDashDirection(event);
      startDash(direction);
    },
    [getDashDirection, startDash],
  );

  const currentRoomId = useMemo(() => getRoomIdAtPosition(map, player), [map, player]);
  const rooms = useMemo(() => getRoomsFromMap(map), [map]);
  const activeRoomId = selectedRoomId ?? currentRoomId;
  const selectedTemplate = roomTemplates.find((template) => template.id === selectedTemplateId) ?? null;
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
      if (event.code === 'Space') {
        event.preventDefault();
        const direction = aimDirectionRef.current;
        startDash(direction);
        return;
      }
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
      aimDirectionRef.current = getPointerDirection(event);
      if (event.button === 0) {
        handleAttack();
        return;
      }
      if (event.button === 2) {
        event.preventDefault();
        handleDash(event);
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (editorOpen) return;
      aimDirectionRef.current = getPointerDirection(event);
    };

    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp, { passive: false });
    window.addEventListener('pointerdown', handlePointerDown, { passive: false });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('blur', clearKeys);
    document.addEventListener('visibilitychange', clearKeys);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', clearKeys);
    };
  }, [editorOpen, handleAttack, setDirection]);

  useEffect(() => {
    const sheetUrls = Object.values(NEW_CHARACTER_SHEETS).flatMap((dirMap) => Object.values(dirMap)).filter(Boolean) as string[];
    const preload = sheetUrls.map((url) => {
      const image = new Image();
      image.src = url;
      return image;
    });
    return () => preload.forEach((image) => {
      image.src = '';
    });
  }, []);

  useEffect(() => {
    const tick = (timestamp: number) => {
      const previous = lastFrameRef.current ?? timestamp;
      const elapsed = Math.min(40, timestamp - previous);
      lastFrameRef.current = timestamp;

      if (staminaRef.current < STAMINA_MAX) {
        const nextStamina = Math.min(STAMINA_MAX, staminaRef.current + STAMINA_REGEN_PER_SECOND * (elapsed / 1000));
        if (nextStamina !== staminaRef.current) {
          staminaRef.current = nextStamina;
          setStamina(nextStamina);
        }
      }

      if (editorOpen || isDoorTransitioning) {
        setIsMoving(false);
        frameRef.current = requestAnimationFrame(tick);
        return;
      }

      if (attackState) {
        const attackFrameCount =
          attackState === 'Dash'
            ? DASH_SPRITE_FRAME_COUNT
            : attackState === 'Death'
            ? DEATH_SPRITE_FRAME_COUNT
            : attackState === 'Hurt'
            ? HURT_SPRITE_FRAME_COUNT
            : SPRITE_SHEET_FRAME_COUNT;
        const frameDuration = attackState === 'Dash' ? DASH_FRAME_DURATION : ATTACK_FRAME_DURATION;
        animationClockRef.current += elapsed;
        if (animationClockRef.current >= frameDuration) {
          animationClockRef.current = 0;
          setAnimationFrame((frame) => (frame + 1) % attackFrameCount);
        }

        if (attackState === 'Dash' && dashStartRef.current && dashTargetRef.current) {
          dashElapsedRef.current = Math.min(DASH_DURATION, dashElapsedRef.current + elapsed);
          const progress = dashElapsedRef.current / DASH_DURATION;
          playerRef.current = {
            x: dashStartRef.current.x + (dashTargetRef.current.x - dashStartRef.current.x) * progress,
            y: dashStartRef.current.y + (dashTargetRef.current.y - dashStartRef.current.y) * progress,
          };
          setPlayer(playerRef.current);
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
      if (attackTimeoutRef.current) {
        window.clearTimeout(attackTimeoutRef.current);
      }
      if (comboWindowTimeoutRef.current) {
        window.clearTimeout(comboWindowTimeoutRef.current);
      }
      if (dashTimeoutRef.current) {
        window.clearTimeout(dashTimeoutRef.current);
      }
      if (dashCooldownRef.current) {
        window.clearTimeout(dashCooldownRef.current);
      }
      if (dashAttackWindowTimeoutRef.current) {
        window.clearTimeout(dashAttackWindowTimeoutRef.current);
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

  const createRoomTemplate = useCallback(() => {
    const widthInput = window.prompt('New room width (minimum 5, maximum 24):', '10');
    if (!widthInput) return;
    const heightInput = window.prompt('New room height (minimum 5, maximum 24):', '8');
    if (!heightInput) return;

    const width = Math.max(5, Math.min(24, Number(widthInput)));
    const height = Math.max(5, Math.min(24, Number(heightInput)));
    if (Number.isNaN(width) || Number.isNaN(height)) return;

    const nextTemplateId = roomTemplates.reduce((maxId, template) => Math.max(maxId, template.id), 0) + 1;
    const nextTemplate: RoomTemplate = {
      id: nextTemplateId,
      name: `Room ${nextTemplateId}`,
      width,
      height,
      map: makeRoomTemplateMap(width, height),
    };

    const nextTemplates = [...roomTemplates, nextTemplate];
    setRoomTemplates(nextTemplates);
    saveRoomTemplates(nextTemplates);
    setSelectedTemplateId(nextTemplateId);
  }, [roomTemplates]);

  const loadRoomTemplate = useCallback(
    (templateId: number) => {
      setSelectedTemplateId(templateId);
    },
    [],
  );

  const saveCurrentTemplates = useCallback((templates: RoomTemplate[]) => {
    setRoomTemplates(templates);
    saveRoomTemplates(templates);
  }, []);

  const loadRoom = useCallback(
    (roomId: number) => {
      if (selectedRoomId === roomId) return;
      updateMap(map);
      setSelectedRoomId(roomId);
      const room = rooms.find((roomEntry) => roomEntry.id === roomId);
      if (!room) return;
      const centerPoint = {
        x: ((room.left + room.left + room.width - 1) / 2 + 0.5) * TILE_SIZE,
        y: ((room.top + room.top + room.height - 1) / 2 + 0.5) * TILE_SIZE,
      };
      playerRef.current = centerPoint;
      setPlayer(centerPoint);
    },
    [map, rooms, selectedRoomId, updateMap],
  );

  const regenerateSelectedRoom = useCallback(() => {
    const roomId = selectedRoomId ?? currentRoomId;
    if (roomId == null) return;
    updateMap(regenerateRoom(map, roomId));
  }, [currentRoomId, map, selectedRoomId, updateMap]);

  const setTile = useCallback(
    (column: number, row: number) => {
      const nextMap = map.map((mapRow, y) =>
        mapRow.map((cell, x) => {
          if (x !== column || y !== row) return cell;
          if (editorTab === 'items') {
            if (deleteMode) {
              if (cell.item == null && cell.decoration == null) return cell;
              return {
                ...cell,
                item: undefined,
                decoration: undefined,
                itemOffset: undefined,
              };
            }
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
    [editorTab, map, selectedItem.id, selectedTile.id, wallMode, deleteMode, updateMap],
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
      return { stack, index };
    });
  }, []);

  const currentCharacterState = attackState ?? (isMoving ? 'Running' : 'Idle');
  const currentCharacterDirection = attackState ? attackFacingRef.current : facing;
  const currentCharacterSheet = getCharacterSheet(currentCharacterState, currentCharacterDirection);
  const currentCharacterFrameCount =
    currentCharacterState === 'Dash'
      ? DASH_SPRITE_FRAME_COUNT
      : currentCharacterState === 'Death'
      ? DEATH_SPRITE_FRAME_COUNT
      : currentCharacterState === 'Hurt'
      ? HURT_SPRITE_FRAME_COUNT
      : SPRITE_SHEET_FRAME_COUNT;
  const currentSpritePath = currentCharacterSheet ?? '';
  const currentSpriteStyle = currentCharacterSheet
    ? {
        backgroundImage: `url(${currentCharacterSheet})`,
        backgroundRepeat: 'no-repeat',
        backgroundPosition: `-${animationFrame * SPRITE_SHEET_FRAME_WIDTH * SPRITE_SHEET_SCALE}px center`,
        backgroundSize: `${currentCharacterFrameCount * SPRITE_SHEET_FRAME_WIDTH * SPRITE_SHEET_SCALE}px ${SPRITE_SHEET_FRAME_HEIGHT * SPRITE_SHEET_SCALE}px`,
      }
    : undefined;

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
                  const itemFrameCount = itemDefinition?.frames?.length ?? 0;
                  const itemFrameUrl = itemDefinition?.frames?.[itemFrameCount > 0 ? animationFrame % itemFrameCount : 0] ?? itemDefinition?.url;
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
                        backgroundSize: definition?.sheet
                          ? `${definition.sheet.columns * definition.sheet.tileSize * definition.sheet.scale}px ${definition.sheet.rows * definition.sheet.tileSize * definition.sheet.scale}px`
                          : 'cover',
                        backgroundPosition: definition?.sheet
                          ? `-${definition.sheet.x * definition.sheet.tileSize * definition.sheet.scale}px -${definition.sheet.y * definition.sheet.tileSize * definition.sheet.scale}px`
                          : 'center',
                      }}
                      aria-label={`Map tile ${x + 1}, ${y + 1} ${cell.tileId}`}
                    >
                                {visible && cell.decoration ? <span className={`map-tile__decoration map-tile__decoration--${cell.decoration}`} /> : null}
                      {visible && itemDefinition ? (
                        (() => {
                          const itemSize = itemDefinition.renderSize ?? 58;
                          const offset = itemDefinition.renderOffset ?? { x: (TILE_SIZE - itemSize) / 2, y: (TILE_SIZE - itemSize) / 2 };
                          return itemDefinition.sheet ? (
                            <div
                              className="map-item map-item--sheet"
                              style={{
                                width: itemSize,
                                height: itemSize,
                                top: offset.y,
                                left: offset.x,
                                backgroundImage: `url(${itemDefinition.url})`,
                                backgroundRepeat: 'no-repeat',
                                backgroundSize: `${itemDefinition.sheet.columns * itemSize}px ${itemDefinition.sheet.rows * itemSize}px`,
                                backgroundPosition: `-${(animationFrame % itemDefinition.sheet.columns) * itemSize}px -${itemDefinition.sheet.y * itemSize}px`,
                              }}
                              aria-label={itemDefinition.label}
                            />
                          ) : (
                            <img
                              className="map-item"
                              src={itemFrameUrl ?? itemDefinition.url}
                              alt={itemDefinition.label}
                              draggable={false}
                              style={{
                                width: itemSize,
                                height: itemSize,
                                top: offset.y,
                                left: offset.x,
                              }}
                            />
                          );
                        })()
                      ) : null}
                    </button>
                  );
                }),
              )}
            </div>
            <div className={`player${isMoving ? ' is-moving' : ''}`} style={{ left: player.x, top: player.y }} data-testid="player-character" aria-label="Our character">
              {currentCharacterSheet ? (
                <div className="player-sprite" style={currentSpriteStyle} />
              ) : null}
            </div>
          </div>
        </div>
        <div className={`screen-fade${fadeState ? ` screen-fade--${fadeState}` : ''}`} aria-hidden="true" />

        <div className="stamina-panel" aria-label="Stamina gauge">
          <div className="stamina-panel__label">Stamina</div>
          <div className="stamina-panel__bar">
            <div className="stamina-panel__fill" style={{ width: `${(stamina / STAMINA_MAX) * 100}%` }} />
          </div>
          <div className="stamina-panel__value">{Math.round(stamina)} / {STAMINA_MAX}</div>
        </div>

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
                <button type="button" className={editorTab === 'rooms' ? 'is-active' : ''} onClick={() => setEditorTab('rooms')}>
                  Rooms
                </button>
              </div>
              {editorTab === 'tiles' ? (
                <label className="map-editor__toggle">
                  <input type="checkbox" checked={wallMode} onChange={(event) => setWallMode(event.target.checked)} />
                  Mark walls
                </label>
              ) : null}
              {editorTab === 'rooms' ? (
                <>
                  <button type="button" className="map-editor__room-action" onClick={createRoomTemplate}>
                    New Room
                  </button>
                  <button type="button" className="map-editor__room-action" onClick={regenerateSelectedRoom} disabled={activeRoomId == null}>
                    Regenerate Room
                  </button>
                  <button type="button" className="map-editor__room-action" onClick={() => {
                    if (activeRoomId == null) return;
                    if (!window.confirm('Delete room ' + activeRoomId + '?')) return;
                    updateMap(deleteRoomFromMap(map, activeRoomId));
                    setSelectedRoomId(null);
                  }} disabled={activeRoomId == null}>
                    Delete Room
                  </button>
                </>
              ) : null}
              {editorTab === 'items' ? (
                <label className={`map-editor__toggle${deleteMode ? ' is-active' : ''}`}>
                  <input type="checkbox" checked={deleteMode} onChange={(event) => setDeleteMode(event.target.checked)} />
                  Delete props
                </label>
              ) : null}
              <div className="map-editor__selected">
                {editorTab === 'rooms' ? (
                  <>Selected room: <strong>{activeRoomId ?? 'none'}</strong></>
                ) : (
                  <>Selected {editorTab === 'items' ? 'item' : 'tile'}: <strong>{editorTab === 'items' ? selectedItem.label : selectedTile.label}</strong></>
                )}
              </div>
            </div>
            <div className="map-editor__palette" role="list">
              {editorTab === 'rooms' ? (
                <>
                  {roomTemplates.length > 0 ? (
                    <>
                      <div className="map-editor__section-label">Room templates</div>
                      {roomTemplates.map((template) => (
                        <button
                          key={template.id}
                          type="button"
                          className={`map-editor__tile ${selectedTemplateId === template.id ? 'is-selected' : ''}`}
                          onClick={() => loadRoomTemplate(template.id)}
                        >
                          <span>{template.name}</span>
                          <span>{template.width}x{template.height}</span>
                        </button>
                      ))}
                    </>
                  ) : (
                    <div className="map-editor__tile map-editor__empty-state">No room templates yet. Create one with New Room.</div>
                  )}
                  <div className="map-editor__section-label">Current map rooms</div>
                  {rooms.map((room) => (
                    <button
                      key={room.id}
                      type="button"
                      className={`map-editor__tile ${activeRoomId === room.id ? 'is-selected' : ''}`}
                      onClick={() => loadRoom(room.id)}
                    >
                      <span>Room {room.id}</span>
                      <span>{room.width}x{room.height}</span>
                    </button>
                  ))}
                </>
              ) : (editorTab === 'tiles' ? TILE_DEFINITIONS : ITEM_DEFINITIONS).map((tile) => {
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
                          tile.sheet ? (
                            <div
                              className="map-editor__tile-sheet"
                              style={{
                                backgroundImage: `url(${tile.url})`,
                                backgroundRepeat: 'no-repeat',
                                backgroundSize: `${tile.sheet.columns * TILESET_TILE_SIZE * TILESET_SCALE}px ${tile.sheet.rows * TILESET_TILE_SIZE * TILESET_SCALE}px`,
                                backgroundPosition: `-${tile.sheet.x * TILESET_TILE_SIZE * TILESET_SCALE}px -${tile.sheet.y * TILESET_TILE_SIZE * TILESET_SCALE}px`,
                              }}
                              aria-label={tile.label}
                            />
                          ) : (
                            <img src={tile.url} alt={tile.label} />
                          )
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
