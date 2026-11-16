/**
 * lighting.ts — the office lights.
 *
 * One soft "hemispheric" light (light coming from the whole ceiling, with a
 * dimmer bounce from the floor) is very cheap to draw and needs no shadows,
 * which keeps the game fast on laptops with integrated graphics.
 *
 * The same light is faded to a dim red for the lockdown and back to normal
 * when the lockdown is lifted. The red is kept moderate so that screens,
 * labels and faces stay readable.
 */
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Scene } from "@babylonjs/core/scene";

export interface OfficeLights {
  ceiling: HemisphericLight;
  /**
   * Fades between normal and lockdown lighting.
   * @param seconds how long the fade takes (0 = at once).
   */
  setLockdown(lockdown: boolean, seconds?: number): void;
}

/** One look of the office light. */
interface LightLook {
  intensity: number;
  diffuse: Color3;
  ground: Color3;
}

const NORMAL: LightLook = {
  intensity: 1.25,
  diffuse: Color3.FromHexString("#FFF6E8"), // slightly warm white from above
  ground: Color3.FromHexString("#7A8088"), // cooler light bounced off the floor
};

const LOCKDOWN: LightLook = {
  intensity: 1.0,
  diffuse: Color3.FromHexString("#FF8A7A"), // emergency red
  ground: Color3.FromHexString("#5A3038"),
};

export function createLighting(scene: Scene): OfficeLights {
  const ceiling = new HemisphericLight("ceilingLight", new Vector3(0, 1, 0), scene);
  ceiling.specular = new Color3(0.15, 0.15, 0.15); // keep shiny highlights subtle

  /** 0 = normal lighting, 1 = full lockdown lighting. */
  let amount = 0;
  let target = 0;
  /** Change of `amount` per second while fading. */
  let speed = 0;

  function apply(): void {
    ceiling.intensity = NORMAL.intensity + (LOCKDOWN.intensity - NORMAL.intensity) * amount;
    ceiling.diffuse = Color3.Lerp(NORMAL.diffuse, LOCKDOWN.diffuse, amount);
    ceiling.groundColor = Color3.Lerp(NORMAL.ground, LOCKDOWN.ground, amount);
  }
  apply();

  // Each frame, move a little towards the target look.
  scene.onBeforeRenderObservable.add(() => {
    if (amount === target) {
      return;
    }
    const step = speed * (scene.getEngine().getDeltaTime() / 1000);
    amount = amount < target ? Math.min(target, amount + step) : Math.max(target, amount - step);
    apply();
  });

  return {
    ceiling,
    setLockdown(lockdown: boolean, seconds = 1.5): void {
      target = lockdown ? 1 : 0;
      if (seconds <= 0) {
        amount = target;
        apply();
      } else {
        speed = 1 / seconds;
      }
    },
  };
}
