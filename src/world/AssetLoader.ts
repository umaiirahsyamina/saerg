/**
 * AssetLoader.ts — downloads every .glb model listed in assets.json.
 *
 * Each model is loaded ONCE into an "asset container" (a box of meshes that is
 * not in the scene yet). The office builder then makes as many copies as it
 * needs from that container, e.g. three cubicles from one desk file.
 *
 * A model that fails to load is recorded as missing instead of stopping the
 * game: the builder shows a labelled placeholder box for it (CLAUDE.md rule:
 * "Never block on a missing asset").
 */
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import type { Scene } from "@babylonjs/core/scene";
// Side-effect import: registers the .glb/.gltf file loader with Babylon.js.
import "@babylonjs/loaders/glTF";

import type { AssetsFile } from "./assetTypes";
import { LoadProgress } from "./LoadProgress";

/** Loaded models by their key in assets.json ("officeKit", "printer", ...). */
export type ModelLibrary = Map<string, AssetContainer>;

/** Builds the full URL of a file in public/, respecting the GitHub Pages sub-path. */
export function assetUrl(folder: string, file: string): string {
  // encodeURI keeps "/" but escapes spaces, so "997 poster.jpg" still works.
  return import.meta.env.BASE_URL + folder + encodeURI(file);
}

/**
 * Loads all models in parallel.
 * @param onProgress called with a value from 0 to 1 for the loading bar.
 */
export async function loadAllModels(
  scene: Scene,
  assets: AssetsFile,
  onProgress: (fraction: number) => void,
): Promise<ModelLibrary> {
  const library: ModelLibrary = new Map();
  const keys = Object.keys(assets.models);
  const progress = new LoadProgress(keys, onProgress);

  await Promise.all(
    keys.map(async (key) => {
      const url = assetUrl(assets.paths.models, assets.models[key]);
      try {
        const container = await LoadAssetContainerAsync(url, scene, {
          // Some files reuse one mesh many times as "instances" (e.g. every chair in
          // the office kit). Instances cannot be copied and edited one by one, so ask
          // the loader for ordinary meshes instead.
          pluginOptions: { gltf: { createInstances: false } },
          onProgress: (event) => {
            if (event.lengthComputable) {
              progress.report(key, event.loaded, event.total);
            }
          },
        });
        library.set(key, container);
      } catch (error) {
        console.warn(`[SAERG] Model "${key}" could not be loaded from ${url}.`, error);
      } finally {
        progress.finish(key);
      }
    }),
  );

  return library;
}
