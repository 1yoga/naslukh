import {
  documentDirectory,
  getInfoAsync,
  readAsStringAsync,
  writeAsStringAsync,
} from "expo-file-system/legacy"

/** Путь к JSON-файлу в постоянной папке приложения. */
export function appFileUri(name: string): string {
  return `${documentDirectory}${name}`
}

/** Читает JSON; при любой ошибке (нет файла, битый JSON) возвращает null. */
export async function readJsonFile(name: string): Promise<unknown> {
  try {
    const uri = appFileUri(name)
    const info = await getInfoAsync(uri)
    if (!info.exists) return null
    return JSON.parse(await readAsStringAsync(uri)) as unknown
  } catch {
    return null
  }
}

export async function writeJsonFile(name: string, value: unknown): Promise<void> {
  try {
    await writeAsStringAsync(appFileUri(name), JSON.stringify(value))
  } catch (e) {
    console.warn(`[naslukh] не удалось сохранить ${name}`, e)
  }
}
