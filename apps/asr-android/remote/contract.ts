/**
 * Контракт серверного конфига (GET /v1/config) и локальные значения по умолчанию.
 *
 * Пока сервера нет, приложение работает на DEFAULT_CONFIG:
 *  - кнопка «Перейти в PRO» скрыта, в шапке — название;
 *  - баннеров нет;
 *  - текст карточки PRO — локальный;
 *  - уведомлений с сервера нет (только локальные).
 *
 * Всё, что пришло по сети, проходит через sanitizeConfig: неизвестные поля
 * отбрасываются, кривые значения заменяются дефолтами. Ответ с непонятной
 * schemaVersion игнорируется целиком — остаётся последний удачный конфиг.
 * Полное описание: docs/remote-config.md.
 */

export const CONFIG_SCHEMA_VERSION = 1

export interface ProOffer {
  title: string
  subtitle?: string
  benefits: string[]
  /** Текст кнопки внизу модалки. */
  ctaText: string
  /** Куда вести по «Хочу PRO». Нет ссылки — показываем afterCtaText. */
  ctaUrl?: string
  /** Что показать после нажатия, если ссылки нет. */
  afterCtaText: string
}

export interface ProConfig {
  buttonVisible: boolean
  buttonText: string
  offer: ProOffer
}

export interface BannerLink {
  url: string
  label?: string
}

export interface Banner {
  id: string
  /** Поднимите rev — баннер снова покажется тем, кто его скрыл. */
  rev: number
  title?: string
  text: string
  /** Небольшая квадратная картинка, только https. */
  imageUrl?: string
  link?: BannerLink
  /** true — есть крестик; false — убрать можно только с сервера. */
  dismissible: boolean
  /**
   * Через сколько часов скрытый баннер вернётся.
   * undefined — берём banners.defaultReturnAfterHours; null — не возвращать.
   */
  returnAfterHours?: number | null
  /** Окно показа, unix-время в мс. */
  startsAt?: number
  endsAt?: number
}

export interface BannersConfig {
  defaultReturnAfterHours: number | null
  items: Banner[]
}

export interface RemoteNotification {
  id: string
  title: string
  body: string
  url?: string
  /** Когда показать (unix мс). Нет — показать при получении конфига. */
  showAt?: number
}

export interface RemoteConfig {
  schemaVersion: number
  /** Как часто перезапрашивать конфиг при возврате в приложение. */
  refreshIntervalMinutes: number
  pro: ProConfig
  banners: BannersConfig
  notifications: RemoteNotification[]
}

export const DEFAULT_PRO_OFFER: ProOffer = {
  title: "Наслух PRO",
  subtitle: "Для тех, кто много записывает",
  benefits: [
    "Экспорт расшифровок в DOCX и субтитры SRT",
    "Пакетная обработка нескольких файлов",
    "Разметка по говорящим",
    "Новые функции — раньше всех",
  ],
  ctaText: "Хочу PRO",
  afterCtaText: "Спасибо! PRO ещё готовится — сообщим, когда он появится.",
}

export const DEFAULT_CONFIG: RemoteConfig = {
  schemaVersion: CONFIG_SCHEMA_VERSION,
  refreshIntervalMinutes: 30,
  pro: {
    buttonVisible: false,
    buttonText: "Перейти в PRO",
    offer: DEFAULT_PRO_OFFER,
  },
  banners: {
    defaultReturnAfterHours: 72,
    items: [],
  },
  notifications: [],
}

// ───────────────────────── проверка ответа ─────────────────────────

const LINK_SCHEMES = ["https:", "http:", "tg:", "market:", "rustore:", "mailto:"]

type Obj = Record<string, unknown>

function obj(v: unknown): Obj | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null
}

function str(v: unknown, max = 2000): string | undefined {
  if (typeof v !== "string") return undefined
  const t = v.trim()
  return t ? t.slice(0, max) : undefined
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) ? v : undefined
}

function time(v: unknown): number | undefined {
  const n = num(v)
  if (n !== undefined) return n
  if (typeof v === "string") {
    const t = Date.parse(v)
    return Number.isFinite(t) ? t : undefined
  }
  return undefined
}

export function safeLink(v: unknown): string | undefined {
  const s = str(v, 1000)
  if (!s) return undefined
  const scheme = s.slice(0, s.indexOf(":") + 1).toLowerCase()
  return LINK_SCHEMES.includes(scheme) ? s : undefined
}

function safeImage(v: unknown): string | undefined {
  const s = str(v, 1000)
  return s && s.toLowerCase().startsWith("https://") ? s : undefined
}

function returnHours(v: unknown): number | null | undefined {
  if (v === null) return null
  const n = num(v)
  return n !== undefined && n >= 0 ? n : undefined
}

function sanitizeOffer(v: unknown): ProOffer {
  const o = obj(v)
  if (!o) return DEFAULT_PRO_OFFER
  const benefits = Array.isArray(o.benefits)
    ? o.benefits.map((b) => str(b, 300)).filter((b): b is string => !!b).slice(0, 12)
    : []
  return {
    title: str(o.title, 120) ?? DEFAULT_PRO_OFFER.title,
    subtitle: str(o.subtitle, 300),
    benefits: benefits.length > 0 ? benefits : DEFAULT_PRO_OFFER.benefits,
    ctaText: str(o.ctaText, 40) ?? DEFAULT_PRO_OFFER.ctaText,
    ctaUrl: safeLink(o.ctaUrl),
    afterCtaText: str(o.afterCtaText, 300) ?? DEFAULT_PRO_OFFER.afterCtaText,
  }
}

function sanitizeBanner(v: unknown): Banner | null {
  const o = obj(v)
  if (!o) return null
  const id = str(o.id, 100)
  const text = str(o.text, 500)
  if (!id || !text) return null
  const linkObj = obj(o.link)
  const url = safeLink(linkObj ? linkObj.url : o.link)
  return {
    id,
    rev: num(o.rev) ?? 1,
    title: str(o.title, 120),
    text,
    imageUrl: safeImage(o.imageUrl),
    link: url ? { url, label: str(linkObj?.label, 40) } : undefined,
    dismissible: o.dismissible !== false,
    returnAfterHours: returnHours(o.returnAfterHours),
    startsAt: time(o.startsAt),
    endsAt: time(o.endsAt),
  }
}

function sanitizeNotification(v: unknown): RemoteNotification | null {
  const o = obj(v)
  if (!o) return null
  const id = str(o.id, 100)
  const title = str(o.title, 120)
  const body = str(o.body, 500)
  if (!id || !title || !body) return null
  return { id, title, body, url: safeLink(o.url), showAt: time(o.showAt) }
}

/** null — ответ непригоден (другая схема или не объект). */
export function sanitizeConfig(raw: unknown): RemoteConfig | null {
  const o = obj(raw)
  if (!o || o.schemaVersion !== CONFIG_SCHEMA_VERSION) return null

  const pro = obj(o.pro)
  const banners = obj(o.banners)
  const bannerItems = Array.isArray(banners?.items) ? banners.items : []
  const notifItems = Array.isArray(o.notifications) ? o.notifications : []
  const defaultReturn = returnHours(banners?.defaultReturnAfterHours)

  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    refreshIntervalMinutes: Math.max(5, num(o.refreshIntervalMinutes) ?? DEFAULT_CONFIG.refreshIntervalMinutes),
    pro: {
      buttonVisible: pro?.buttonVisible === true,
      buttonText: str(pro?.buttonText, 30) ?? DEFAULT_CONFIG.pro.buttonText,
      offer: sanitizeOffer(pro?.offer),
    },
    banners: {
      defaultReturnAfterHours:
        defaultReturn === undefined ? DEFAULT_CONFIG.banners.defaultReturnAfterHours : defaultReturn,
      items: bannerItems.map(sanitizeBanner).filter((b): b is Banner => !!b).slice(0, 5),
    },
    notifications: notifItems
      .map(sanitizeNotification)
      .filter((n): n is RemoteNotification => !!n)
      .slice(0, 10),
  }
}
