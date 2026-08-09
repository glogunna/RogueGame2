/// <reference types='vite/client' />

declare module '@rng/level/roguelike' {
  import type { RoguelikeLevel, RoguelikeRoom, RoguelikeDoor, RoguelikeSpecial } from '@rng/level/roguelike';

  type RoguelikeRoom = { left: number; top: number; width: number; height: number; id: number };
  type RoguelikeDoor = { id: number; x: number; y: number; rooms?: number[] };
  type RoguelikeSpecial = { room_id: number; door_id: number };
  export type RoguelikeLevel = {
    width: number;
    height: number;
    enter?: { x: number; y: number; room_id: number };
    exit?: { x: number; y: number; room_id: number };
    deadends: number[];
    special?: RoguelikeSpecial | null;
    door_count: number;
    doors: Record<string, RoguelikeDoor>;
    room_count: number;
    rooms: Record<string, RoguelikeRoom>;
    walls: unknown[];
    world: number[][];
  };
  const roguelikeGenerator: (config: any) => RoguelikeLevel;
  export = roguelikeGenerator;
}

declare module '@tileset/*' {
  const src: string;
  export default src;
}


declare module '@rng/level/roguelike/*' {
  const src: any;
  export default src;
}
