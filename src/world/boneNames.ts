/**
 * boneNames.ts — makes skeleton bone names from different files comparable.
 *
 * Bone names differ slightly between files: Sketchfab adds a number
 * ("LeftArm_27") and some exporters add a "mixamorig:" prefix. Stripping both
 * lets an animation clip find the matching bone on an avatar.
 *
 * Pure logic (no Babylon.js), so it is unit-tested in tests/.
 */
export function normaliseBoneName(name: string): string {
  return name.replace(/^mixamorig:?/i, "").replace(/_\d+$/, "");
}
