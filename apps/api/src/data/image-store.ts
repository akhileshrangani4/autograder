import { mkdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { S3Client } from "bun";
import { Config, Context, Effect, Layer, Option, Redacted } from "effect";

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

  /**
   * Keeps images in a Cloudflare R2 bucket, which the server and the worker can both reach.
   * Reads `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`.
   */
  static readonly layerR2 = Layer.effect(
    ImageStore,
    Effect.gen(function* () {
      const bucket = new S3Client({
        endpoint: yield* Config.String("R2_ENDPOINT"),
        bucket: yield* Config.String("R2_BUCKET"),
        accessKeyId: yield* Config.String("R2_ACCESS_KEY_ID"),
        secretAccessKey: Redacted.value(yield* Config.Redacted("R2_SECRET_ACCESS_KEY")),
      });
      return ImageStore.of({
        put: (key, bytes) => Effect.promise(() => bucket.write(key, bytes, { type: "image/png" })),
        get: (key) => Effect.promise(() => bucket.file(key).bytes()),
        remove: (key) => Effect.promise(() => bucket.delete(key)),
      });
    }),
  );

  /** The bucket when `R2_BUCKET` is set, as on the deployed app. Otherwise the local folder. */
  static readonly layer = Layer.unwrap(
    Effect.gen(function* () {
      const bucket = yield* Config.option(Config.String("R2_BUCKET"));
      if (Option.isSome(bucket)) return ImageStore.layerR2;
      return ImageStore.layerDisk;
    }),
  );
}
