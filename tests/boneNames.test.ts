import { describe, expect, it } from "vitest";

import { normaliseBoneName } from "../src/world/boneNames";

describe("normaliseBoneName", () => {
  it("leaves a plain Ready Player Me bone name alone", () => {
    expect(normaliseBoneName("LeftForeArm")).toBe("LeftForeArm");
  });

  it("removes the number Sketchfab adds to the end", () => {
    expect(normaliseBoneName("LeftArm_27")).toBe("LeftArm");
    expect(normaliseBoneName("Spine2_53")).toBe("Spine2");
  });

  it("removes a mixamorig prefix", () => {
    expect(normaliseBoneName("mixamorig:Hips")).toBe("Hips");
    expect(normaliseBoneName("mixamorigHips")).toBe("Hips");
  });

  it("keeps digits that are part of the bone name", () => {
    expect(normaliseBoneName("LeftHandThumb1")).toBe("LeftHandThumb1");
    expect(normaliseBoneName("LeftHandThumb1_8")).toBe("LeftHandThumb1");
  });
});
