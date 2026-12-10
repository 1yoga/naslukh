import { Linking, Platform } from "react-native"
import * as Notifications from "expo-notifications"
import { registerPushToken } from "./api"
import { getClientState, updateClientState } from "./clientState"
import { safeLink, type RemoteNotification } from "./contract"

/**
 * Уведомления.
 *
 * Сейчас (сервера нет):
 *  - локальные уведомления средствами приложения (например, «Расшифровка готова»,
 *    если пользователь свернул приложение во время распознавания);
 *  - уведомления из серверного конфига (notifications[]) планируются локально —
 *    так можно «отправить пуш» без FCM, как только появится config.
 *
 * На будущее:
 *  - токен FCM берётся, если в сборке есть google-services.json, и уходит на
 *    POST /v1/push/register. Без Firebase-конфига getDevicePushTokenAsync падает —
 *    это ожидаемо и молча игнорируется.
 *  - серверный пуш может нести data.url — по нажатию откроем ссылку.
 */

const CHANNEL_ID = "default"
/** Серверные уведомления старше этого срока не показываем. */
const STALE_MS = 3 * 24 * 3_600_000

let configured = false

export function configureNotifications(): () => void {
  if (configured) return () => undefined
  configured = true

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  })

  if (Platform.OS === "android") {
    void Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: "Уведомления",
      importance: Notifications.AndroidImportance.DEFAULT,
    }).catch(() => undefined)
  }

  const sub = Notifications.addNotificationResponseReceivedListener((r) => {
    const url = safeLink(r.notification.request.content.data?.url)
    if (url) void Linking.openURL(url).catch(() => undefined)
  })
  return () => {
    sub.remove()
    configured = false
  }
}

async function isGranted(): Promise<boolean> {
  try {
    return (await Notifications.getPermissionsAsync()).granted
  } catch {
    return false
  }
}

/**
 * Разрешение на уведомления. Системный диалог показываем один раз и только
 * в осмысленный момент (ask=true), а не при первом запуске.
 */
export async function ensureNotificationPermission(ask: boolean): Promise<boolean> {
  if (await isGranted()) return true
  if (!ask) return false
  const s = await getClientState()
  if (s.notificationsAsked) return false
  await updateClientState((c) => ({ ...c, notificationsAsked: true }))
  try {
    const granted = (await Notifications.requestPermissionsAsync()).granted
    if (granted) void syncPushToken()
    return granted
  } catch {
    return false
  }
}

/** Мгновенное локальное уведомление. Без разрешения — ничего не делает. */
export async function notifyLocal(title: string, body: string, data?: Record<string, string>): Promise<void> {
  if (!(await isGranted())) return
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: data ?? {} },
      trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null,
    })
  } catch (e) {
    console.warn("[naslukh] локальное уведомление не показано", e)
  }
}

/** Планирует уведомления из серверного конфига; каждое id — один раз. */
export async function applyRemoteNotifications(items: RemoteNotification[]): Promise<void> {
  if (items.length === 0 || !(await isGranted())) return
  const { handledNotificationIds } = await getClientState()
  const handled = new Set(handledNotificationIds)
  const now = Date.now()
  const done: string[] = []

  for (const n of items) {
    if (handled.has(n.id)) continue
    done.push(n.id)
    if (n.showAt !== undefined && now - n.showAt > STALE_MS) continue
    const content = { title: n.title, body: n.body, data: n.url ? { url: n.url } : {} }
    try {
      if (n.showAt !== undefined && n.showAt > now) {
        await Notifications.scheduleNotificationAsync({
          content,
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: n.showAt,
            channelId: CHANNEL_ID,
          },
        })
      } else {
        await Notifications.scheduleNotificationAsync({
          content,
          trigger: Platform.OS === "android" ? { channelId: CHANNEL_ID } : null,
        })
      }
    } catch (e) {
      console.warn("[naslukh] уведомление из конфига не запланировано", n.id, e)
    }
  }

  if (done.length > 0) {
    await updateClientState((c) => ({
      ...c,
      handledNotificationIds: [...c.handledNotificationIds, ...done].slice(-200),
    }))
  }
}

/**
 * Получает токен серверных пушей и отправляет его на сервер, если ещё не отправлен.
 * Повторяется при каждом запуске: как только сервер появится, токены дойдут сами.
 */
export async function syncPushToken(): Promise<void> {
  if (!(await isGranted())) return
  let token: string
  let provider: string
  try {
    const t = await Notifications.getDevicePushTokenAsync()
    token = String(t.data)
    provider = t.type === "android" ? "fcm" : t.type
  } catch {
    return // Нет Firebase-конфига в сборке — серверные пуши пока недоступны.
  }

  const s = await getClientState()
  if (s.pushToken?.token === token && s.pushToken.sentAt) return
  await updateClientState((c) => ({ ...c, pushToken: { token, provider } }))
  try {
    await registerPushToken({ installId: s.installId, token, provider })
    await updateClientState((c) => ({ ...c, pushToken: { token, provider, sentAt: Date.now() } }))
  } catch {
    // Сервера ещё нет — попробуем при следующем запуске.
  }
}
