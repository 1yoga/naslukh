import { useEffect, useState } from "react"
import { readJsonFile, writeJsonFile } from "./jsonFile"

/**
 * Локальное состояние, связанное с сервером и подсказками:
 * анонимный id установки, скрытые баннеры, показанные уведомления и т.п.
 * Хранится в naslukh-client-state.json рядом с настройками.
 */
export interface ClientState {
  installId: string
  offlineHintDismissed: boolean
  /** id баннера → когда и какую ревизию скрыли. */
  hiddenBanners: Record<string, { at: number; rev: number }>
  /** id серверных уведомлений, которые уже показаны или запланированы. */
  handledNotificationIds: string[]
  /** Уже спрашивали разрешение на уведомления. */
  notificationsAsked: boolean
  /** Последний токен пушей и отправлен ли он на сервер. */
  pushToken?: { token: string; provider: string; sentAt?: number }
  proCtaTaps: number
}

const FILE = "naslukh-client-state.json"

function newInstallId(): string {
  const rnd = () => Math.random().toString(36).slice(2, 10)
  return `${Date.now().toString(36)}-${rnd()}${rnd()}`
}

function fresh(): ClientState {
  return {
    installId: newInstallId(),
    offlineHintDismissed: false,
    hiddenBanners: {},
    handledNotificationIds: [],
    notificationsAsked: false,
    proCtaTaps: 0,
  }
}

let state: ClientState | null = null
let loading: Promise<ClientState> | null = null
const listeners = new Set<(s: ClientState) => void>()

export function getClientState(): Promise<ClientState> {
  if (state) return Promise.resolve(state)
  if (!loading) {
    loading = readJsonFile(FILE).then((raw) => {
      const base = fresh()
      const o = raw && typeof raw === "object" ? (raw as Partial<ClientState>) : {}
      state = {
        ...base,
        ...o,
        installId: typeof o.installId === "string" && o.installId ? o.installId : base.installId,
        hiddenBanners: o.hiddenBanners && typeof o.hiddenBanners === "object" ? o.hiddenBanners : {},
        handledNotificationIds: Array.isArray(o.handledNotificationIds)
          ? o.handledNotificationIds.slice(-200)
          : [],
      }
      if (!raw) void writeJsonFile(FILE, state)
      return state
    })
  }
  return loading
}

export async function updateClientState(patch: (s: ClientState) => ClientState): Promise<ClientState> {
  const next = patch(await getClientState())
  state = next
  listeners.forEach((l) => l(next))
  await writeJsonFile(FILE, next)
  return next
}

/** null — состояние ещё читается с диска. */
export function useClientState(): ClientState | null {
  const [s, setS] = useState<ClientState | null>(state)
  useEffect(() => {
    listeners.add(setS)
    void getClientState().then(setS)
    return () => {
      listeners.delete(setS)
    }
  }, [])
  return s
}
