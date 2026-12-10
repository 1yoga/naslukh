import { useEffect, useState, type ReactNode } from "react"
import { Image, Keyboard, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native"
import type { Banner, ProOffer } from "../remote/contract"
import { Icon, type IconName } from "./icons"

export const C = {
  bg: "#EEF3F6",
  ink: "#12323A",
  sub: "#5B6E78",
  muted: "#7A8B96",
  card: "#F7FBFC",
  line: "#D7E3EA",
  chip: "#E1EBEF",
  brand: "#0F6B5C",
  brandSoft: "#E7F4F0",
  danger: "#B23B2F",
}

// ───────────────────────── шапка ─────────────────────────

export function IconButton({
  icon,
  onPress,
  label,
}: {
  icon: IconName
  onPress: () => void
  label: string
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.6 }]}
    >
      <Icon name={icon} size={24} color={C.brand} />
    </Pressable>
  )
}

/** Три колонки: слева и справа кнопки 44×44, по центру — заголовок или кнопка PRO. */
export function Header({ left, center, right }: { left?: ReactNode; center: ReactNode; right?: ReactNode }) {
  return (
    <View style={s.header}>
      <View style={s.headerSide}>{left}</View>
      <View style={s.headerCenter}>{center}</View>
      <View style={s.headerSide}>{right}</View>
    </View>
  )
}

export function HeaderTitle({ children }: { children: string }) {
  return (
    <Text style={s.headerTitle} numberOfLines={1}>
      {children}
    </Text>
  )
}

export function ProButton({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.proBtn, pressed && { opacity: 0.8 }]}
    >
      <Icon name="star" size={16} color="#FFD66B" />
      <Text style={s.proBtnText} numberOfLines={1}>
        {text}
      </Text>
    </Pressable>
  )
}

// ───────────────────────── карточки ─────────────────────────

export function OfflineHintCard({ onDismiss }: { onDismiss: () => void }) {
  return (
    <View style={s.hintCard}>
      <Pressable
        onPress={onDismiss}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Скрыть подсказку"
        style={s.hintClose}
      >
        <Icon name="close" size={18} color={C.sub} />
      </Pressable>
      <Text style={s.hintText}>
        Распознавание русской речи работает на вашем устройстве без ограничений и без использования интернета
      </Text>
    </View>
  )
}

function openLink(url: string) {
  void Linking.openURL(url).catch(() => undefined)
}

export function BannerCard({ banner, onDismiss }: { banner: Banner; onDismiss: () => void }) {
  const link = banner.link
  const body = (
    <>
      {banner.imageUrl ? <Image source={{ uri: banner.imageUrl }} style={s.bannerImg} resizeMode="cover" /> : null}
      <View style={{ flex: 1 }}>
        {banner.title ? <Text style={s.bannerTitle}>{banner.title}</Text> : null}
        <Text style={s.bannerText}>{banner.text}</Text>
        {link ? <Text style={s.bannerLink}>{link.label ?? "Подробнее"} →</Text> : null}
      </View>
      {banner.dismissible ? (
        <Pressable
          onPress={onDismiss}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Скрыть"
          style={s.bannerClose}
        >
          <Icon name="close" size={18} color={C.sub} />
        </Pressable>
      ) : null}
    </>
  )
  return link ? (
    <Pressable
      onPress={() => openLink(link.url)}
      style={({ pressed }) => [s.banner, pressed && { opacity: 0.85 }]}
    >
      {body}
    </Pressable>
  ) : (
    <View style={s.banner}>{body}</View>
  )
}

export function BannerList({ banners, onDismiss }: { banners: Banner[]; onDismiss: (b: Banner) => void }) {
  if (banners.length === 0) return null
  return (
    <View style={{ gap: 8, marginBottom: 10 }}>
      {banners.map((b) => (
        <BannerCard key={b.id} banner={b} onDismiss={() => onDismiss(b)} />
      ))}
    </View>
  )
}

// ───────────────────────── PRO ─────────────────────────

export function ProModal({
  visible,
  offer,
  onClose,
  onCta,
}: {
  visible: boolean
  offer: ProOffer
  onClose: () => void
  /** Возвращает true, если нужно показать «спасибо» (ссылки нет). */
  onCta: () => boolean
}) {
  const [thanks, setThanks] = useState(false)
  useEffect(() => {
    if (!visible) setThanks(false)
  }, [visible])

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.proCard} onPress={() => undefined}>
          <Pressable onPress={onClose} hitSlop={8} style={s.proClose} accessibilityLabel="Закрыть">
            <Icon name="close" size={22} color={C.sub} />
          </Pressable>
          <View style={s.proBadge}>
            <Icon name="star" size={28} color="#FFD66B" />
          </View>
          <Text style={s.proTitle}>{offer.title}</Text>
          {offer.subtitle ? <Text style={s.proSubtitle}>{offer.subtitle}</Text> : null}
          <ScrollView style={{ maxHeight: 320, alignSelf: "stretch" }} contentContainerStyle={{ gap: 12 }}>
            {offer.benefits.map((b, i) => (
              <View key={i} style={s.benefitRow}>
                <View style={s.benefitTick}>
                  <Icon name="check" size={16} color="#FFF" />
                </View>
                <Text style={s.benefitText}>{b}</Text>
              </View>
            ))}
          </ScrollView>
          {thanks ? (
            <Text style={s.proThanks}>{offer.afterCtaText}</Text>
          ) : (
            <Pressable
              style={({ pressed }) => [s.proCta, pressed && { opacity: 0.85 }]}
              onPress={() => {
                if (onCta()) setThanks(true)
              }}
            >
              <Text style={s.proCtaText}>{offer.ctaText}</Text>
            </Pressable>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  )
}

// ───────────────────────── история ─────────────────────────

export function snippet(text: string, max = 60): string {
  const t = text.replace(/\s+/g, " ").trim()
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t
}

export function PlayButton({
  playing,
  disabled,
  onPress,
}: {
  playing: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={playing ? "Пауза" : "Воспроизвести"}
      style={({ pressed }) => [s.playBtn, disabled && { backgroundColor: "#C3D2D8" }, pressed && { opacity: 0.8 }]}
    >
      <Icon name={playing ? "pause" : "play"} size={24} color="#FFF" />
    </Pressable>
  )
}

// ───────────────────────── настройки ─────────────────────────

export const FEEDBACK_TELEGRAM = "Jjango_05"

/** Политика конфиденциальности. Тот же адрес указывается в Play Console. */
export const PRIVACY_POLICY_URL = "https://models.1yoga.link/privacy.html"

export function TelegramCard({ onCopy }: { onCopy: () => void }) {
  const url = `https://t.me/${FEEDBACK_TELEGRAM}`
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <View style={s.tgCard}>
      <Pressable style={{ flex: 1 }} onPress={() => openLink(url)} accessibilityRole="link">
        <Text style={s.tgTitle}>Telegram для предложений и обратной связи</Text>
        <Text style={s.tgHandle}>@{FEEDBACK_TELEGRAM}</Text>
      </Pressable>
      <Pressable
        style={s.tgBtn}
        onPress={() => {
          onCopy()
          setCopied(true)
        }}
        accessibilityLabel="Скопировать логин"
        hitSlop={4}
      >
        <Icon name={copied ? "check" : "copy"} size={20} color={C.brand} />
      </Pressable>
      <Pressable style={s.tgBtn} onPress={() => openLink(url)} accessibilityLabel="Открыть в Telegram" hitSlop={4}>
        <Icon name="send" size={20} color={C.brand} />
      </Pressable>
    </View>
  )
}

/** Высота клавиатуры. При edge-to-edge Android не сжимает окно, поэтому отступ добавляем сами. */
export function useKeyboardHeight(): number {
  const [h, setH] = useState(0)
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", (e) => setH(e.endCoordinates.height))
    const hide = Keyboard.addListener("keyboardDidHide", () => setH(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return h
}

const s = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 48,
    marginBottom: 10,
  },
  headerSide: { width: 48, alignItems: "center", justifyContent: "center" },
  headerCenter: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  headerTitle: { fontSize: 18, fontWeight: "800", color: C.ink, letterSpacing: -0.4 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: C.chip,
    alignItems: "center",
    justifyContent: "center",
  },
  proBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: C.ink,
  },
  proBtnText: { color: "#FFF", fontSize: 15, fontWeight: "800" },

  hintCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 12,
    marginBottom: 10,
    borderRadius: 16,
    backgroundColor: C.brandSoft,
    borderWidth: 1,
    borderColor: "#B7D9CF",
  },
  hintClose: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#D3EAE3",
  },
  hintText: { flex: 1, fontSize: 13, lineHeight: 18, color: C.ink },

  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
  },
  bannerImg: { width: 48, height: 48, borderRadius: 10, backgroundColor: C.chip },
  bannerTitle: { fontSize: 14, fontWeight: "800", color: C.ink, marginBottom: 2 },
  bannerText: { fontSize: 13, lineHeight: 18, color: C.ink },
  bannerLink: { marginTop: 4, fontSize: 13, fontWeight: "700", color: C.brand },
  bannerClose: { alignSelf: "flex-start", padding: 2 },

  backdrop: {
    flex: 1,
    backgroundColor: "rgba(10, 25, 30, 0.55)",
    justifyContent: "center",
    padding: 20,
  },
  proCard: {
    borderRadius: 24,
    backgroundColor: "#FFF",
    padding: 22,
    paddingTop: 28,
    alignItems: "center",
    gap: 14,
  },
  proClose: { position: "absolute", top: 12, right: 12, padding: 4 },
  proBadge: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  proTitle: { fontSize: 24, fontWeight: "800", color: C.ink, textAlign: "center" },
  proSubtitle: { fontSize: 14, lineHeight: 20, color: C.sub, textAlign: "center", marginTop: -6 },
  benefitRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  benefitTick: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: C.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  benefitText: { flex: 1, fontSize: 15, lineHeight: 22, color: C.ink },
  proCta: {
    alignSelf: "stretch",
    marginTop: 6,
    paddingVertical: 15,
    borderRadius: 16,
    backgroundColor: C.brand,
    alignItems: "center",
  },
  proCtaText: { color: "#FFF", fontSize: 17, fontWeight: "800" },
  proThanks: { marginTop: 6, fontSize: 15, lineHeight: 22, color: C.brand, fontWeight: "700", textAlign: "center" },

  playBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.brand,
    alignItems: "center",
    justifyContent: "center",
  },

  tgCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 14,
    marginTop: 10,
    borderRadius: 16,
    backgroundColor: C.card,
    borderWidth: 1,
    borderColor: C.line,
  },
  tgTitle: { fontSize: 13, lineHeight: 18, color: C.sub },
  tgHandle: { marginTop: 2, fontSize: 17, fontWeight: "800", color: C.brand },
  tgBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: C.chip,
    alignItems: "center",
    justifyContent: "center",
  },
})
