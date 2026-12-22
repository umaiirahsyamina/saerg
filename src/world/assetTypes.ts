/**
 * assetTypes.ts — TypeScript shapes for src/data/assets.json.
 *
 * The JSON file decides WHAT is in the office and WHERE. The code in this
 * folder only knows HOW to load and place things. See the "_readme" lines at
 * the top of assets.json for a plain-language description of each field.
 */

/** [x, y, z] in metres, or degrees when used as a rotation. */
export type Vec3Tuple = [number, number, number];

/** A box on the floor plan, in a model's own coordinates. */
export interface Region {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** What the player sees when looking at an interactable object. */
export interface InteractDef {
  /** Text after the key, e.g. "Pick up USB drive" → "E · Pick up USB drive". */
  prompt: string;
  /** Small objects get an invisible, larger "hit box" of at least this size (metres). */
  minHitSize?: number;
}

/** A labelled coloured box used when there is no model for an object. */
export interface PlaceholderDef {
  size: Vec3Tuple;
  color: string;
  label: string;
}

/** One entry of the "objects" list: a thing placed in the office. */
export interface ObjectDef {
  /** Logical ID from CLAUDE.md Section 4 (or a decoration name). */
  id: string;
  description?: string;

  // ---- Where the geometry comes from (exactly one of these) ----
  /** Key in the "models" table. */
  model?: string;
  /** This object is a piece of another, already placed, object. */
  partOf?: string;
  /** This ID is just another name for an existing object. */
  aliasOf?: string;
  /** Simple geometry made in code. */
  builtin?:
    "phone" | "poster" | "marker" | "board" | "extinguisher" | "aircon" | "laptop" | "panel";
  /** Labelled box. */
  placeholder?: PlaceholderDef;

  // ---- Which parts of the model to keep ----
  region?: Region;
  /** Regular expression tested against the names of a mesh and its parents. */
  nodes?: string;

  // ---- Placement ----
  /**
   * The point of the model that is put at `position`:
   * "bottom" (default) = centre of its base, "center" = its middle,
   * or an explicit point in the model's own coordinates.
   */
  anchor?: "bottom" | "center" | Vec3Tuple;
  /** Scale the model so its largest side is this many metres. */
  fitSize?: number;
  position?: Vec3Tuple;
  /** Degrees around the x, y and z axes. */
  rotation?: Vec3Tuple;

  /**
   * Which part of the world the object belongs to: "office" (default, Day 1) or
   * "pantry" (Day 2). The area the player is not in is switched off to save work.
   */
  area?: "office" | "pantry";
  /** Draw both sides of every surface (for models whose walls were made to be seen from outside). */
  doubleSided?: boolean;
  /**
   * Colours multiplied into some of the model's materials, by material name,
   * e.g. { "img1_1": "#8A7E72" } makes the pantry plaster walls darker.
   */
  materialTints?: Record<string, string>;

  // ---- Behaviour ----
  /** The player cannot walk through it. */
  collide?: boolean;
  /** It starts invisible and is shown by a scenario (e.g. the spot to put the USB drive back). */
  hidden?: boolean;
  /** It will be moved during the game, so it must not be "frozen" for performance. */
  movable?: boolean;
  interact?: InteractDef;

  // ---- Only for builtin "poster" ----
  /** Key in the "textures" table. */
  texture?: string;
  /** [width, height] in metres (poster and board). */
  size?: [number, number];

  // ---- Only for builtin "panel" ----
  /** [width, height, depth] in metres. */
  panelSize?: Vec3Tuple;
  /** Colour of the panel; leave it out for an invisible blocker. */
  color?: string;
  /**
   * Name of a material from an already loaded model to copy onto the panel,
   * so an added wall matches the model's own walls (e.g. the pantry plaster).
   * Falls back to `color` if no material has that name.
   */
  materialFrom?: string;
  /** Colour multiplied into the copied material (e.g. "#FFFFFF" keeps it as the model had it). */
  tint?: string;
  /** [width, height] in metres covered by one repeat of that material's texture. */
  textureRepeat?: [number, number];

  // ---- Only for builtin "board" ----
  boardStyle?: "whiteboard" | "noticeboard" | "picture" | "sign";
  /** Text on a whiteboard or sign, top to bottom. The first line is the heading. */
  lines?: string[];
  /** Which design a "picture" board shows: 1, 2 or 3. */
  variant?: number;
}

/** Which animation file to use for each NPC action. Values are keys in "models". */
export interface NpcAnimations {
  idle: string;
  walk: string;
  talk: string;
}

/** One entry of the "npcs" list. */
export interface NpcDef {
  id: string;
  description?: string;
  model: string;
  animations: NpcAnimations;
  position: Vec3Tuple;
  /** Degrees. 0 = facing north (+z). */
  rotationY: number;
  /** Recolour some materials (used to turn Daniel's avatar into the courier). */
  tint?: { material: string; color: string }[];
  /** Hide meshes whose material name contains one of these words. */
  hideMaterials?: string[];
  /** A prop attached to one of the skeleton's bones. */
  carry?: { model: string; fitSize: number; bone: string; offset: Vec3Tuple };
}

/** The whole assets.json file. */
export interface AssetsFile {
  paths: { models: string; textures: string };
  models: Record<string, string>;
  textures: Record<string, string>;
  objects: ObjectDef[];
  npcs: NpcDef[];
  /** Folders of the sound files, and which file is which sound effect. */
  audio: {
    voicePath: string;
    sfxPath: string;
    /** Logical name (alarm, ping, ...) → file name, or null when there is no file yet. */
    sfx: Record<string, string | null>;
  };
}
