import { describe, expect, it } from "vitest";

import assetsJson from "../src/data/assets.json";
import type { AssetsFile } from "../src/world/assetTypes";

// These tests protect src/data/assets.json: a typo in a file name or ID is
// caught here instead of showing up as a pink placeholder box in the game.
const assets = assetsJson as unknown as AssetsFile;

// Every file under public/assets, found by Vite at test time (nothing is loaded).
// Keys look like "../public/assets/models/usb_stick.glb".
const filesOnDisk = new Set(Object.keys(import.meta.glob("../public/assets/**/*")));

/** True if a file from assets.json really exists in public/. */
function existsInPublic(folder: string, file: string): boolean {
  return filesOnDisk.has(`../public/${folder}${file}`);
}

/** Logical IDs from CLAUDE.md Section 4. */
const REQUIRED_IDS = [
  "office",
  "playerDesk",
  "chair",
  "laptop",
  "smartphone",
  "monitor",
  "printer",
  "usbDrive",
  "secureDoor",
  "badgeReader",
  "wallPhone",
  "itDropBox",
  "exitDoor",
  "exitKeypad",
  "lockdownLight",
  "posterFrame",
  "npcAina",
  "npcCourier",
  "npcDaniel",
];

describe("assets.json", () => {
  const objectIds = assets.objects.map((object) => object.id);
  const npcIds = assets.npcs.map((npc) => npc.id);

  it("defines every logical ID from the spec", () => {
    for (const id of REQUIRED_IDS) {
      expect([...objectIds, ...npcIds], `missing "${id}"`).toContain(id);
    }
  });

  it("uses each ID only once", () => {
    const all = [...objectIds, ...npcIds];
    expect(new Set(all).size).toBe(all.length);
  });

  it("points every model at a file that exists", () => {
    for (const [key, file] of Object.entries(assets.models)) {
      expect(existsInPublic(assets.paths.models, file), `model "${key}" → ${file}`).toBe(true);
    }
  });

  it("points every texture at a file that exists", () => {
    for (const [key, file] of Object.entries(assets.textures)) {
      expect(existsInPublic(assets.paths.textures, file), `texture "${key}" → ${file}`).toBe(true);
    }
  });

  it("only refers to models and textures that are in the tables", () => {
    for (const object of assets.objects) {
      if (object.model) {
        expect(assets.models, `${object.id}.model`).toHaveProperty(object.model);
      }
      if (object.texture) {
        expect(assets.textures, `${object.id}.texture`).toHaveProperty(object.texture);
      }
    }
    for (const npc of assets.npcs) {
      expect(assets.models, `${npc.id}.model`).toHaveProperty(npc.model);
      for (const animation of Object.values(npc.animations)) {
        expect(assets.models, `${npc.id} animation`).toHaveProperty(animation);
      }
      if (npc.carry) {
        expect(assets.models, `${npc.id}.carry`).toHaveProperty(npc.carry.model);
      }
    }
  });

  it("lists an object before the partOf / aliasOf entries that need it", () => {
    const seen = new Set<string>();
    for (const object of assets.objects) {
      const owner = object.partOf ?? object.aliasOf;
      if (owner) {
        expect(seen.has(owner), `"${object.id}" refers to "${owner}"`).toBe(true);
      }
      seen.add(object.id);
    }
  });

  it("gives every object exactly one source of geometry", () => {
    for (const object of assets.objects) {
      const sources = [
        object.model,
        object.partOf,
        object.aliasOf,
        object.builtin,
        object.placeholder,
      ].filter((source) => source !== undefined);
      expect(sources.length, object.id).toBe(1);
    }
  });

  it("uses valid regular expressions for node filters", () => {
    for (const object of assets.objects) {
      if (object.nodes) {
        expect(() => new RegExp(object.nodes as string), object.id).not.toThrow();
      }
    }
  });

  it("keeps every office object inside the 8 m office", () => {
    const office = [...assets.objects.filter((item) => item.area !== "pantry"), ...assets.npcs];
    for (const item of office) {
      const [x, , z] = item.position ?? [0, 0, 0];
      expect(Math.abs(x), `${item.id} x`).toBeLessThanOrEqual(4.1);
      expect(Math.abs(z), `${item.id} z`).toBeLessThanOrEqual(4.1);
    }
  });

  it("keeps every pantry object inside the 6 × 4.3 m pantry at x = 20", () => {
    const pantry = assets.objects.filter((item) => item.area === "pantry");
    expect(pantry.map((item) => item.id)).toEqual(
      expect.arrayContaining(["pantry", "pantryPhone", "pantryLaptop"]),
    );
    for (const item of pantry) {
      const [x, , z] = item.position ?? [0, 0, 0];
      expect(Math.abs(x - 20), `${item.id} x`).toBeLessThanOrEqual(3.05);
      expect(Math.abs(z), `${item.id} z`).toBeLessThanOrEqual(2.2);
    }
  });

  it("gives every scenario object and every day's code object an interact prompt", () => {
    const withPrompt = new Set(
      assets.objects.filter((item) => item.interact).map((item) => item.id),
    );
    for (const id of ["pantryPhone", "pantryLaptop", "exitKeypad", "pantryKeypad"]) {
      expect(withPrompt.has(id), id).toBe(true);
    }
  });
});
