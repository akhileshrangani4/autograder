import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { Config, Context, Effect, Layer } from "effect";

/** Where whiteboard images are kept. Keys are file-like names such as "<submission id>.png". */
export class ImageStore extends Context.Service<
  ImageStore,
  {
    readonly put: (key: string, bytes: Uint8Array) => Effect.Effect<void>;
    readonly get: (key: string) => Effect.Effect<Uint8Array>;
    readonly remove: (key: string) => Effect.Effect<void>;
  }
>()("autograder/ImageStore") {
  /** Keeps images in a local folder. Used for development and tests. */
  static readonly layerDisk = Layer.effect(
    ImageStore,
    Effect.gen(function* () {
      const folder = yield* Config.String("IMAGE_DIR").pipe(Config.withDefault(".data/images"));
      yield* Effect.promise(() => mkdir(folder, { recursive: true }));
      return ImageStore.of({
        put: (key, bytes) => Effect.promise(() => Bun.write(join(folder, key), bytes)),
        get: (key) => Effect.promise(() => Bun.file(join(folder, key)).bytes()),
        remove: (key) => Effect.promise(() => unlink(join(folder, key))),
      });
    }),
  );
}
