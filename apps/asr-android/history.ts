import {
  copyAsync,
  deleteAsync,
  documentDirectory,
  getInfoAsync,
  makeDirectoryAsync,
  readAsStringAsync,
  writeAsStringAsync,
} from "expo-file-system/legacy"

export interface HistoryEntry {
  id: string
  createdAt: number
  source: "mic" | "file"
  durationMs?: number
  /** Пустая строка — аудио есть, расшифровки нет. */
  text: string
  /** Копия аудио в постоянной папке приложения. */
  audioUri?: string
}

const MAX_ENTRIES = 500

function historyUri(): string {
  return `${documentDirectory}naslukh-history.json`
}

function audioDir(): string {
  return `${documentDirectory}history-audio/`
}

export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    const info = await getInfoAsync(historyUri())
    if (!info.exists) return []
    const parsed = JSON.parse(await readAsStringAsync(historyUri())) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (e): e is HistoryEntry =>
        !!e && typeof e.id === "string" && typeof e.text === "string" && typeof e.createdAt === "number",
    )
  } catch {
    return []
  }
}

export async function saveHistory(entries: HistoryEntry[]): Promise<void> {
  await writeAsStringAsync(historyUri(), JSON.stringify(entries.slice(0, MAX_ENTRIES)))
}

/** Обрезает историю до лимита и удаляет аудио выпавших записей. */
export function trimHistory(entries: HistoryEntry[]): HistoryEntry[] {
  if (entries.length <= MAX_ENTRIES) return entries
  entries.slice(MAX_ENTRIES).forEach((e) => void deleteHistoryAudio(e))
  return entries.slice(0, MAX_ENTRIES)
}

export function newEntryId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function newEntry(
  text: string,
  source: HistoryEntry["source"],
  durationMs?: number,
  audioUri?: string,
  id = newEntryId(),
): HistoryEntry {
  return { id, createdAt: Date.now(), source, durationMs, text, audioUri }
}

function normalizeUri(uri: string): string {
  return uri.startsWith("/") ? `file://${uri}` : uri
}

function extensionOf(uri: string): string {
  const clean = uri.split(/[?#]/)[0] ?? ""
  const m = /\.([a-z0-9]{2,5})$/i.exec(clean)
  return m ? `.${m[1].toLowerCase()}` : ".m4a"
}

/**
 * Копирует аудио в постоянную папку истории: исходники лежат в кеше
 * и перезаписываются следующей записью. Ошибка — запись будет без звука.
 */
export async function persistHistoryAudio(srcUri: string, id: string): Promise<string | undefined> {
  try {
    const dir = audioDir()
    if (!(await getInfoAsync(dir)).exists) await makeDirectoryAsync(dir, { intermediates: true })
    const to = `${dir}${id}${extensionOf(srcUri)}`
    await copyAsync({ from: normalizeUri(srcUri), to })
    return to
  } catch (e) {
    console.warn("[naslukh] аудио не сохранено в историю", e)
    return undefined
  }
}

export async function deleteHistoryAudio(entry: HistoryEntry): Promise<void> {
  if (!entry.audioUri) return
  try {
    await deleteAsync(entry.audioUri, { idempotent: true })
  } catch {
    // файл уже удалён — не важно
  }
}

export async function deleteAllHistoryAudio(): Promise<void> {
  try {
    await deleteAsync(audioDir(), { idempotent: true })
  } catch {
    // нечего удалять
  }
}

export function formatWhen(ts: number): string {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}
