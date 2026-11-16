/**
 * builtins.ts — small objects made from basic shapes in code:
 *
 *  - placeholder box: a coloured box with a text label, shown when a model is missing
 *  - phone: a simple low-poly smartphone (the phone's screen is an HTML overlay later,
 *    so the 3D object only needs to look like a phone lying on the desk)
 *  - poster: a flat picture in a thin frame for the 997 awareness poster
 *  - marker: a flat amber disc on the floor that marks a spot (where the USB drive was found)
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
