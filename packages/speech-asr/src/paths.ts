import { mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = join(HERE, "..", "..", "..")
export const CACHE_DIR = join(REPO_ROOT, ".cache")
export const MODEL_DIR = join(CACHE_DIR, "models")
export const FIXTURE_DIR = join(CACHE_DIR, "fixtures")

export const GIGAAM_DIR_NAME =
  "sherpa-onnx-nemo-transducer-punct-giga-am-v4-ru-en-2026-12-10"
export const GIGAAM_DIR = join(MODEL_DIR, GIGAAM_DIR_NAME)
/** Свой хост (D16): тот же архив, что качает Android (`ModelStore.kt`). */
export const MODELS_ZIP = join(MODEL_DIR, "naslukh-models-0.2.0.zip")
export const MODELS_ZIP_URL = "https://models.1yoga.link/naslukh-models-0.2.0.zip"
export const MODELS_ZIP_SHA256 =
  "a9670042055468e2b10135959343405253020e794c6c3b1f02f32ca73fc84970"

export const GIGAAM_MODEL_ID = "gigaam-v4-e2e-rnnt-int8"
export { GIGAAM_FEATURE_DIM } from "../../speech-core/src/index.ts"

export function ensureCacheDirs(): void {
  mkdirSync(MODEL_DIR, { recursive: true })
  mkdirSync(FIXTURE_DIR, { recursive: true })
}

export function gigaamFiles(dir = GIGAAM_DIR) {
  return {
    encoder: join(dir, "encoder.int8.onnx"),
    decoder: join(dir, "decoder.onnx"),
    joiner: join(dir, "joiner.onnx"),
    tokens: join(dir, "tokens.txt"),
  }
}
