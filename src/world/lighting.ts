/**
 * lighting.ts — the office lights.
 *
 * One soft "hemispheric" light (light coming from the whole ceiling, with a
 * dimmer bounce from the floor) is very cheap to draw and needs no shadows,
 * which keeps the game fast on laptops with integrated graphics.
 *
 * Later milestones fade these colours to red for the lockdown.
 */
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

export interface OfficeLights {
  ceiling: HemisphericLight;
}

export function createLighting(scene: Scene): OfficeLights {
  const ceiling = new HemisphericLight("ceilingLight", new Vector3(0, 1, 0), scene);
  ceiling.intensity = 1.25;
  ceiling.diffuse = Color3.FromHexString("#FFF6E8"); // slightly warm white from above
  ceiling.groundColor = Color3.FromHexString("#7A8088"); // cooler light bounced off the floor
  ceiling.specular = new Color3(0.15, 0.15, 0.15); // keep shiny highlights subtle
  return { ceiling };
}
