import { useEffect, useRef, useState } from "react"
import { AppState } from "react-native"
import { fetchConfig } from "./api"
import { DEFAULT_CONFIG, sanitizeConfig, type Banner, type RemoteConfig } from "./contract"
import type { ClientState } from "./clientState"
import { readJsonFile, writeJsonFile } from "./jsonFile"

const CACHE_FILE = "naslukh-remote-config.json"

type Cached = { fetchedAt: number; config: RemoteConfig }

async function loadCache(): Promise<Cached | null> {
  const raw = await readJsonFile(CACHE_FILE)
  if (!raw || typeof raw !== "object") return null
  const c = raw as Partial<Cached>
  const config = sanitizeConfig(c.config)
  return config && typeof c.fetchedAt === "number" ? { fetchedAt: c.fetchedAt, config } : null
}

/**
 * Конфиг с сервера. Порядок: дефолты → кеш с диска → свежий ответ.
 * Недоступность сервера пользователю не видна: остаётся последнее удачное значение.
 */
export function useRemoteConfig(onUpdate?: (c: RemoteConfig) => void): RemoteConfig {
  const [config, setConfig] = useState<RemoteConfig>(DEFAULT_CONFIG)
  const lastFetchRef = useRef(0)
  const inFlightRef = useRef(false)
  const intervalRef = useRef(DEFAULT_CONFIG.refreshIntervalMinutes)
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate

  useEffect(() => {
    let alive = true

    const apply = (c: RemoteConfig) => {
      if (!alive) return
      intervalRef.current = c.refreshIntervalMinutes
      setConfig(c)
      onUpdateRef.current?.(c)
    }

    const refresh = async () => {
      if (inFlightRef.current) return
      inFlightRef.current = true
      lastFetchRef.current = Date.now()
      try {
        const fresh = sanitizeConfig(await fetchConfig())
        if (!fresh) return
        apply(fresh)
        await writeJsonFile(CACHE_FILE, { fetchedAt: Date.now(), config: fresh } satisfies Cached)
      } catch {
        // Сервера нет или нет сети — работаем на кеше/дефолтах.
      } finally {
        inFlightRef.current = false
      }
    }

    void loadCache().then((c) => {
      if (c) apply(c.config)
      void refresh()
    })

    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") return
      if (Date.now() - lastFetchRef.current >= intervalRef.current * 60_000) void refresh()
    })
    return () => {
      alive = false
      sub.remove()
    }
  }, [])

  return config
}

/** Какие баннеры показать сейчас с учётом скрытых и окна показа. */
export function visibleBanners(config: RemoteConfig, client: ClientState | null, now = Date.now()): Banner[] {
  if (!client) return []
  return config.banners.items.filter((b) => {
    if (b.startsAt !== undefined && now < b.startsAt) return false
    if (b.endsAt !== undefined && now > b.endsAt) return false
    if (!b.dismissible) return true
    const hidden = client.hiddenBanners[b.id]
    if (!hidden) return true
    if (b.rev > hidden.rev) return true
    const hours = b.returnAfterHours === undefined ? config.banners.defaultReturnAfterHours : b.returnAfterHours
    if (hours === null) return false
    return now - hidden.at >= hours * 3_600_000
  })
}
