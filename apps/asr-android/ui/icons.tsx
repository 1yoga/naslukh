import { Image } from "react-native"

// Контуры — Material Icons (Google, Apache License 2.0), растеризованы в PNG 96×96
// (чёрные на прозрачном, цвет задаётся через tintColor). Без react-native-svg:
// он тянет C++-сборку, которая на Windows падает на длинных путях.
const ICONS = {
  settings: require("../assets/icons/settings.png"),
  history: require("../assets/icons/history.png"),
  back: require("../assets/icons/back.png"),
  close: require("../assets/icons/close.png"),
  play: require("../assets/icons/play.png"),
  pause: require("../assets/icons/pause.png"),
  copy: require("../assets/icons/copy.png"),
  check: require("../assets/icons/check.png"),
  offline: require("../assets/icons/offline.png"),
  send: require("../assets/icons/send.png"),
  star: require("../assets/icons/star.png"),
} as const

export type IconName = keyof typeof ICONS

export function Icon({ name, size = 24, color = "#12323A" }: { name: IconName; size?: number; color?: string }) {
  return <Image source={ICONS[name]} style={{ width: size, height: size, tintColor: color }} resizeMode="contain" />
}
