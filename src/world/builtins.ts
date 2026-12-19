/**
 * builtins.ts — small objects made from basic shapes in code:
 *
 *  - placeholder box: a coloured box with a text label, shown when a model is missing
 *  - phone: a simple low-poly smartphone (the phone's screen is an HTML overlay later,
 *    so the 3D object only needs to look like a phone lying on the desk)
 *  - poster: a flat picture in a thin frame for the 997 awareness poster
 *  - marker: a flat amber disc on the floor that marks a spot (where the USB drive was found)
 *  - board: a whiteboard, noticeboard, framed picture or sign (wall decoration)
 *  - extinguisher: a wall-mounted fire extinguisher
 *  - aircon: a wall-mounted split air conditioner
 *  - laptop: an open laptop (the pantry's work laptop; its screen is an HTML overlay)
 *  - panel: a plain box, or an invisible one that only blocks the player
 *
 * Every function returns one parent node, already sitting with its base (or its
 * centre, for the poster) on the origin, so the office builder can place it.
 */
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

import type { PlaceholderDef } from "./assetTypes";

/** A flat-coloured material that is not shiny. */
function matteMaterial(name: string, hexColor: string, scene: Scene): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseColor = Color3.FromHexString(hexColor);
  material.specularColor = Color3.Black();
  return material;
}

/** Draws centred text on a small canvas and returns it as a texture. */
function labelTexture(name: string, label: string, hexColor: string, scene: Scene): DynamicTexture {
  const texture = new DynamicTexture(name, { width: 512, height: 256 }, scene, true);
  const context = texture.getContext() as CanvasRenderingContext2D;
  context.fillStyle = hexColor;
  context.fillRect(0, 0, 512, 256);
  context.fillStyle = "#FFFFFF";
  context.font = "bold 56px 'Space Grotesk', Arial, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  // Put each word on its own line so long labels still fit.
  const words = label.split(" ");
  const lineHeight = 64;
  const firstLineY = 128 - ((words.length - 1) * lineHeight) / 2;
  words.forEach((word, index) => context.fillText(word, 256, firstLineY + index * lineHeight));
  texture.update();
  return texture;
}

/** A labelled box standing on the origin. Used for missing models. */
export function createPlaceholderBox(id: string, def: PlaceholderDef, scene: Scene): TransformNode {
  const [width, height, depth] = def.size;
  const parent = new TransformNode(id, scene);

  const box = CreateBox(`${id}_box`, { width, height, depth }, scene);
  box.position.y = height / 2;
  box.material = matteMaterial(`${id}_mat`, def.color, scene);
  box.parent = parent;

  // One label on the front and one on the back, so it can be read from both sides.
  const labelMaterial = new StandardMaterial(`${id}_labelMat`, scene);
  labelMaterial.diffuseTexture = labelTexture(`${id}_labelTex`, def.label, def.color, scene);
  labelMaterial.emissiveColor = new Color3(0.6, 0.6, 0.6);
  labelMaterial.specularColor = Color3.Black();
  const labelWidth = width * 0.9;
  for (const side of [-1, 1]) {
    const label = CreatePlane(
      `${id}_label${side}`,
      { width: labelWidth, height: labelWidth / 2 },
      scene,
    );
    label.material = labelMaterial;
    label.position.set(0, height * 0.6, side * (depth / 2 + 0.002));
    // A plane's picture faces -z, so turn the one on the +z side around.
    label.rotation.y = side === 1 ? Math.PI : 0;
    label.parent = parent;
  }
  return parent;
}

/** A simple smartphone lying flat on the origin, screen up. About 7.5 × 15.5 cm. */
export function createPhone(id: string, scene: Scene): TransformNode {
  const parent = new TransformNode(id, scene);

  const body = CreateBox(`${id}_body`, { width: 0.075, height: 0.009, depth: 0.155 }, scene);
  body.position.y = 0.0045;
  body.material = matteMaterial(`${id}_bodyMat`, "#15181C", scene);
  body.parent = parent;

  // The screen is a slightly smaller dark-blue rectangle on top that glows a little.
  const screen = CreateBox(`${id}_screen`, { width: 0.067, height: 0.001, depth: 0.143 }, scene);
  screen.position.y = 0.0095;
  const screenMaterial = matteMaterial(`${id}_screenMat`, "#1F2C3D", scene);
  screenMaterial.emissiveColor = Color3.FromHexString("#22344A");
  screen.material = screenMaterial;
  screen.parent = parent;

  return parent;
}

/**
 * A picture in a thin dark frame, centred on the origin and facing -z
 * (so with no rotation it suits the north wall, where the player looks towards +z).
 * If the image cannot be loaded, a labelled placeholder colour is shown instead.
 */
export function createPoster(
  id: string,
  size: [number, number],
  imageUrl: string | undefined,
  scene: Scene,
): TransformNode {
  const [width, height] = size;
  const parent = new TransformNode(id, scene);

  const frame = CreateBox(
    `${id}_frame`,
    { width: width + 0.06, height: height + 0.06, depth: 0.02 },
    scene,
  );
  frame.material = matteMaterial(`${id}_frameMat`, "#1A2129", scene);
  frame.parent = parent;

  const picture = CreatePlane(`${id}_picture`, { width, height }, scene);
  picture.position.z = -0.011; // just in front of the frame
  const material = new StandardMaterial(`${id}_pictureMat`, scene);
  material.specularColor = Color3.Black();
  // Light the poster a little by itself so it stays readable in a dim office.
  material.emissiveColor = new Color3(0.55, 0.55, 0.55);

  const useFallback = (): void => {
    console.warn(`[SAERG] Poster image for "${id}" is missing. Showing a placeholder.`);
    material.diffuseTexture = labelTexture(`${id}_fallbackTex`, "997 POSTER", "#8A4B2A", scene);
  };
  if (imageUrl) {
    material.diffuseTexture = new Texture(
      imageUrl,
      scene,
      false,
      true,
      undefined,
      undefined,
      useFallback,
    );
  } else {
    useFallback();
  }
  picture.material = material;
  picture.parent = parent;

  return parent;
}

/** A thin amber disc lying on the floor, centred on the origin. */
export function createMarker(id: string, scene: Scene): TransformNode {
  const parent = new TransformNode(id, scene);
  const disc = CreateCylinder(`${id}_disc`, { diameter: 0.28, height: 0.006 }, scene);
  const material = matteMaterial(`${id}_mat`, "#F2A93B", scene);
  material.emissiveColor = Color3.FromHexString("#7A5520"); // visible in red lockdown light
  disc.material = material;
  disc.parent = parent;
  return parent;
}

/**
 * A wall board centred on the origin and facing -z, like the poster:
 *  - "whiteboard": white surface with handwritten-style notes (the `lines` from assets.json)
 *  - "noticeboard": cork surface with pinned sheets of paper
 *  - "picture": a framed abstract print (`variant` 1, 2 or 3 picks the design)
 *  - "sign": a dark sign with white lettering (the `lines` from assets.json)
 * Decoration only, so the picture is drawn once on a canvas texture.
 */
export type BoardStyle = "whiteboard" | "noticeboard" | "picture" | "sign";

/** Frame colour of each board style. */
const BOARD_FRAME_COLORS: Record<BoardStyle, string> = {
  whiteboard: "#A9B0B6", // aluminium
  noticeboard: "#7A5A3A", // wood
  picture: "#1E2226", // black picture frame
  sign: "#2C3640",
};
export function createBoard(
  id: string,
  style: BoardStyle,
  size: [number, number],
  lines: string[],
  scene: Scene,
  variant = 1,
): TransformNode {
  const [width, height] = size;
  const parent = new TransformNode(id, scene);

  // The frame: a thin box just behind the surface.
  const frame = CreateBox(
    `${id}_frame`,
    { width: width + 0.05, height: height + 0.05, depth: 0.025 },
    scene,
  );
  frame.material = matteMaterial(`${id}_frameMat`, BOARD_FRAME_COLORS[style], scene);
  frame.parent = parent;

  // Draw the surface. The canvas keeps the board's proportions.
  const pixelsPerMetre = 512;
  const texture = new DynamicTexture(
    `${id}_tex`,
    { width: Math.round(width * pixelsPerMetre), height: Math.round(height * pixelsPerMetre) },
    scene,
    true,
  );
  const context = texture.getContext() as CanvasRenderingContext2D;
  const w = width * pixelsPerMetre;
  const h = height * pixelsPerMetre;
  if (style === "whiteboard") {
    context.fillStyle = "#F4F6F7";
    context.fillRect(0, 0, w, h);
    // Marker notes: the first line is a heading in blue, the rest in black and red.
    const lineHeight = h / (lines.length + 1.5);
    lines.forEach((line, index) => {
      context.fillStyle = index === 0 ? "#1F4FA3" : index % 3 === 0 ? "#B3261E" : "#1E2226";
      const fontSize = Math.round(lineHeight * (index === 0 ? 0.7 : 0.55));
      context.font = `${fontSize}px 'Comic Sans MS', 'Segoe Print', cursive`;
      context.fillText(line, w * 0.05, lineHeight * (index + 1.1));
    });
  } else if (style === "picture") {
    drawAbstractPrint(context, w, h, variant);
  } else if (style === "sign") {
    context.fillStyle = "#1A2129";
    context.fillRect(0, 0, w, h);
    context.fillStyle = "#FFFFFF";
    context.textAlign = "center";
    context.textBaseline = "middle";
    const lineHeight = h / Math.max(lines.length, 1);
    lines.forEach((line, index) => {
      // The first line is the big title, the others are smaller.
      const fontSize = Math.round(lineHeight * (index === 0 ? 0.62 : 0.42));
      context.font = `bold ${fontSize}px 'Space Grotesk', Arial, sans-serif`;
      context.fillText(line, w / 2, lineHeight * (index + 0.5));
    });
  } else {
    context.fillStyle = "#B98A57"; // cork
    context.fillRect(0, 0, w, h);
    // A few sheets of paper at fixed spots, each with grey "text" bars and a red pin.
    const sheets: [number, number, number, number, string][] = [
      [0.05, 0.08, 0.26, 0.38, "#FFFFFF"],
      [0.36, 0.06, 0.22, 0.3, "#FFF4A8"],
      [0.64, 0.1, 0.3, 0.36, "#FFFFFF"],
      [0.08, 0.55, 0.3, 0.36, "#CDE8F6"],
      [0.44, 0.48, 0.24, 0.42, "#FFFFFF"],
      [0.74, 0.56, 0.2, 0.3, "#FAD4D4"],
    ];
    for (const [x, y, sw, sh, color] of sheets) {
      context.fillStyle = color;
      context.fillRect(x * w, y * h, sw * w, sh * h);
      context.fillStyle = "#9AA0A6";
      for (let bar = 0; bar < 5; bar += 1) {
        const barWidth = sw * w * (bar === 0 ? 0.6 : 0.8);
        context.fillRect((x + 0.03) * w, (y + 0.08 + bar * 0.06) * h, barWidth, h * 0.015);
      }
      context.fillStyle = "#C0392B";
      context.beginPath();
      context.arc((x + sw / 2) * w, (y + 0.02) * h, h * 0.018, 0, Math.PI * 2);
      context.fill();
    }
  }
  texture.update();

  const surface = CreatePlane(`${id}_surface`, { width, height }, scene);
  surface.position.z = -0.014; // just in front of the frame
  const material = new StandardMaterial(`${id}_surfaceMat`, scene);
  material.diffuseTexture = texture;
  material.specularColor = Color3.Black();
  material.emissiveColor = new Color3(0.35, 0.35, 0.35); // readable in the dim lockdown light
  surface.material = material;
  surface.parent = parent;

  return parent;
}

/** Three simple abstract designs for framed prints: flat shapes on a pale background. */
function drawAbstractPrint(
  context: CanvasRenderingContext2D,
  w: number,
  h: number,
  variant: number,
): void {
  // A white mount around the print, like a real framed picture.
  context.fillStyle = "#F2F0EA";
  context.fillRect(0, 0, w, h);
  const x0 = w * 0.1;
  const y0 = h * 0.1;
  const pw = w * 0.8;
  const ph = h * 0.8;
  if (variant === 2) {
    // Hills under a sun.
    context.fillStyle = "#D9E4E8";
    context.fillRect(x0, y0, pw, ph);
    context.fillStyle = "#F2A93B";
    context.beginPath();
    context.arc(x0 + pw * 0.7, y0 + ph * 0.32, ph * 0.13, 0, Math.PI * 2);
    context.fill();
    const hills: [string, number, number][] = [
      ["#6F9A86", 0.15, 0.62],
      ["#3F6E63", 0.65, 0.72],
    ];
    for (const [color, centre, top] of hills) {
      context.fillStyle = color;
      context.beginPath();
      context.ellipse(x0 + pw * centre, y0 + ph, pw * 0.55, ph * (1 - top), 0, Math.PI, 0);
      context.fill();
    }
  } else if (variant === 3) {
    // Overlapping circles.
    context.fillStyle = "#1A2129";
    context.fillRect(x0, y0, pw, ph);
    const circles: [string, number, number, number][] = [
      ["#F0645A", 0.35, 0.4, 0.26],
      ["#4CC38A", 0.62, 0.55, 0.22],
      ["#E8ECEF", 0.45, 0.7, 0.12],
    ];
    for (const [color, cx, cy, r] of circles) {
      context.fillStyle = color;
      context.beginPath();
      context.arc(x0 + pw * cx, y0 + ph * cy, Math.min(pw, ph) * r, 0, Math.PI * 2);
      context.fill();
    }
  } else {
    // Colour blocks.
    const blocks: [string, number, number, number, number][] = [
      ["#2F6F8F", 0, 0, 0.6, 0.55],
      ["#F2A93B", 0.6, 0, 0.4, 0.3],
      ["#E8ECEF", 0.6, 0.3, 0.4, 0.25],
      ["#9AA6B2", 0, 0.55, 0.35, 0.45],
      ["#C9742B", 0.35, 0.55, 0.65, 0.45],
    ];
    for (const [color, bx, by, bw, bh] of blocks) {
      context.fillStyle = color;
      context.fillRect(x0 + pw * bx, y0 + ph * by, pw * bw, ph * bh);
    }
  }
}

/**
 * A wall-mounted fire extinguisher: red body, black top and hose, on a small
 * wall bracket. Its base is on the origin and its back is towards +z, so with
 * no rotation it hangs on the north wall.
 */
export function createExtinguisher(id: string, scene: Scene): TransformNode {
  const parent = new TransformNode(id, scene);
  const red = matteMaterial(`${id}_redMat`, "#B3261E", scene);
  const black = matteMaterial(`${id}_blackMat`, "#1E2226", scene);

  const body = CreateCylinder(
    `${id}_body`,
    { diameter: 0.16, height: 0.5, tessellation: 16 },
    scene,
  );
  body.position.set(0, 0.25, -0.1);
  body.material = red;
  body.parent = parent;

  const top = CreateCylinder(`${id}_top`, { diameter: 0.06, height: 0.08 }, scene);
  top.position.set(0, 0.54, -0.1);
  top.material = black;
  top.parent = parent;

  const handle = CreateBox(`${id}_handle`, { width: 0.03, height: 0.02, depth: 0.14 }, scene);
  handle.position.set(0, 0.59, -0.12);
  handle.material = black;
  handle.parent = parent;

  const hose = CreateCylinder(`${id}_hose`, { diameter: 0.025, height: 0.34 }, scene);
  hose.position.set(0.09, 0.4, -0.15);
  hose.material = black;
  hose.parent = parent;

  const bracket = CreateBox(`${id}_bracket`, { width: 0.12, height: 0.06, depth: 0.03 }, scene);
  bracket.position.set(0, 0.4, -0.015);
  bracket.material = black;
  bracket.parent = parent;

  return parent;
}

/**
 * A wall-mounted split air conditioner (about 0.9 m wide): a white body, a darker
 * air-outlet slot with louvres along the bottom, and a small green status light.
 * Its centre is on the origin and its back is towards +z, so with no rotation it
 * hangs on the north wall; turn it like the poster for the other walls.
 */
export function createAirConditioner(id: string, scene: Scene): TransformNode {
  const parent = new TransformNode(id, scene);
  const white = matteMaterial(`${id}_whiteMat`, "#E9ECEE", scene);
  const grey = matteMaterial(`${id}_greyMat`, "#B9C0C6", scene);
  const dark = matteMaterial(`${id}_darkMat`, "#3A4650", scene);

  const width = 0.9;
  const body = CreateBox(`${id}_body`, { width, height: 0.29, depth: 0.2 }, scene);
  body.position.z = -0.1;
  body.material = white;
  body.parent = parent;

  // A slightly raised front panel, like the hinged cover of a real unit.
  const front = CreateBox(
    `${id}_front`,
    { width: width - 0.04, height: 0.17, depth: 0.012 },
    scene,
  );
  front.position.set(0, 0.04, -0.205);
  front.material = white;
  front.parent = parent;

  // Air outlet along the bottom, with three louvres.
  const outlet = CreateBox(
    `${id}_outlet`,
    { width: width - 0.1, height: 0.05, depth: 0.012 },
    scene,
  );
  outlet.position.set(0, -0.1, -0.203);
  outlet.material = dark;
  outlet.parent = parent;
  for (let louvre = 0; louvre < 3; louvre += 1) {
    const slat = CreateBox(
      `${id}_louvre${louvre}`,
      { width: width - 0.12, height: 0.008, depth: 0.03 },
      scene,
    );
    slat.position.set(0, -0.115 + louvre * 0.015, -0.21);
    slat.rotation.x = 0.5; // tilted down, blowing air into the room
    slat.material = grey;
    slat.parent = parent;
  }

  // Small green status light in the corner.
  const light = CreateBox(`${id}_light`, { width: 0.02, height: 0.008, depth: 0.004 }, scene);
  light.position.set(width / 2 - 0.08, -0.04, -0.213);
  const lightMaterial = matteMaterial(`${id}_lightMat`, "#4CC38A", scene);
  lightMaterial.emissiveColor = Color3.FromHexString("#4CC38A");
  light.material = lightMaterial;
  light.parent = parent;

  return parent;
}

/**
 * A closed-looking laptop opened at about 105°, standing on the origin, with the
 * screen at the back (+z) facing the user at -z. About 32 × 22 cm.
 */
export function createLaptop(id: string, scene: Scene): TransformNode {
  const parent = new TransformNode(id, scene);
  const shell = matteMaterial(`${id}_shellMat`, "#3A4048", scene);

  const base = CreateBox(`${id}_base`, { width: 0.32, height: 0.016, depth: 0.22 }, scene);
  base.position.y = 0.008;
  base.material = shell;
  base.parent = parent;

  // The keyboard area: a darker inset on top of the base.
  const keys = CreateBox(`${id}_keys`, { width: 0.28, height: 0.001, depth: 0.1 }, scene);
  keys.position.set(0, 0.0165, 0.03);
  keys.material = matteMaterial(`${id}_keysMat`, "#1C2026", scene);
  keys.parent = parent;

  // The lid hinges at the back edge and leans back a little.
  const hinge = new TransformNode(`${id}_hinge`, scene);
  hinge.position.set(0, 0.016, 0.11);
  hinge.rotation.x = -0.26; // about 15° past upright
  hinge.parent = parent;

  const lid = CreateBox(`${id}_lid`, { width: 0.32, height: 0.21, depth: 0.008 }, scene);
  lid.position.set(0, 0.105, 0);
  lid.material = shell;
  lid.parent = hinge;

  const screen = CreatePlane(`${id}_screen`, { width: 0.29, height: 0.18 }, scene);
  screen.position.set(0, 0.105, -0.0045);
  const screenMaterial = matteMaterial(`${id}_screenMat`, "#1F2C3D", scene);
  screenMaterial.emissiveColor = Color3.FromHexString("#2A4466");
  screen.material = screenMaterial;
  screen.parent = hinge;

  return parent;
}

/**
 * A plain box standing on the origin: used for the pantry's missing wall and ceiling.
 * With no colour it is invisible: an "invisible wall" that only stops the player
 * (set "collide": true for that).
 */
export function createPanel(
  id: string,
  size: [number, number, number],
  hexColor: string | undefined,
  scene: Scene,
): TransformNode {
  const [width, height, depth] = size;
  const parent = new TransformNode(id, scene);
  const box = CreateBox(`${id}_box`, { width, height, depth }, scene);
  box.position.y = height / 2;
  box.parent = parent;
  if (hexColor) {
    box.material = matteMaterial(`${id}_mat`, hexColor, scene);
  } else {
    box.isVisible = false;
    box.isPickable = false;
  }
  return parent;
}
