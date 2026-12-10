import { createHash } from "node:crypto"
import {
  createReadStream,
  existsSync,
  mkdtempSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { execFileSync } from "node:child_process"
import { join } from "node:path"
import {
  GIGAAM_DIR,
  GIGAAM_DIR_NAME,
  MODEL_DIR,
  MODELS_ZIP,
  MODELS_ZIP_SHA256,
  MODELS_ZIP_URL,
  ensureCacheDirs,
  gigaamFiles,
} from "./paths.ts"

/** SHA-256 энкодера GigaAM v4 e2e RNN-T int8 (scripts/export-gigaam-v4-sherpa.py). */
const ENCODER_SHA256 =
  "2bc60e58ae299f4cff0939ccc5ab5c6d5cb0b17f233f0f8df3e8d7b75b561862"

async function download(url: string, path: string): Promise<void> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Не удалось скачать ${url}: ${response.status}`)
  writeFileSync(path, Buffer.from(await response.arrayBuffer()))
}

function sha256File(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256")
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")))
  })
}

/** Распаковка zip: bsdtar (Windows, macOS) понимает zip, на Linux — unzip. */
function extractZip(zip: string, dest: string): void {
  try {
    execFileSync("tar", ["-xf", zip, "-C", dest], { stdio: "inherit" })
  } catch {
    execFileSync("unzip", ["-q", "-o", zip, "-d", dest], { stdio: "inherit" })
  }
}

async function assertEncoder(path: string, when: string): Promise<void> {
  const digest = await sha256File(path)
  if (digest !== ENCODER_SHA256) {
    throw new Error(`SHA-256 энкодера GigaAM не совпал${when}: ${digest}`)
  }
}

export async function ensureGigaamModel(): Promise<string> {
  ensureCacheDirs()
  const files = gigaamFiles()
  if (existsSync(files.encoder) && existsSync(files.decoder) && existsSync(files.joiner) && existsSync(files.tokens)) {
    await assertEncoder(files.encoder, "")
    return GIGAAM_DIR
  }
  if (!existsSync(MODELS_ZIP) || statSync(MODELS_ZIP).size === 0) {
    await download(MODELS_ZIP_URL, MODELS_ZIP)
  }
  const zipDigest = await sha256File(MODELS_ZIP)
  if (zipDigest !== MODELS_ZIP_SHA256) {
    rmSync(MODELS_ZIP, { force: true })
    throw new Error(`SHA-256 архива моделей не совпал (D14): ${zipDigest}`)
  }
  const tmp = mkdtempSync(join(MODEL_DIR, "unpack-"))
  try {
    extractZip(MODELS_ZIP, tmp)
    rmSync(GIGAAM_DIR, { recursive: true, force: true })
    renameSync(join(tmp, "naslukh-models", GIGAAM_DIR_NAME), GIGAAM_DIR)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  await assertEncoder(files.encoder, " после распаковки")
  return GIGAAM_DIR
}
