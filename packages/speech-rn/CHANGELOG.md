# Changelog

## 0.4.0

Модель распознавания — GigaAM v4 вместо v3. API не менялся.

- `GIGAAM_MODEL_ID` = `gigaam-v4-e2e-rnnt-int8`. Сегменты в кэше SQLite с прежним `modelVersion` не смешиваются с новыми.
- `ensureModel` качает `naslukh-models-0.2.0.zip` (167 МБ, SHA-256 `a9670042…4970`). После установки удаляет каталог модели v3 (~230 МБ).
- v4 понимает английский и английские вставки в русской речи; пунктуация и регистр по-прежнему из модели.
- Формат для sherpa-onnx прежний: `nemo_transducer`, `featureDim=64`; JNI и Kotlin-конвейер не менялись.

Замер на открытых наборах (sherpa-onnx, int8, greedy, 300 записей на набор, CPU x86, 4 потока; WER после нормализации, цифры в ответе модели против слов в эталоне завышают обе колонки на Golos crowd):

| Набор | WER v3 | WER v4 | RTF v3 | RTF v4 |
| --- | --- | --- | --- | --- |
| Golos crowd | 16,83 % | 16,06 % | 0,058 | 0,049 |
| Golos farfield | 6,39 % | 5,06 % | 0,070 | 0,058 |
| FLEURS ru | 4,45 % | 3,38 % | 0,045 | 0,039 |
| LibriSpeech test-clean (en) | 62,58 % | 2,63 % | 0,050 | 0,045 |

Задержка и память на OnePlus 7 Pro — _не измерено_, заполняется после прогона на устройстве.

## 0.3.0

Расшифровка реплики по ходу записи: `listenOnce()` режет речь на куски по паузам внутри реплики и расшифровывает их в фоне, пока человек говорит дальше. После конца речи остаётся расшифровать только последний кусок, поэтому задержка почти не зависит от длины реплики. Вызов и результат для приложения не меняются; обратно совместимо с 0.2.0: всё новое — необязательные опции, поля и события.

- Опции `listenOnce`: `incrementalDecode` (по умолчанию `true`; `false` — поведение 0.2.0), `incrementalPauseMs` (400), `maxSegmentSec` (8), `minSegmentSec` (2).
- `ListenOnceResult.timings`: `finalizeMs`, `tailDecodeMs`, `totalDecodeMs`, `segments`, `endSilenceMs`; те же цифры одной строкой в logcat (тег `NaslukhTiming`, префикс `listenOnceTiming:`).
- `addListenSegmentListener` — событие `onListenSegment`: кусок расшифрован, реплика ещё идёт (текст черновой).
- `capabilities()`: `incrementalDecode`; `partialResults` теперь `boolean` и `true`.
- `ListenOnceResult.segments` — куски реплики с `startSample` / `endSample` (в 0.2.0 был один сегмент на всю реплику).
- `transcribeFile` не менялся.

Задержка после конца речи (`finalizeMs`, медиана из 10 запусков, OnePlus 7 Pro / Snapdragon 855, release, `vadMinSilenceSec` 1,5 с):

| Случай | 0.2.0 | 0.3.0 | Цель |
| --- | --- | --- | --- |
| Реплика 2–4 с | 0,4–0,5 с | _не измерено_ | не хуже 0.2.0 (± 50 мс) |
| 10 с с двумя и более паузами по 0,5 с | ≈ 2 с | _не измерено_ | ≤ 0,6 с |
| 15 с непрерывной речи | — | _не измерено_ | ≤ 1,0 с |
| 30 с (лимит) | — | _не измерено_ | ≤ 1,0 с, текст полный |

Колонка 0.3.0 заполняется после замеров на устройстве. Значение по умолчанию `incrementalDecode: true` подтверждается тестовым набором (WER не хуже цельной расшифровки более чем на 1 п.п.); если разница больше — по умолчанию станет `false`, и это нужно записать здесь.

## 0.2.0

Новые возможности для живого голосового диалога. Обратно совместимо с 0.1.0: всё новое — необязательные опции, события и методы.

- `addAudioLevelListener` — уровень сигнала во время `listenOnce()` (`rmsDbfs`, `peak`, `speech`, `timestampMs`); опция `audioLevelIntervalMs`.
- `speechPauseMs` + `addSpeechPauseListener` / `addSpeechResumeListener` — пауза внутри реплики без её завершения.
- `echoCancellation` — захват через `VOICE_COMMUNICATION` с `AcousticEchoCanceler` и `NoiseSuppressor`, где они есть.
- `monitorSpeech()` — слушать во время воспроизведения и сообщить, когда пользователь заговорил; `listenOnce({ continueFromMonitor })` продолжает реплику с захвата монитора без потери начала.
- `ListenOnceResult.sessionId` — тот же идентификатор, что в событиях прослушивания.
- `capabilities()`: `audioLevel`, `speechPause`, `speechMonitor`, `echoCancellation`.
- Нативные события `onAudioLevel`, `onSpeechPause`, `onSpeechResume`, `onMonitorSpeech`; функции модуля `startSpeechMonitor`, `stopSpeechMonitor`, `isEchoCancellationAvailable`.

## 0.1.0

Первая публикация: `ensureModel`, `transcribeFile`, `listenOnce` на Android (Silero VAD + GigaAM v3 через sherpa-onnx).
