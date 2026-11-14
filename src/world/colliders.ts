/**
 * colliders.ts — invisible boxes that stop the player walking through things.
 *
 * Games rarely collide against the detailed, visible models. They use simple
 * invisible shapes instead, for two reasons that both apply here:
 *
 *  1. Speed: testing a few hundred boxes is far cheaper than tens of thousands
 *     of triangles.
 *  2. Reliability: detailed models have thin, uneven surfaces (the floor is not
 *     perfectly flat, for example) that can snag the player. Boxes cannot.
 *
 * For every mesh of every object marked `"collide": true` in assets.json we
 * create one invisible box the same size as the mesh's bounding box.
 */
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { Scene } from "@babylonjs/core/scene";

import { boundsOf, type PlacedObject } from "./OfficeBuilder";

/** Anything whose top is below this height is floor: the player walks on it, not into it. */
const FLOOR_HEIGHT = 0.1;
/** Anything whose underside is above this height is overhead (ceiling, lights). */
const HEAD_HEIGHT = 2.0;
/** Ignore small clutter such as mugs and papers; it cannot block a person. */
const MIN_OBSTACLE_SIZE = 0.25;

/** Creates the collision boxes and returns them (useful for debugging). */
export function createColliders(scene: Scene, objects: Iterable<PlacedObject>): Mesh[] {
  const colliders: Mesh[] = [];

  for (const object of objects) {
    // "partOf" and "aliasOf" entries share meshes with their owner, which already has boxes.
    if (!object.def.collide || object.def.partOf || object.def.aliasOf) {
      continue;
    }
    for (const mesh of object.meshes) {
      const { min, max } = boundsOf([mesh]);
      const size = max.subtract(min);
      const isFloor = max.y < FLOOR_HEIGHT;
      const isOverhead = min.y > HEAD_HEIGHT;
      const isClutter = Math.max(size.x, size.y, size.z) < MIN_OBSTACLE_SIZE;
      if (isFloor || isOverhead || isClutter) {
        continue;
      }

      const box = CreateBox(
        `${object.id}_collider${colliders.length}`,
        // A wall is a flat sheet with zero thickness, so give every side a minimum size.
        {
          width: Math.max(size.x, 0.05),
          height: Math.max(size.y, 0.05),
          depth: Math.max(size.z, 0.05),
        },
        scene,
      );
      box.position = min.add(max).scale(0.5);
      box.isVisible = false;
      box.isPickable = false; // the "look at" ray must ignore collision boxes
      box.checkCollisions = true;
      box.freezeWorldMatrix();
      colliders.push(box);
    }
  }
  return colliders;
}
