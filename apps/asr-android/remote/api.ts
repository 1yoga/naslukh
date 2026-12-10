import Constants from "expo-constants"
import { Platform } from "react-native"

/**
 * Адрес API. Зашивается в установленные приложения навсегда, поэтому
 * домен ДОЛЖЕН принадлежать вам. Сейчас это R2-бакет naslukh-models
 * (тот же, откуда качается модель): конфиг — статичный JSON-файл в корне.
 * Позже на этот же домен можно поставить Cloudflare Worker с настоящими ручками.
 * Нет файла — приложение молча работает на дефолтах.
 * Пустая строка полностью отключает сетевые запросы.
 */
export const API_BASE_URL = "https://models.1yoga.link"

/** Путь к конфигу. Для R2 — имя файла в корне бакета. */
export const CONFIG_PATH = "/naslukh-config.json"

const TIMEOUT_MS = 5000

export const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0"

export class ApiUnavailable extends Error {}

async function request(path: string, init?: RequestInit): Promise<Response> {
  if (!API_BASE_URL) throw new ApiUnavailable("API отключён")
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "X-App-Version": APP_VERSION,
        "X-Platform": Platform.OS,
        ...(init?.body ? { "Content-Type": "application/json" } : null),
        ...(init?.headers as Record<string, string> | undefined),
      },
    })
    if (!res.ok) throw new ApiUnavailable(`HTTP ${res.status}`)
    return res
  } catch (e) {
    throw e instanceof ApiUnavailable ? e : new ApiUnavailable(e instanceof Error ? e.message : String(e))
  } finally {
    clearTimeout(timer)
  }
}

/** Флаги и конфиг: кнопка PRO, текст оффера, баннеры, уведомления. Без идентификаторов пользователя. */
export async function fetchConfig(): Promise<unknown> {
  const q = `platform=${encodeURIComponent(Platform.OS)}&appVersion=${encodeURIComponent(APP_VERSION)}`
  const res = await request(`${CONFIG_PATH}?${q}`)
  return (await res.json()) as unknown
}

/** Регистрация токена серверных пушей. */
export async function registerPushToken(body: {
  installId: string
  token: string
  provider: string
}): Promise<void> {
  await request("/v1/push/register", {
    method: "POST",
    body: JSON.stringify({ ...body, platform: Platform.OS, appVersion: APP_VERSION }),
  })
}

/** Анонимное событие (например, нажатие «Хочу PRO»). Ошибки глотаются. */
export function sendEvent(installId: string, name: string, props?: Record<string, string | number | boolean>): void {
  request("/v1/events", {
    method: "POST",
    body: JSON.stringify({ installId, name, props: props ?? {}, at: Date.now(), appVersion: APP_VERSION }),
  }).catch(() => undefined)
}
