import { onScopeDispose, ref } from 'vue'
import type { Ref } from 'vue'

// The browser API may be exposed only as webkitSpeechRecognition.
type RecognitionResult = ArrayLike<{ transcript: string }> & { isFinal: boolean }
type RecognitionSession = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onstart: (() => void) | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null
  start(): void
  stop(): void
  abort(): void
}
type RecognitionConstructor = new () => RecognitionSession
type DictationState = 'idle' | 'starting' | 'listening' | 'stopping'

const unavailableMessage = 'Не удалось запустить диктовку. Попробуй ещё раз или напиши ответ.'
const noSpeechMessage = 'Речь не распознана. Попробуй ещё раз или напиши ответ.'
const recognitionErrors: ReadonlyMap<string, string> = new Map([
  ['not-allowed', 'Разреши доступ к микрофону для этого сайта в настройках браузера.'],
  ['service-not-allowed', 'Браузер заблокировал сервис распознавания речи. Можно написать ответ.'],
  ['audio-capture', 'Микрофон недоступен. Проверь, что он подключён и разрешён в настройках.'],
  ['no-speech', noSpeechMessage],
  ['network', 'Сервис распознавания недоступен. Проверь подключение или напиши ответ.'],
  ['language-not-supported', 'Браузер не смог распознать речь на русском. Можно написать ответ.'],
])

function recognitionConstructor() {
  if (typeof window === 'undefined') return undefined
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor
    webkitSpeechRecognition?: RecognitionConstructor
  }
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition
}

export function useAnswerDictation(answer: Ref<string>) {
  const Recognition = recognitionConstructor()
  const state = ref<DictationState>('idle')
  const preview = ref('')
  const hasTranscript = ref(false)
  const error = ref('')
  let active: RecognitionSession | undefined

  function finish() {
    active = undefined
    preview.value = ''
    state.value = 'idle'
  }

  function cancel() {
    const session = active
    finish()
    session?.abort()
  }

  function reset() {
    hasTranscript.value = false
    error.value = ''
    cancel()
  }

  function start() {
    if (!Recognition || active) return
    hasTranscript.value = false
    error.value = ''
    try {
      const session = new Recognition()
      session.lang = 'ru-RU'
      session.continuous = true
      session.interimResults = true
      let accepted = 0

      session.onstart = () => {
        if (active !== session) {
          session.abort()
          return
        }
        state.value = 'listening'
      }
      session.onresult = ({ results }) => {
        if (active !== session) return
        const segments = Array.from(results).slice(accepted)
        const final: string[] = []
        const temporary: string[] = []
        for (const segment of segments) {
          const text = segment[0]?.transcript.trim() ?? ''
          if (segment.isFinal) {
            accepted += 1
            if (text) final.push(text)
          } else if (text) {
            temporary.push(text)
          }
        }
        if (final.length) {
          const separator = answer.value && !/\s$/u.test(answer.value) ? ' ' : ''
          answer.value += separator + final.join(' ')
          hasTranscript.value = true
        }
        preview.value = temporary.join(' ')
      }
      session.onerror = ({ error: reason }) => {
        if (active !== session) return
        error.value = recognitionErrors.get(reason) ?? 'Диктовка прервалась. Попробуй ещё раз.'
        finish()
      }
      session.onend = () => {
        if (active !== session) return
        if (!hasTranscript.value) error.value = noSpeechMessage
        finish()
      }

      active = session
      state.value = 'starting'
      session.start()
    } catch {
      error.value = unavailableMessage
      cancel()
    }
  }

  function stop() {
    if (!active || state.value !== 'listening') return
    state.value = 'stopping'
    try {
      active.stop()
    } catch {
      error.value = 'Не удалось завершить диктовку. Распознанный текст остался в поле ответа.'
      cancel()
    }
  }

  onScopeDispose(cancel)
  return {
    supported: Boolean(Recognition),
    state,
    preview,
    hasTranscript,
    error,
    start,
    stop,
    cancel,
    reset,
  }
}
