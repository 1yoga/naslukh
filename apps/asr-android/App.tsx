import { useCallback, useEffect, useRef, useState } from "react"
import {
  Animated,
  AppState,
  BackHandler,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type ScrollViewInstance,
} from "react-native"
import { StatusBar } from "expo-status-bar"
import { useKeepAwake } from "expo-keep-awake"
import * as Clipboard from "expo-clipboard"
import { File, Paths } from "expo-file-system"
import * as Sharing from "expo-sharing"
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio"
import * as DocumentPicker from "expo-document-picker"
import { useShareIntent } from "expo-share-intent"
import {
  addNaslukhProgressListener,
  createSpeechEngine,
  GIGAAM_MODEL_ID,
  type TranscriptionResult,
} from "@naslukh/speech-rn"
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type StandSettings,
} from "./settings"
import {
  deleteAllHistoryAudio,
  deleteHistoryAudio,
  formatWhen,
  loadHistory,
  newEntry,
  newEntryId,
  persistHistoryAudio,
  saveHistory,
  trimHistory,
  type HistoryEntry,
} from "./history"
import { sendEvent } from "./remote/api"
import { updateClientState, useClientState } from "./remote/clientState"
import type { RemoteConfig } from "./remote/contract"
import {
  applyRemoteNotifications,
  configureNotifications,
  ensureNotificationPermission,
  notifyLocal,
  syncPushToken,
} from "./remote/push"
import { useRemoteConfig, visibleBanners } from "./remote/useRemoteConfig"
import {
  BannerList,
  FEEDBACK_TELEGRAM,
  Header,
  HeaderTitle,
  IconButton,
  OfflineHintCard,
  PlayButton,
  ProButton,
  ProModal,
  snippet,
  PRIVACY_POLICY_URL,
  TelegramCard,
  useKeyboardHeight,
} from "./ui/components"

const engine = createSpeechEngine({ allowStub: false })

const REC_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  isMeteringEnabled: true,
}
const LISTEN_TIMING_PREFIX = "listenOnceTiming:"

type ProgressState = {
  visible: boolean
  phase: string
  progress: number
  message: string
}

type ListenTiming = {
  microphonePreparationMs: number
  firstAudioReadMs: number
  speechStartDetectionMs: number
  utteranceEndDetectionMs: number | null
  trailingSilenceMs: number | null
  recognizerCreationMs: number
  recognizerReused: boolean
  recognitionMs: number
  endToTextMs: number
  endReason: "vad" | "stop" | "limit"
  incremental?: boolean
  finalizeMs?: number
  tailDecodeMs?: number
  totalDecodeMs?: number
  segments?: number
  endSilenceMs?: number
}

export default function App() {
  useKeepAwake()

  const recorder = useAudioRecorder(REC_OPTIONS)
  const recorderState = useAudioRecorderState(recorder, 80)
  const [uri, setUri] = useState<string | null>(null)
  const [rawInputUri, setRawInputUri] = useState<string | null>(null)
  const [status, setStatus] = useState("Готов к работе")
  const [text, setText] = useState("")
  const [rawText, setRawText] = useState("")
  const [busy, setBusy] = useState(false)
  const [listening, setListening] = useState(false)
  const [listenTiming, setListenTiming] = useState<ListenTiming | null>(null)
  const [buttonToMicMs, setButtonToMicMs] = useState<number | null>(null)
  const listenButtonAtRef = useRef<number | null>(null)
  const [screen, setScreen] = useState<"main" | "settings" | "history">("main")
  const [history, setHistory] = useState<HistoryEntry[]>([])
  const [historyQuery, setHistoryQuery] = useState("")
  const [showMore, setShowMore] = useState(false)
  const [showTiming, setShowTiming] = useState(false)
  const [settings, setSettings] = useState<StandSettings>(DEFAULT_SETTINGS)
  const [hotwordDraft, setHotwordDraft] = useState("")
  const [progress, setProgress] = useState<ProgressState>({
    visible: false,
    phase: "",
    progress: 0,
    message: "",
  })
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const busyRef = useRef(false)
  busyRef.current = busy
  const transcribeUriRef = useRef<((u: string) => Promise<void>) | null>(null)

  const player = useAudioPlayer(uri)
  const playerStatus = useAudioPlayerStatus(player)
  const rawInputPlayer = useAudioPlayer(rawInputUri)
  const rawInputStatus = useAudioPlayerStatus(rawInputPlayer)

  // Плеер для карточек истории: один на экран, играет одна запись за раз.
  const historyPlayer = useAudioPlayer(null)
  const historyPlayerStatus = useAudioPlayerStatus(historyPlayer)
  const [playingHistoryId, setPlayingHistoryId] = useState<string | null>(null)
  const settingsReturnRef = useRef<"main" | "history">("main")
  const [proOpen, setProOpen] = useState(false)
  const settingsScrollRef = useRef<ScrollViewInstance>(null)
  const hotRowYRef = useRef(0)
  const [hotwordFocused, setHotwordFocused] = useState(false)
  const keyboardHeight = useKeyboardHeight()

  const client = useClientState()
  const onRemoteConfig = useCallback((c: RemoteConfig) => {
    void applyRemoteNotifications(c.notifications)
    void syncPushToken()
  }, [])
  const remote = useRemoteConfig(onRemoteConfig)
  const banners = visibleBanners(remote, client)

  useEffect(() => {
    void loadSettings().then(setSettings)
    void loadHistory().then(setHistory)
    const unsubscribe = configureNotifications()
    void syncPushToken()
    return unsubscribe
  }, [])

  // исходный uri аудио → id записи истории (чтобы «Распознать» обновлял запись, а не плодил дубли)
  const historyBySourceRef = useRef(new Map<string, string>())
  /** По этому uri появилось новое аудио — старая запись истории к нему больше не относится. */
  const forgetSource = (u: string | null | undefined) => {
    if (u) historyBySourceRef.current.delete(u)
  }

  const addToHistory = useCallback(
    async (body: string, source: HistoryEntry["source"], durationMs?: number, audioSrc?: string | null) => {
      const t = body.trim()
      const existingId = audioSrc ? historyBySourceRef.current.get(audioSrc) : undefined
      if (existingId) {
        if (!t) return
        setHistory((prev) => {
          if (!prev.some((e) => e.id === existingId)) return prev
          const next = prev.map((e) => (e.id === existingId ? { ...e, text: t } : e))
          void saveHistory(next)
          return next
        })
        return
      }
      if (!t && !audioSrc) return
      const id = newEntryId()
      const audioUri = audioSrc ? await persistHistoryAudio(audioSrc, id) : undefined
      if (!t && !audioUri) return
      if (audioSrc) historyBySourceRef.current.set(audioSrc, id)
      setHistory((prev) => {
        const next = trimHistory([newEntry(t, source, durationMs, audioUri, id), ...prev])
        void saveHistory(next)
        return next
      })
    },
    [],
  )

  function removeFromHistory(id: string) {
    if (playingHistoryId === id) {
      historyPlayer.pause()
      setPlayingHistoryId(null)
    }
    setHistory((prev) => {
      const gone = prev.find((e) => e.id === id)
      if (gone) void deleteHistoryAudio(gone)
      const next = prev.filter((e) => e.id !== id)
      void saveHistory(next)
      return next
    })
  }

  function clearHistory() {
    historyPlayer.pause()
    setPlayingHistoryId(null)
    historyBySourceRef.current.clear()
    setHistory([])
    void saveHistory([])
    void deleteAllHistoryAudio()
  }

  async function toggleHistoryAudio(entry: HistoryEntry) {
    if (!entry.audioUri) return
    if (playingHistoryId === entry.id && historyPlayerStatus.playing) {
      historyPlayer.pause()
      setPlayingHistoryId(null)
      return
    }
    if (playerStatus.playing) player.pause()
    if (rawInputStatus.playing) rawInputPlayer.pause()
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
      historyPlayer.replace({ uri: entry.audioUri })
      historyPlayer.play()
      setPlayingHistoryId(entry.id)
    } catch (e) {
      setPlayingHistoryId(null)
      setStatus(e instanceof Error ? e.message : String(e))
    }
  }

  useEffect(() => {
    if (historyPlayerStatus.didJustFinish) setPlayingHistoryId(null)
  }, [historyPlayerStatus.didJustFinish])

  // Уход с экрана истории останавливает воспроизведение.
  useEffect(() => {
    if (screen !== "history" && playingHistoryId) {
      historyPlayer.pause()
      setPlayingHistoryId(null)
    }
  }, [screen, playingHistoryId, historyPlayer])

  // Системная кнопка «Назад» ведёт на предыдущий экран, а не закрывает приложение.
  useEffect(() => {
    if (screen === "main") return
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      setScreen(screen === "settings" ? settingsReturnRef.current : "main")
      return true
    })
    return () => sub.remove()
  }, [screen])

  // Поле брендов: при открытии клавиатуры прокручиваем к нему.
  useEffect(() => {
    if (screen !== "settings" || !hotwordFocused || keyboardHeight === 0) return
    settingsScrollRef.current?.scrollTo({ y: Math.max(0, hotRowYRef.current - 120), animated: true })
  }, [screen, hotwordFocused, keyboardHeight])

  function openSettings(from: "main" | "history") {
    settingsReturnRef.current = from
    setScreen("settings")
  }

  function dismissOfflineHint() {
    void updateClientState((c) => ({ ...c, offlineHintDismissed: true }))
  }

  function dismissBanner(id: string, rev: number) {
    void updateClientState((c) => ({
      ...c,
      hiddenBanners: { ...c.hiddenBanners, [id]: { at: Date.now(), rev } },
    }))
  }

  /** «Хочу PRO». true — показать «спасибо» в модалке. */
  function onProCta(): boolean {
    const offer = remote.pro.offer
    void updateClientState((c) => ({ ...c, proCtaTaps: c.proCtaTaps + 1 }))
    if (client) sendEvent(client.installId, "pro_cta_tap", { hasUrl: Boolean(offer.ctaUrl) })
    if (offer.ctaUrl) {
      void Linking.openURL(offer.ctaUrl).catch(() => undefined)
      setProOpen(false)
      return false
    }
    return true
  }

  async function shareText(body: string) {
    try {
      await Share.share({ message: body })
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
    }
  }

  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent()
  const sharedHandledRef = useRef<string | null>(null)

  useEffect(() => {
    if (!hasShareIntent) return
    const file = shareIntent.files?.[0]
    if (!file?.path) {
      resetShareIntent()
      return
    }
    if (sharedHandledRef.current === file.path) return
    sharedHandledRef.current = file.path
    resetShareIntent()
    setScreen("main")
    forgetSource(file.path)
    setUri(file.path)
    setStatus(`Получен файл: ${file.fileName ?? "аудио"}`)
    if (!busyRef.current) void transcribeUriRef.current?.(file.path)
  }, [hasShareIntent, shareIntent, resetShareIntent])

  useEffect(() => {
    return addNaslukhProgressListener((e) => {
      if (e.message.startsWith(LISTEN_TIMING_PREFIX)) {
        try {
          setListenTiming(JSON.parse(e.message.slice(LISTEN_TIMING_PREFIX.length)) as ListenTiming)
        } catch {
          console.warn("Некорректные замеры listenOnce", e.message)
        }
        return
      }
      if (e.phase === "listen" && e.message === "Слушаем…" && listenButtonAtRef.current !== null) {
        const elapsedMs = Math.round(performance.now() - listenButtonAtRef.current)
        listenButtonAtRef.current = null
        setButtonToMicMs(elapsedMs)
        console.info(`[NaslukhTiming] buttonToMicReadyMs=${elapsedMs}`)
      }
      setProgress({
        visible: true,
        phase: e.phase,
        progress: e.progress,
        message: e.message,
      })
      setStatus(e.message)
    })
  }, [])

  async function patchSettings(next: StandSettings) {
    setSettings(next)
    await saveSettings(next)
  }

  const presentResult = useCallback((result: Pick<TranscriptionResult, "text" | "segments">, s: StandSettings) => {
    const body = result.text.trim() || "(пусто)"
    setRawText(body)
    if (s.showSegments && result.segments.length > 0) {
      const lined = result.segments
        .filter((seg) => seg.text.trim())
        .map((seg) => {
          const a = (seg.startSample / 16000).toFixed(1)
          const b = (seg.endSample / 16000).toFixed(1)
          return `${a}–${b} с  ${seg.text.trim()}`
        })
        .join("\n\n")
      setText(lined || body)
    } else {
      setText(body)
    }
  }, [])

  const transcribeUri = useCallback(
    async (audioUri: string) => {
      const s = settingsRef.current
      if (playerStatus.playing) player.pause()
      setBusy(true)
      setText("")
      setRawText("")
      setProgress({
        visible: true,
        phase: "asr",
        progress: 0,
        message: "Подготовка…",
      })
      // Длинный файл можно свернуть — один раз спрашиваем разрешение, чтобы сообщить о готовности.
      void ensureNotificationPermission(true)
      try {
        setStatus("Проверка модели…")
        await engine.ensureModel(GIGAAM_MODEL_ID)
        setStatus("Распознаём…")
        const job = engine.transcribeFile({
          uri: audioUri,
          language: "ru",
          options: {
            ignoreCache: s.ignoreCache,
            vadThreshold: s.vadThreshold,
            vadMinSpeechSec: s.vadMinSpeechSec,
            vadMinSilenceSec: s.vadMinSilenceSec,
            numThreads: s.numThreads,
            hotwords: s.hotwords,
            correctorEnabled: s.correctorEnabled,
            brandMinScore: s.brandMinScore,
          },
        })
        const result = await job.result()
        presentResult(result, s)
        void addToHistory(result.text, "file", undefined, audioUri)
        if (AppState.currentState !== "active") {
          void notifyLocal("Расшифровка готова", snippet(result.text, 80) || "Текст не распознан")
        }
        const tag = result.fromCache
          ? "из кэша"
          : result.resumed
            ? "продолжение"
            : "новое"
        setStatus(
          `Готово · ${tag}` +
            (result.jobId ? ` · ${result.jobId.slice(0, 10)}` : "") +
            (s.correctorEnabled ? " · corrector" : ""),
        )
      } catch (e) {
        setStatus(e instanceof Error ? e.message : String(e))
      } finally {
        setBusy(false)
        setProgress((p) => ({ ...p, visible: false, progress: 1 }))
      }
    },
    [player, playerStatus.playing, presentResult, addToHistory],
  )

  transcribeUriRef.current = transcribeUri

  async function startListenOnce() {
    if (busy || recorderState.isRecording) return
    listenButtonAtRef.current = performance.now()
    setListenTiming(null)
    setButtonToMicMs(null)
    if (playerStatus.playing) player.pause()
    if (rawInputStatus.playing) rawInputPlayer.pause()
    const perm = await requestRecordingPermissionsAsync()
    if (!perm.granted) {
      listenButtonAtRef.current = null
      setStatus("Нужен доступ к микрофону")
      return
    }
    const s = settingsRef.current
    setBusy(true)
    setUri(null)
    setRawInputUri(null)
    setText("")
    setRawText("")
    setProgress({
      visible: true,
      phase: "asr",
      progress: 0,
      message: "Подготовка…",
    })
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
      setStatus("Проверка модели…")
      await engine.ensureModel(GIGAAM_MODEL_ID)
      setListening(true)
      setStatus("Подготовка микрофона…")
      const result = await engine.listenOnce({
        language: "ru",
        vadThreshold: s.listenVadThreshold,
        vadMinSpeechSec: s.vadMinSpeechSec,
        vadMinSilenceSec: s.listenEndSilenceSec,
        numThreads: s.numThreads,
        hotwords: s.hotwords,
        correctorEnabled: s.correctorEnabled,
        brandMinScore: s.brandMinScore,
        saveAudio: true,
      })
      setUri(result.audioUri ?? null)
      const rawInputFile = new File(Paths.cache, "naslukh-pre-vad.wav")
      setRawInputUri(rawInputFile.exists ? rawInputFile.uri : null)
      presentResult(result, s)
      forgetSource(result.audioUri)
      void addToHistory(result.text, "mic", result.durationMs, result.audioUri)
      // После первой удачной фразы — один раз спрашиваем разрешение на уведомления (ТЗ, п. 5).
      void ensureNotificationPermission(true)
      setStatus(`Готово · фраза ${(result.durationMs / 1000).toFixed(1)} с`)
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
    } finally {
      listenButtonAtRef.current = null
      setListening(false)
      setBusy(false)
      setProgress((p) => ({ ...p, visible: false, progress: 1 }))
    }
  }

  async function cancelListenOnce() {
    try {
      await engine.cancelListenOnce()
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
    }
  }

  async function stopListenOnce() {
    try {
      await engine.stopListenOnce()
      setStatus("Завершаем запись…")
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
    }
  }

  async function startRec() {
    if (playerStatus.playing) player.pause()
    const perm = await requestRecordingPermissionsAsync()
    if (!perm.granted) {
      setStatus("Нужен доступ к микрофону")
      return
    }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })
    await recorder.prepareToRecordAsync()
    recorder.record()
    setUri(null)
    setText("")
    setRawText("")
    setStatus("Идёт запись — экран не гаснет")
  }

  async function stopRec() {
    if (!recorderState.isRecording) return
    const recordedMs = recorderState.durationMillis
    await recorder.stop()
    const nextUri = recorder.uri
    forgetSource(nextUri)
    setUri(nextUri)
    if (!nextUri) {
      setStatus("Файл записи не получился")
      return
    }
    setStatus("Запись сохранена")
    if (settingsRef.current.autoTranscribeOnStop) {
      await transcribeUri(nextUri)
    } else {
      // Аудио без расшифровки тоже попадает в историю; «Распознать» потом допишет текст.
      void addToHistory("", "mic", recordedMs, nextUri)
    }
  }

  async function pickFile() {
    if (playerStatus.playing) player.pause()
    const result = await DocumentPicker.getDocumentAsync({
      type: ["audio/*"],
      copyToCacheDirectory: true,
    })
    if (result.canceled || !result.assets?.[0]) return
    forgetSource(result.assets[0].uri)
    setUri(result.assets[0].uri)
    setText("")
    setRawText("")
    setStatus("Файл выбран — можно распознать")
  }

  async function togglePlay() {
    if (!uri) {
      setStatus("Сначала сделай запись или выбери файл")
      return
    }
    if (playerStatus.playing) {
      player.pause()
      setStatus("Пауза")
      return
    }
    if (rawInputStatus.playing) rawInputPlayer.pause()
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
    if (
      playerStatus.didJustFinish ||
      playerStatus.currentTime >= playerStatus.duration
    ) {
      await player.seekTo(0)
    }
    player.play()
    setStatus("Слушаем…")
  }

  async function toggleRawInput() {
    if (!rawInputUri) return
    if (rawInputStatus.playing) {
      rawInputPlayer.pause()
      setStatus("Пауза входа")
      return
    }
    if (playerStatus.playing) player.pause()
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true })
    if (rawInputStatus.didJustFinish || rawInputStatus.currentTime >= rawInputStatus.duration) {
      await rawInputPlayer.seekTo(0)
    }
    rawInputPlayer.play()
    setStatus("Слушаем звук до VAD…")
  }

  function addHotword() {
    const w = hotwordDraft.trim()
    if (!w) return
    if (settings.hotwords.some((h) => h.toLowerCase() === w.toLowerCase())) {
      setHotwordDraft("")
      return
    }
    void patchSettings({ ...settings, hotwords: [...settings.hotwords, w] })
    setHotwordDraft("")
  }

  function removeHotword(word: string) {
    void patchSettings({
      ...settings,
      hotwords: settings.hotwords.filter((h) => h !== word),
    })
  }

  const exportableText = text.trim()
  const canExport = Boolean(exportableText) && !busy

  async function copyTranscript() {
    if (!canExport) {
      setStatus("Нечего копировать — сначала распознай")
      return
    }
    try {
      await Clipboard.setStringAsync(exportableText)
      setStatus("Текст скопирован")
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e))
    }
  }

  async function exportTranscript() {
    if (!canExport) {
      setStatus("Нечего экспортировать — сначала распознай")
      return
    }
    try {
      const stamp = new Date()
        .toISOString()
        .replace(/[:.]/g, "-")
        .slice(0, 19)
      const file = new File(Paths.cache, `naslukh-${stamp}.txt`)
      file.create({ intermediates: true, overwrite: true })
      await file.write(exportableText)

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, {
          mimeType: "text/plain",
          dialogTitle: "Экспорт расшифровки",
          UTI: "public.plain-text",
        })
        setStatus("Экспорт…")
        return
      }

      await Share.share({
        message: exportableText,
        title: "Расшифровка Наслух",
      })
      setStatus("Текст отправлен в шаринг")
    } catch (e) {
      // Пользователь мог просто закрыть шторку шаринга
      const msg = e instanceof Error ? e.message : String(e)
      if (/cancel|dismiss/i.test(msg)) return
      setStatus(msg)
    }
  }

  const recording = recorderState.isRecording
  const playing = playerStatus.playing
  const meter = recorderState.metering ?? -160

  if (screen === "settings") {
    return (
      <View style={styles.root}>
        <StatusBar style="dark" />
        <Header
          left={<IconButton icon="back" label="Назад" onPress={() => setScreen(settingsReturnRef.current)} />}
          center={<HeaderTitle>Настройки</HeaderTitle>}
        />
        <ScrollView
          ref={settingsScrollRef}
          contentContainerStyle={[styles.settingsPad, { paddingBottom: 48 + keyboardHeight }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <SettingCard
            title="Исправлять названия брендов"
            hint="После распознавания подтягивает бренды из каталога к похожим словам. Не нейросеть."
            value={settings.correctorEnabled}
            onChange={(v) => void patchSettings({ ...settings, correctorEnabled: v })}
          />
          <SettingCard
            title="Авто после Стоп"
            hint="Сразу запускает распознавание, когда остановил запись. Живой текст во время записи не показываем."
            value={settings.autoTranscribeOnStop}
            onChange={(v) => void patchSettings({ ...settings, autoTranscribeOnStop: v })}
          />
          {__DEV__ ? (
            <SettingCard
              title="Игнор кэша"
              hint="Не брать готовый текст из SQLite — каждый раз новый прогон. Удобно сравнивать настройки."
              value={settings.ignoreCache}
              onChange={(v) => void patchSettings({ ...settings, ignoreCache: v })}
            />
          ) : null}
          <SettingCard
            title="Таймкоды сегментов"
            hint="Показать куски с секундами вместо одного сплошного текста."
            value={settings.showSegments}
            onChange={(v) => void patchSettings({ ...settings, showSegments: v })}
          />

          {__DEV__ ? (
            <>
              <Text style={styles.groupLabel}>Фильтры Silero VAD</Text>
              <Hint>
                VAD решает, где речь, а где тишина. Ниже порог — ловит шёпот и шум. Выше — только
                громкую речь.
              </Hint>
              <NumCard
                title="Порог для файла"
                hint="0.05…0.90. Меньше = чувствительнее при распознавании файла."
                value={settings.vadThreshold.toFixed(2)}
                onMinus={() =>
                  void patchSettings({
                    ...settings,
                    vadThreshold: Math.max(0.05, +(settings.vadThreshold - 0.05).toFixed(2)),
                  })
                }
                onPlus={() =>
                  void patchSettings({
                    ...settings,
                    vadThreshold: Math.min(0.9, +(settings.vadThreshold + 0.05).toFixed(2)),
                  })
                }
              />
              <NumCard
                title="Порог для Фразы"
                hint="Низкий порог может принимать фоновый шум за продолжение речи."
                value={settings.listenVadThreshold.toFixed(2)}
                onMinus={() =>
                  void patchSettings({
                    ...settings,
                    listenVadThreshold: Math.max(0.05, +(settings.listenVadThreshold - 0.05).toFixed(2)),
                  })
                }
                onPlus={() =>
                  void patchSettings({
                    ...settings,
                    listenVadThreshold: Math.min(0.9, +(settings.listenVadThreshold + 0.05).toFixed(2)),
                  })
                }
              />
              <NumCard
                title="Мин. длительность речи"
                hint="Короче этого — не считаем речью (отрезает щелчки)."
                value={`${settings.vadMinSpeechSec.toFixed(2)} с`}
                onMinus={() =>
                  void patchSettings({
                    ...settings,
                    vadMinSpeechSec: Math.max(0.05, +(settings.vadMinSpeechSec - 0.05).toFixed(2)),
                  })
                }
                onPlus={() =>
                  void patchSettings({
                    ...settings,
                    vadMinSpeechSec: Math.min(1, +(settings.vadMinSpeechSec + 0.05).toFixed(2)),
                  })
                }
              />
              <NumCard
                title="Тишина до конца фразы"
                hint="Для кнопки «Фраза»: короткие паузы остаются внутри одной реплики."
                value={`${settings.listenEndSilenceSec.toFixed(2)} с`}
                onMinus={() =>
                  void patchSettings({
                    ...settings,
                    listenEndSilenceSec: Math.max(0.3, +(settings.listenEndSilenceSec - 0.1).toFixed(2)),
                  })
                }
                onPlus={() =>
                  void patchSettings({
                    ...settings,
                    listenEndSilenceSec: Math.min(3, +(settings.listenEndSilenceSec + 0.1).toFixed(2)),
                  })
                }
              />
              <NumCard
                title="Мин. тишина для файла"
                hint="При распознавании файла пауза дольше этого разделяет сегменты."
                value={`${settings.vadMinSilenceSec.toFixed(2)} с`}
                onMinus={() =>
                  void patchSettings({
                    ...settings,
                    vadMinSilenceSec: Math.max(0.05, +(settings.vadMinSilenceSec - 0.05).toFixed(2)),
                  })
                }
                onPlus={() =>
                  void patchSettings({
                    ...settings,
                    vadMinSilenceSec: Math.min(1.5, +(settings.vadMinSilenceSec + 0.05).toFixed(2)),
                  })
                }
              />
              <NumCard
                title="Потоки CPU"
                hint="1–4. Больше — быстрее на мощных телефонах, сильнее греет."
                value={String(settings.numThreads)}
                onMinus={() =>
                  void patchSettings({
                    ...settings,
                    numThreads: Math.max(1, settings.numThreads - 1),
                  })
                }
                onPlus={() =>
                  void patchSettings({
                    ...settings,
                    numThreads: Math.min(4, settings.numThreads + 1),
                  })
                }
              />
              <NumCard
                title="Порог совпадения бренда"
                hint="Насколько похожим должно быть слово на бренд (0.50…0.95). Выше — строже."
                value={settings.brandMinScore.toFixed(2)}
                onMinus={() =>
                  void patchSettings({
                    ...settings,
                    brandMinScore: Math.max(0.5, +(settings.brandMinScore - 0.02).toFixed(2)),
                  })
                }
                onPlus={() =>
                  void patchSettings({
                    ...settings,
                    brandMinScore: Math.min(0.95, +(settings.brandMinScore + 0.02).toFixed(2)),
                  })
                }
              />
            </>
          ) : null}

          <Text style={styles.groupLabel}>Каталог брендов</Text>
          <Hint>
            Добавь названия. Приложение заменит близкие формы в тексте. Нажми на чип, чтобы убрать.
          </Hint>
          <View
            style={styles.hotRow}
            onLayout={(e) => {
              hotRowYRef.current = e.nativeEvent.layout.y
            }}
          >
            <TextInput
              style={styles.input}
              value={hotwordDraft}
              onChangeText={setHotwordDraft}
              placeholder="Например: Магнит"
              placeholderTextColor="#8A9AA8"
              onSubmitEditing={addHotword}
              onFocus={() => setHotwordFocused(true)}
              onBlur={() => setHotwordFocused(false)}
              returnKeyType="done"
              submitBehavior="submit"
            />
            <Pressable style={styles.primaryBtn} onPress={addHotword}>
              <Text style={styles.primaryBtnText}>Добавить</Text>
            </Pressable>
          </View>
          <View style={styles.chips}>
            {settings.hotwords.length === 0 ? (
              <Text style={styles.muted}>Пока пусто</Text>
            ) : (
              settings.hotwords.map((h) => (
                <Pressable key={h} onPress={() => removeHotword(h)} style={styles.chip}>
                  <Text style={styles.chipText}>{h}  ×</Text>
                </Pressable>
              ))
            )}
          </View>

          <TelegramCard
            onCopy={() => {
              void Clipboard.setStringAsync(`@${FEEDBACK_TELEGRAM}`)
            }}
          />
          <Pressable
            style={styles.linkBtn}
            accessibilityRole="link"
            onPress={() => void Linking.openURL(PRIVACY_POLICY_URL).catch(() => undefined)}
          >
            <Text style={styles.linkBtnText}>Политика конфиденциальности</Text>
          </Pressable>
        </ScrollView>
      </View>
    )
  }

  if (screen === "history") {
    const q = historyQuery.trim().toLowerCase()
    const shown = q ? history.filter((e) => e.text.toLowerCase().includes(q)) : history
    return (
      <View style={styles.root}>
        <StatusBar style="dark" />
        <Header
          left={<IconButton icon="back" label="Назад" onPress={() => setScreen("main")} />}
          center={<HeaderTitle>История</HeaderTitle>}
          right={<IconButton icon="settings" label="Настройки" onPress={() => openSettings("history")} />}
        />
        <TextInput
          style={[styles.input, { flex: 0, marginBottom: 10 }]}
          value={historyQuery}
          onChangeText={setHistoryQuery}
          placeholder="Поиск по тексту"
          placeholderTextColor="#8A9AA8"
        />
        <ScrollView contentContainerStyle={styles.settingsPad} keyboardShouldPersistTaps="handled">
          {shown.length === 0 ? (
            <Text style={styles.muted}>
              {history.length === 0 ? "Пока пусто: расшифровки появятся здесь." : "Ничего не найдено."}
            </Text>
          ) : (
            shown.map((e) => {
              const isPlaying = playingHistoryId === e.id && historyPlayerStatus.playing
              return (
                <View key={e.id} style={styles.historyCard}>
                  <View style={styles.historyMain}>
                    <PlayButton
                      playing={isPlaying}
                      disabled={!e.audioUri}
                      onPress={() => void toggleHistoryAudio(e)}
                    />
                    <Pressable
                      style={{ flex: 1 }}
                      disabled={!e.text}
                      onPress={() => {
                        setText(e.text)
                        setRawText(e.text)
                        setScreen("main")
                      }}
                    >
                      <Text style={styles.historyMeta}>
                        {formatWhen(e.createdAt)} · {e.source === "mic" ? "голос" : "файл"}
                        {e.durationMs ? ` · ${(e.durationMs / 1000).toFixed(1)} с` : ""}
                      </Text>
                      <Text style={e.text ? styles.historyText : styles.historyEmpty} numberOfLines={2}>
                        {e.text ? snippet(e.text, 60) : "Без расшифровки"}
                      </Text>
                    </Pressable>
                  </View>
                  <View style={styles.transcriptActions}>
                    {e.text ? (
                      <>
                        <Pressable
                          style={styles.miniBtn}
                          onPress={() => void Clipboard.setStringAsync(e.text)}
                        >
                          <Text style={styles.miniBtnText}>Копировать</Text>
                        </Pressable>
                        <Pressable style={styles.miniBtn} onPress={() => void shareText(e.text)}>
                          <Text style={styles.miniBtnText}>Поделиться</Text>
                        </Pressable>
                      </>
                    ) : null}
                    <Pressable style={styles.miniBtn} onPress={() => removeFromHistory(e.id)}>
                      <Text style={[styles.miniBtnText, { color: "#B23B2F" }]}>Удалить</Text>
                    </Pressable>
                  </View>
                </View>
              )
            })
          )}
          {history.length > 0 ? (
            <Pressable style={styles.linkBtn} onPress={clearHistory}>
              <Text style={styles.linkBtnText}>Очистить всю историю</Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
    )
  }

  const micMode: "idle" | "listening" | "busy" = listening ? "listening" : busy ? "busy" : "idle"
  const caption =
    micMode === "listening"
      ? { title: "Слушаю…", sub: "Договорил? Нажми ■ или просто помолчи" }
      : micMode === "busy"
        ? { title: "Распознаю…", sub: "Секунду" }
        : recording
          ? { title: "Идёт запись файла", sub: "Остановить можно кнопкой «Стоп» выше" }
          : { title: "Нажми и говори", sub: "Когда замолчишь, запись остановится сама" }

  function onMicPress() {
    if (listening) void stopListenOnce()
    else void startListenOnce()
  }

  const timingSummary = listenTiming
    ? (listenTiming.finalizeMs !== undefined
        ? `Текст готов через ${listenTiming.finalizeMs} мс после конца речи`
        : `Распознавание заняло ${listenTiming.recognitionMs} мс`) +
      (listenTiming.segments ? ` · кусков: ${listenTiming.segments}` : "")
    : ""

  return (
    <View style={styles.root}>
      <StatusBar style="dark" />
      <Header
        left={<IconButton icon="history" label="История" onPress={() => setScreen("history")} />}
        center={
          remote.pro.buttonVisible ? (
            <ProButton text={remote.pro.buttonText} onPress={() => setProOpen(true)} />
          ) : (
            <HeaderTitle>Наслух</HeaderTitle>
          )
        }
        right={<IconButton icon="settings" label="Настройки" onPress={() => openSettings("main")} />}
      />

      <BannerList banners={banners} onDismiss={(b) => dismissBanner(b.id, b.rev)} />

      {client && !client.offlineHintDismissed ? <OfflineHintCard onDismiss={dismissOfflineHint} /> : null}

      {recording ? (
        <View>
          <MeterBars levelDb={meter} durationMs={recorderState.durationMillis} />
          <View style={{ marginTop: 10 }}>
            <Action label="Стоп и сохранить" onPress={stopRec} tone="danger" />
          </View>
        </View>
      ) : null}

      <View style={styles.micSection}>
        <MicButton mode={micMode} disabled={recording} onPress={onMicPress} />
        <Text style={styles.micCaption}>{caption.title}</Text>
        <Text style={styles.micSub}>{caption.sub}</Text>
        {listening ? (
          <Pressable style={styles.linkBtn} onPress={() => void cancelListenOnce()}>
            <Text style={styles.linkBtnText}>Отмена</Text>
          </Pressable>
        ) : null}
      </View>

      {progress.visible || busy ? (
        <ProgressPanel
          message={progress.message || status}
          progress={progress.progress}
          phase={progress.phase}
        />
      ) : (
        <Text style={styles.statusLine}>{status}</Text>
      )}

      {listenTiming ? (
        <View>
          <Pressable style={styles.timingChip} onPress={() => setShowTiming((v) => !v)}>
            <Text style={styles.timingChipText}>
              ⏱ {timingSummary} {showTiming ? "▲" : "▼"}
            </Text>
          </Pressable>
          {showTiming ? (
            <View style={styles.statusCard}>
              <Text style={styles.statusLabel}>
                Замеры · конец фразы: {listenTiming.endReason === "vad" ? "по тишине" : listenTiming.endReason === "stop" ? "вручную" : "по лимиту"}
              </Text>
              <ScrollView style={{ maxHeight: 150 }} nestedScrollEnabled>
                {listenTiming.finalizeMs !== undefined ? (
                  <Text style={[styles.timingLine, { fontWeight: "700" }]}>
                    Конец речи → текст: {listenTiming.finalizeMs} мс · хвост {listenTiming.tailDecodeMs} мс · всего {listenTiming.totalDecodeMs} мс
                  </Text>
                ) : null}
                {buttonToMicMs !== null ? (
                  <Text style={styles.timingLine}>Кнопка → «Слушаю»: {buttonToMicMs} мс</Text>
                ) : null}
                <Text style={styles.timingLine}>Подготовка микрофона: {listenTiming.microphonePreparationMs} мс</Text>
                <Text style={styles.timingLine}>Первый звук после старта: {listenTiming.firstAudioReadMs} мс</Text>
                <Text style={styles.timingLine}>Микрофон → начало речи: {listenTiming.speechStartDetectionMs} мс</Text>
                <Text style={styles.timingLine}>Начало речи → конец: {listenTiming.utteranceEndDetectionMs === null ? "—" : `${listenTiming.utteranceEndDetectionMs} мс`}</Text>
                <Text style={styles.timingLine}>Тишина перед завершением: {listenTiming.trailingSilenceMs === null ? "—" : `${listenTiming.trailingSilenceMs} мс`}</Text>
                <Text style={styles.timingLine}>Модель ({listenTiming.recognizerReused ? "из памяти" : "создание"}): {listenTiming.recognizerCreationMs} мс</Text>
                <Text style={styles.timingLine}>Распознавание: {listenTiming.recognitionMs} мс</Text>
                <Text style={styles.timingLine}>Остановка записи → текст: {listenTiming.endToTextMs} мс</Text>
                <Text style={styles.muted}>Отсчёты «речь → конец» включают длительность самой фразы.</Text>
              </ScrollView>
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.transcript}>
        <View style={styles.transcriptHead}>
          <Text style={styles.transcriptLabel}>Что я услышал</Text>
          <View style={styles.transcriptActions}>
            <Pressable
              style={[styles.miniBtn, !canExport && styles.actionDisabled]}
              disabled={!canExport}
              onPress={() => void copyTranscript()}
            >
              <Text style={styles.miniBtnText}>Копировать</Text>
            </Pressable>
            <Pressable
              style={[styles.miniBtn, styles.miniBtnPrimary, !canExport && styles.actionDisabled]}
              disabled={!canExport}
              onPress={() => void exportTranscript()}
            >
              <Text style={[styles.miniBtnText, styles.miniBtnTextOn]}>Поделиться</Text>
            </Pressable>
          </View>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 20 }}>
          <Text style={text ? styles.transcriptBody : styles.transcriptPlaceholder}>
            {text || "Здесь появится текст того, что ты скажешь"}
          </Text>
          {settings.correctorEnabled && rawText && text !== rawText ? (
            <Text style={[styles.muted, { marginTop: 18 }]}>До corrector: {rawText}</Text>
          ) : null}
        </ScrollView>
      </View>

      <View style={styles.moreBar}>
        <Pressable style={styles.moreToggle} onPress={() => setShowMore((v) => !v)}>
          <Text style={styles.moreToggleText}>
            {showMore ? "Скрыть ▼" : "Ещё: файл, запись, прослушать ▲"}
          </Text>
        </Pressable>
        {showMore ? (
          <View style={styles.moreBody}>
            <Text style={styles.moreHint}>
              Для звука, который уже есть: можно записать отдельный файл или выбрать готовый и распознать его.
            </Text>
            <View style={styles.row}>
              {!recording ? (
                <Action label="Записать аудио" onPress={startRec} disabled={busy} />
              ) : null}
              <Action label="Выбрать файл" onPress={pickFile} disabled={busy || recording} />
            </View>
            {uri ? (
              <View style={styles.row}>
                <Action
                  label={playing ? "Пауза" : "Послушать запись"}
                  onPress={togglePlay}
                  disabled={busy || recording}
                />
                <Action
                  label="Распознать запись"
                  onPress={() => void transcribeUri(uri)}
                  disabled={busy || recording}
                  tone="primary"
                />
                {rawInputUri ? (
                  <Action
                    label={rawInputStatus.playing ? "Пауза входа" : "Звук до VAD"}
                    onPress={toggleRawInput}
                    disabled={busy || recording}
                  />
                ) : null}
              </View>
            ) : (
              <Text style={styles.muted}>Пока нет аудио: после фразы запись появится здесь.</Text>
            )}
          </View>
        ) : null}
      </View>

      <ProModal
        visible={proOpen}
        offer={remote.pro.offer}
        onClose={() => setProOpen(false)}
        onCta={onProCta}
      />
    </View>
  )
}

function MicButton({
  mode,
  disabled,
  onPress,
}: {
  mode: "idle" | "listening" | "busy"
  disabled?: boolean
  onPress: () => void
}) {
  const pulse = useRef(new Animated.Value(0)).current
  useEffect(() => {
    if (mode !== "listening") {
      pulse.setValue(0)
      return
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [mode, pulse])

  const ringScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] })
  const ringOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] })
  const off = disabled || mode === "busy"

  return (
    <View style={styles.micWrap}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.micRing,
          mode === "listening"
            ? { opacity: ringOpacity, transform: [{ scale: ringScale }] }
            : { opacity: 0 },
        ]}
      />
      <Pressable
        onPress={onPress}
        disabled={off}
        style={[
          styles.micBtn,
          mode === "listening" && styles.micBtnLive,
          off && mode !== "listening" && styles.micBtnOff,
        ]}
      >
        <Text style={styles.micIcon}>{mode === "listening" ? "■" : mode === "busy" ? "…" : "🎤"}</Text>
      </Pressable>
    </View>
  )
}

function ProgressPanel({
  message,
  progress,
  phase,
}: {
  message: string
  progress: number
  phase: string
}) {
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100)
  const title =
    phase === "download"
      ? "Скачивание моделей"
      : phase === "listen"
        ? "Прослушивание"
        : phase === "asr"
          ? "Распознавание"
          : "Работаем"
  return (
    <View style={styles.progressCard}>
      <Text style={styles.statusLabel}>{title}</Text>
      <Text style={styles.statusValue}>{message}</Text>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%` }]} />
      </View>
      <Text style={styles.pct}>{pct}%</Text>
    </View>
  )
}

function MeterBars({ levelDb, durationMs }: { levelDb: number; durationMs: number }) {
  const pulse = useRef(new Animated.Value(0.45)).current
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 480, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.4, duration: 480, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [pulse])

  const norm = Math.max(0, Math.min(1, (levelDb + 50) / 50))
  const heights = [0.4, 0.7, 1, 0.65, 0.45].map((b) => 14 + (b * 0.45 + norm * 0.55) * 40)

  return (
    <View style={styles.meterCard}>
      <Animated.View style={[styles.recDot, { opacity: pulse }]} />
      <View style={{ flex: 1 }}>
        <Text style={styles.meterTitle}>Запись {(durationMs / 1000).toFixed(1)} с</Text>
        <Text style={styles.muted}>Экран не гаснет · говори спокойно</Text>
      </View>
      <View style={styles.bars}>
        {heights.map((h, i) => (
          <View key={i} style={[styles.bar, { height: h }]} />
        ))}
      </View>
    </View>
  )
}

function SettingCard({
  title,
  hint,
  value,
  onChange,
}: {
  title: string
  hint: string
  value: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <View style={styles.settingCard}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.settingTitle}>{title}</Text>
        <Text style={styles.settingHint}>{hint}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: "#D5DEE6", true: "#7DB8A8" }}
        thumbColor={value ? "#0F6B5C" : "#F7FAFC"}
      />
    </View>
  )
}

function NumCard({
  title,
  hint,
  value,
  onMinus,
  onPlus,
}: {
  title: string
  hint: string
  value: string
  onMinus: () => void
  onPlus: () => void
}) {
  return (
    <View style={styles.settingCard}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.settingTitle}>{title}</Text>
        <Text style={styles.settingHint}>{hint}</Text>
        <Text style={styles.numValue}>{value}</Text>
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable style={styles.stepBtn} onPress={onMinus}>
          <Text style={styles.stepBtnText}>−</Text>
        </Pressable>
        <Pressable style={styles.stepBtn} onPress={onPlus}>
          <Text style={styles.stepBtnText}>+</Text>
        </Pressable>
      </View>
    </View>
  )
}

function Hint({ children }: { children: string }) {
  return <Text style={styles.groupHint}>{children}</Text>
}

function Action({
  label,
  onPress,
  disabled,
  tone,
}: {
  label: string
  onPress: () => void
  disabled?: boolean
  tone?: "primary" | "danger"
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.action,
        tone === "primary" && styles.actionPrimary,
        tone === "danger" && styles.actionDanger,
        disabled && styles.actionDisabled,
      ]}
    >
      <Text
        style={[
          styles.actionText,
          (tone === "primary" || tone === "danger") && styles.actionTextOn,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#EEF3F6",
    paddingTop: 52,
    paddingHorizontal: 18,
    paddingBottom: 12,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  action: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "#E1EBEF",
  },
  actionPrimary: { backgroundColor: "#0F6B5C" },
  actionDanger: { backgroundColor: "#B23B2F" },
  actionDisabled: { opacity: 0.4 },
  actionText: { fontSize: 15, fontWeight: "700", color: "#12323A" },
  actionTextOn: { color: "#FFF" },
  statusCard: {
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#F7FBFC",
    borderWidth: 1,
    borderColor: "#D7E3EA",
    gap: 4,
  },
  progressCard: {
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#E7F4F0",
    borderWidth: 1,
    borderColor: "#B7D9CF",
    gap: 8,
  },
  statusLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#5B6E78",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  statusValue: {
    fontSize: 16,
    fontWeight: "600",
    color: "#12323A",
    lineHeight: 22,
  },
  muted: { fontSize: 12, color: "#7A8B96", marginTop: 2 },
  timingLine: { fontSize: 13, color: "#12323A", lineHeight: 18 },
  track: {
    height: 10,
    borderRadius: 999,
    backgroundColor: "#C9E4DC",
    overflow: "hidden",
  },
  fill: {
    height: "100%",
    backgroundColor: "#0F6B5C",
    borderRadius: 999,
  },
  pct: {
    alignSelf: "flex-end",
    fontSize: 13,
    fontWeight: "700",
    color: "#0F6B5C",
  },
  transcript: {
    marginTop: 14,
    flex: 1,
    borderRadius: 18,
    backgroundColor: "#FBFDFF",
    borderWidth: 1,
    borderColor: "#D7E3EA",
    padding: 16,
  },
  transcriptHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 8,
  },
  transcriptLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: "#5B6E78",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  transcriptActions: {
    flexDirection: "row",
    gap: 6,
    flexShrink: 1,
  },
  miniBtn: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: "#E1EBEF",
  },
  miniBtnPrimary: {
    backgroundColor: "#0F6B5C",
  },
  miniBtnText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#12323A",
  },
  miniBtnTextOn: {
    color: "#FFF",
  },
  transcriptBody: {
    fontSize: 17,
    lineHeight: 27,
    color: "#12323A",
  },
  meterCard: {
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#F8EDEA",
    borderWidth: 1,
    borderColor: "#E8C9C3",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  recDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#B23B2F",
  },
  meterTitle: { fontSize: 15, fontWeight: "700", color: "#12323A" },
  bars: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 4,
    height: 48,
  },
  bar: {
    width: 7,
    borderRadius: 4,
    backgroundColor: "#B23B2F",
  },
  settingsPad: { paddingBottom: 48, gap: 10 },
  groupLabel: {
    marginTop: 10,
    fontSize: 15,
    fontWeight: "800",
    color: "#12323A",
  },
  groupHint: {
    fontSize: 13,
    lineHeight: 19,
    color: "#5B6E78",
    marginBottom: 4,
  },
  settingCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#F7FBFC",
    borderWidth: 1,
    borderColor: "#D7E3EA",
  },
  settingTitle: { fontSize: 15, fontWeight: "700", color: "#12323A" },
  settingHint: {
    marginTop: 4,
    fontSize: 12,
    lineHeight: 17,
    color: "#7A8B96",
  },
  numValue: {
    marginTop: 8,
    fontSize: 18,
    fontWeight: "800",
    color: "#0F6B5C",
  },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "#E1EBEF",
    alignItems: "center",
    justifyContent: "center",
  },
  stepBtnText: { fontSize: 20, fontWeight: "700", color: "#12323A" },
  hotRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  input: {
    flex: 1,
    borderRadius: 14,
    backgroundColor: "#F7FBFC",
    borderWidth: 1,
    borderColor: "#D7E3EA",
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: "#12323A",
  },
  primaryBtn: {
    backgroundColor: "#0F6B5C",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  primaryBtnText: { color: "#FFF", fontWeight: "700" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip: {
    backgroundColor: "#E1EBEF",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  chipText: { fontSize: 14, fontWeight: "600", color: "#12323A" },
  micSection: { alignItems: "center", paddingVertical: 8 },
  micWrap: { width: 132, height: 132, alignItems: "center", justifyContent: "center" },
  micRing: {
    position: "absolute",
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: "#B23B2F",
  },
  micBtn: {
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: "#0F6B5C",
    alignItems: "center",
    justifyContent: "center",
    elevation: 6,
  },
  micBtnLive: { backgroundColor: "#B23B2F" },
  micBtnOff: { backgroundColor: "#9DB5B0" },
  micIcon: { fontSize: 40, color: "#FFF" },
  micCaption: { marginTop: 4, fontSize: 20, fontWeight: "800", color: "#12323A" },
  micSub: { marginTop: 2, fontSize: 13, color: "#5B6E78", textAlign: "center" },
  linkBtn: { marginTop: 8, paddingVertical: 6, paddingHorizontal: 14 },
  linkBtnText: { fontSize: 14, fontWeight: "700", color: "#B23B2F" },
  statusLine: { marginTop: 10, fontSize: 13, color: "#5B6E78", textAlign: "center" },
  timingChip: {
    marginTop: 8,
    alignSelf: "center",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "#E7F4F0",
  },
  timingChipText: { fontSize: 12, fontWeight: "700", color: "#0F6B5C" },
  transcriptPlaceholder: { fontSize: 16, lineHeight: 24, color: "#9AA9B3" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  moreBar: { paddingVertical: 10 },
  moreToggle: { alignSelf: "center", paddingVertical: 6, paddingHorizontal: 14 },
  moreToggleText: { fontSize: 13, fontWeight: "700", color: "#0F6B5C" },
  moreBody: {
    marginTop: 6,
    padding: 12,
    borderRadius: 16,
    backgroundColor: "#F7FBFC",
    borderWidth: 1,
    borderColor: "#D7E3EA",
    gap: 10,
  },
  historyCard: {
    padding: 14,
    borderRadius: 16,
    backgroundColor: "#F7FBFC",
    borderWidth: 1,
    borderColor: "#D7E3EA",
    gap: 8,
  },
  historyMain: { flexDirection: "row", alignItems: "center", gap: 12 },
  historyMeta: { fontSize: 12, color: "#7A8B96", fontWeight: "700" },
  historyEmpty: { marginTop: 2, fontSize: 15, lineHeight: 22, color: "#9AA9B3", fontStyle: "italic" },
  historyText: { marginTop: 2, fontSize: 15, lineHeight: 22, color: "#12323A" },
  moreHint: { fontSize: 12, lineHeight: 17, color: "#7A8B96" },
})
