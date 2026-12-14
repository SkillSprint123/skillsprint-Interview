import { afterEach, beforeEach, describe, expect, test, jest } from '@jest/globals'
import { nextTick } from 'vue'
import type { NanoContext as ModuleContext } from '@skillsprint/contracts'
import standApp, { contractVersion, mount, unmount } from '../../src/index'

const context: ModuleContext = {
  basePath: '/interview',
  apiBaseUrl: '/api',
  user: null,
  navigate: () => {},
}

let instances: ReturnType<typeof mount>[]
let headStyleCount: number

beforeEach(() => {
  // Keep jsdom's own immediate DOM tasks real; control only application timeouts and time.
  jest.useFakeTimers({
    doNotFake: [
      'nextTick',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'performance',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ],
  })
  jest.setSystemTime(new Date(2026, 9, 24, 12))
  instances = []
  headStyleCount = document.head.querySelectorAll('style').length
})

afterEach(async () => {
  for (const instance of instances) await instance.unmount()
  try {
    await unmount()
    await flushUi()
    // Flush pending DOM tasks, without advancing the interview or midnight timers.
    await jest.advanceTimersByTimeAsync(0)
    expect(jest.getTimerCount()).toBe(0)
    expect(document.head.querySelectorAll('style')).toHaveLength(headStyleCount)
  } finally {
    jest.useRealTimers()
    document.body.replaceChildren()
  }
})

async function flushUi() {
  await nextTick()
  // The focus watcher resumes after Vue has patched the new question/report.
  await nextTick()
}

function render(target = document.createElement('div')) {
  document.body.append(target)
  const instance = mount(target, context)
  instances.push(instance)
  return { target, instance }
}

function renderStandalone() {
  const target = document.createElement('div')
  document.body.append(target)
  mount(standApp.default, target, { push: context.navigate })
  return target
}

async function renderActiveDemo(target?: HTMLDivElement) {
  const instance = render(target)
  await click(instance.target, 'Начать интервью')
  return instance
}

async function selectQuestionCount(target: HTMLElement, count: number) {
  const label = [...target.querySelectorAll('label')].find((item) =>
    item.textContent?.includes('Количество вопросов'),
  )
  const select = label!.querySelector('select')!
  select.value = String(count)
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await flushUi()
}

function input(target: HTMLElement) {
  return target.querySelector('textarea')!
}

function typeAnswer(target: HTMLElement, value: string) {
  const field = input(target)
  field.value = value
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return field
}

function enter(target: HTMLElement, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: 'Enter',
    bubbles: true,
    cancelable: true,
    ...options,
  })
  target.dispatchEvent(event)
  return event
}

async function reviewAnswer(target: HTMLElement, answer = 'Функция сохраняет внешние переменные.') {
  enter(typeAnswer(target, answer))
  await flushUi()
  expect(target.querySelector('button')?.disabled).toBe(true)
  await jest.advanceTimersByTimeAsync(650)
  await flushUi()
  const title = target.querySelector<HTMLHeadingElement>('h3[tabindex="-1"]')!
  expect(title.textContent).toBe('Разбор твоего ответа')
  expect(document.activeElement).toBe(title)
  return title
}

describe('the mounted interview', () => {
  test('leaves shell chrome to the host when mounted as a module', () => {
    const { target } = render()
    expect(target.querySelector('main')).toBeNull()
    expect(target.querySelectorAll('h1')).toHaveLength(1)
    expect(target.textContent).not.toContain('Репетиция собеседования')
    expect(target.textContent).not.toContain('Серия:')
    expect(target.textContent).not.toContain('Практикуйся в своём темпе.')
    expect(target.textContent).toContain('Ответы не отправляются на сервер.')
    expect(jest.getTimerCount()).toBe(0)
  })

  test('publishes the v1 contract and keeps shell content on repeated unmount', async () => {
    expect(contractVersion).toBe(1)
    const host = document.createElement('div')
    const shell = document.createElement('p')
    shell.textContent = 'Shell content'
    host.append(shell)
    const { instance } = await renderActiveDemo(host)
    expect(host.querySelector('[data-interview-styles] style')?.textContent).toBeTruthy()
    expect(host.querySelector('textarea')).not.toBeNull()
    await instance.unmount()
    await instance.unmount()
    expect([...host.children]).toEqual([shell])
  })

  test('rejects an invalid context before changing the host', () => {
    const host = document.createElement('div')
    expect(() => mount(host, { ...context, user: undefined } as unknown as ModuleContext)).toThrow()
    expect(host.childElementCount).toBe(0)
    expect(jest.getTimerCount()).toBe(0)
  })

  test.each(['   ', 'x'.repeat(5001)])(
    'rejects an invalid answer without advancing',
    async (answer) => {
      const { target } = await renderActiveDemo()
      enter(typeAnswer(target, answer))
      await flushUi()
      expect(target.querySelector('[role="alert"]')?.textContent).toBeTruthy()
      expect(target.textContent).toContain('Вопрос 1 из 3')
      expect(target.querySelector('button')?.disabled).toBe(false)
      expect(document.activeElement).toBe(input(target))
      typeAnswer(target, 'Исправленный ответ')
      await flushUi()
      expect(target.querySelector('[role="alert"]')).toBeNull()
    },
  )

  test.each([{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }, { repeat: true }])(
    'does not submit on Shift+Enter, IME confirmation or held Enter: %o',
    async (options) => {
      const { target } = await renderActiveDemo()
      const event = enter(typeAnswer(target, 'Ещё набираю ответ'), options)
      await flushUi()
      expect(target.querySelector('button')?.disabled).toBe(false)
      expect(target.querySelector('[role="alert"]')).toBeNull()
      if (!options.repeat) expect(event.defaultPrevented).toBe(false)
    },
  )

  test.each([{ ctrlKey: true }, { metaKey: true }])(
    'keeps the submit shortcut %o',
    async (options) => {
      const { target } = await renderActiveDemo()
      enter(typeAnswer(target, 'Мой ответ'), options)
      await flushUi()
      expect(target.querySelector('button')?.disabled).toBe(true)
      await jest.advanceTimersByTimeAsync(650)
      expect(target.querySelector('[aria-keyshortcuts="Enter"]')).not.toBeNull()
    },
  )

  test('ignores duplicate submissions while feedback is pending', async () => {
    const { target } = await renderActiveDemo()
    const field = typeAnswer(target, 'Мой ответ')
    enter(field)
    enter(field)
    target
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await jest.advanceTimersByTimeAsync(650)
    expect(target.querySelectorAll('h3[tabindex="-1"]')).toHaveLength(1)
    const title = target.querySelector<HTMLElement>('h3[tabindex="-1"]')!
    enter(title)
    await flushUi()
    expect(target.textContent).toContain('Вопрос 2 из 3')
    expect(input(target).value).toBe('')
    expect(document.activeElement).toBe(input(target))
    expect(target.querySelector('[role="alert"]')).toBeNull()
  })

  test('keeps Enter on native controls and ignores held Enter in feedback', async () => {
    const { target } = await renderActiveDemo()
    const title = await reviewAnswer(target)
    for (const options of [
      { repeat: true },
      { shiftKey: true },
      { isComposing: true },
      { altKey: true },
    ]) {
      enter(title, options)
    }
    const summary = target.querySelector('summary')!
    expect(enter(summary).defaultPrevented).toBe(false)
    const nextButton = target.querySelector<HTMLButtonElement>('[aria-keyshortcuts="Enter"]')!
    expect(enter(nextButton).defaultPrevented).toBe(false)
    await flushUi()
    expect(title.isConnected).toBe(true)
    nextButton.click()
    await flushUi()
    expect(target.textContent).toContain('Вопрос 2 из 3')
  })

  test('completes all three questions via Enter and starts a fresh session', async () => {
    const { target } = await renderActiveDemo()
    const answers = [
      'Ответ 1. Лексическое окружение, внешние переменные. Например, счётчик.',
      'Ответ 2. Синхронный код в стеке, микрозадачи Promise, таймер setTimeout.',
      'Ответ 3. Контракт API и события, изолированное состояние, отписки и очистка таймеров.',
    ]
    for (let index = 0; index < 3; index += 1) {
      const title = await reviewAnswer(target, answers[index]!)
      enter(title)
      await flushUi()
    }
    expect(target.querySelector('textarea')).toBeNull()
    expect(target.querySelectorAll('article')).toHaveLength(3)
    for (const index of [1, 2, 3]) expect(target.textContent).toContain(`Ответ ${index}`)
    expect(target.textContent).toContain('Итоги тренировки')
    expect(document.activeElement).toBe(target.querySelector('h2[tabindex="-1"]'))
    await selectQuestionCount(target, 5)
    await click(target, 'Пройти ещё раз')
    expect(input(target).value).toBe('')
    expect(target.textContent).toContain('Вопрос 1 из 5')
    expect(target.querySelectorAll('article')).toHaveLength(0)
    expect(document.activeElement).toBe(input(target))
  })

  test('keeps two instances isolated and cancels requests on unmount', async () => {
    const first = await renderActiveDemo()
    const second = await renderActiveDemo()
    expect(input(first.target).id).not.toBe(input(second.target).id)
    enter(typeAnswer(first.target, 'Ответ только в первом экземпляре'))
    await flushUi()
    expect(input(second.target).value).toBe('')
    expect(second.target.querySelector('button')?.disabled).toBe(false)
    await first.instance.unmount()
    await jest.advanceTimersByTimeAsync(1000)
    expect(first.target.childElementCount).toBe(0)
    expect(input(second.target).value).toBe('')
    await reviewAnswer(second.target)
    const remounted = await renderActiveDemo(first.target)
    expect(input(remounted.target).value).toBe('')
    expect(remounted.target.textContent).toContain('Вопрос 1 из 3')
  })
})

describe('the live header date', () => {
  test('changes at local midnight without reloading the interview', async () => {
    jest.setSystemTime(new Date(2026, 9, 24, 23, 59, 59, 900))
    const target = renderStandalone()
    await click(target, 'Начать интервью')
    typeAnswer(target, 'Черновик ответа')
    expect(target.textContent).toContain('Суббота, 24 октября')
    expect(target.textContent).toContain('Серия: —')
    await jest.advanceTimersByTimeAsync(100)
    await flushUi()
    expect(target.textContent).toContain('Воскресенье, 25 октября')
    expect(input(target).value).toBe('Черновик ответа')
  })

  test('refreshes on tab return and removes listeners and timers on unmount', async () => {
    const target = renderStandalone()
    expect(jest.getTimerCount()).toBe(1)
    jest.setSystemTime(new Date(2026, 9, 26, 12))
    window.dispatchEvent(new Event('focus'))
    await flushUi()
    expect(target.textContent).toContain('Понедельник, 26 октября')
    jest.setSystemTime(new Date(2026, 9, 27, 12))
    document.dispatchEvent(new Event('visibilitychange'))
    await flushUi()
    expect(target.textContent).toContain('Вторник, 27 октября')
    expect(jest.getTimerCount()).toBe(1)
    await unmount()
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(jest.getTimerCount()).toBe(0)
  })
})

const firstServerQuestion = {
  id: 11,
  position: 1,
  text: 'Первый вопрос <em>с примером</em>',
  answer: null,
  feedback: null,
  score: null,
}
const secondServerQuestion = {
  id: 12,
  position: 2,
  text: 'Второй вопрос',
  answer: null,
  feedback: null,
  score: null,
}
const thirdServerQuestion = { ...secondServerQuestion, id: 13, position: 3, text: 'Третий вопрос' }
const serverQuestions = [firstServerQuestion, secondServerQuestion, thirdServerQuestion]
const serverSession = {
  id: 9,
  role: 'backend',
  current_level: 'junior',
  target_level: 'middle',
  mode: 'gigachat',
  status: 'active',
  current_position: 1,
  average_score: null,
  questions: serverQuestions,
}

const serverContext = {
  ...context,
  apiBaseUrl: '/api/go',
  user: { id: '1', displayName: 'Участник' },
}
const response = (body: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }) as Response

function mockServer() {
  const original = globalThis.fetch
  const fetch = jest.fn<typeof globalThis.fetch>()
  globalThis.fetch = fetch
  return {
    fetch,
    restore: () => {
      globalThis.fetch = original
    },
  }
}

function mountServer(
  target = document.createElement('div'),
  apiBaseUrl = serverContext.apiBaseUrl,
) {
  document.body.append(target)
  const instance = mount(target, { ...serverContext, apiBaseUrl })
  instances.push(instance)
  return { instance, target }
}

function click(target: HTMLElement, label: string) {
  const button = Array.from(target.querySelectorAll('button')).find(
    (candidate) => candidate.textContent?.trim() === label,
  )
  expect(button).toBeDefined()
  button?.click()
  return jest.advanceTimersByTimeAsync(0)
}

function speechResult(transcript: string, isFinal: boolean) {
  return Object.assign([{ transcript }], { isFinal })
}

function mockSpeech(property: 'SpeechRecognition' | 'webkitSpeechRecognition') {
  const sessions: MockRecognition[] = []
  class MockRecognition {
    lang = ''
    continuous = false
    interimResults = false
    onstart?: () => void
    onend?: () => void
    onerror?: (event: { error: string }) => void
    onresult?: (event: { results: ReturnType<typeof speechResult>[] }) => void
    start = jest.fn()
    stop = jest.fn()
    abort = jest.fn()

    constructor() {
      sessions.push(this)
    }
  }
  const descriptor = Object.getOwnPropertyDescriptor(window, property)
  Object.defineProperty(window, property, { configurable: true, value: MockRecognition })
  return {
    sessions,
    restore() {
      if (descriptor) Object.defineProperty(window, property, descriptor)
      else Reflect.deleteProperty(window, property)
    },
  }
}

test('dictates into the draft and sends the edited text through the existing interview API', async () => {
  const speech = mockSpeech('webkitSpeechRecognition')
  const { fetch, restore } = mockServer()
  const edited = 'Краткий ответ. Promise использует очередь микрозадач.'
  fetch.mockResolvedValueOnce(response(serverSession)).mockResolvedValueOnce(
    response({
      ...serverSession,
      current_position: 2,
      questions: [
        { ...firstServerQuestion, answer: edited, feedback: 'Приведи пример.', score: 75 },
        secondServerQuestion,
        thirdServerQuestion,
      ],
    }),
  )

  try {
    const { target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    typeAnswer(target, 'Краткий ответ.')
    await click(target, 'Диктовать ответ')
    const [session] = speech.sessions
    expect(session).toMatchObject({ lang: 'ru-RU', continuous: true, interimResults: true })
    expect(session.start).toHaveBeenCalledTimes(1)
    session.onstart?.()
    const first = speechResult('Промис использует', true)
    session.onresult?.({ results: [first, speechResult('очередь задач', false)] })
    await flushUi()

    expect(input(target).value).toBe('Краткий ответ. Промис использует')
    expect(target.textContent).toContain('очередь задач')
    expect(input(target).readOnly).toBe(true)
    expect(target.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
    target
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(fetch).toHaveBeenCalledTimes(1)

    target.querySelector<HTMLButtonElement>('button[data-recording="true"]')?.focus()
    await click(target, 'Остановить диктовку')
    expect(session.stop).toHaveBeenCalledTimes(1)
    expect(target.textContent).toContain('Завершаем распознавание')
    session.onresult?.({ results: [first, speechResult('очередь микрозадач.', true)] })
    session.onend?.()
    await flushUi()
    expect(input(target).value).toBe('Краткий ответ. Промис использует очередь микрозадач.')
    expect(input(target).readOnly).toBe(false)
    expect(document.activeElement).toBe(input(target))

    typeAnswer(target, edited)
    await click(target, 'Отправить')
    expect(fetch.mock.calls[1]).toEqual([
      '/api/go/interview-sessions/9/answers',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ question_id: firstServerQuestion.id, answer: edited }),
      }),
    ])
    expect(target.textContent).toContain('Приведи пример.')
  } finally {
    speech.restore()
    restore()
  }
})

test('keeps the draft on permission denial and aborts dictation when leaving the question', async () => {
  const speech = mockSpeech('SpeechRecognition')
  try {
    const { target, instance } = await renderActiveDemo()
    typeAnswer(target, 'Начатый ответ')
    await click(target, 'Диктовать ответ')
    const [denied] = speech.sessions
    denied.onerror?.({ error: 'not-allowed' })
    await flushUi()
    expect(input(target).value).toBe('Начатый ответ')
    expect(input(target).readOnly).toBe(false)
    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      'Разреши доступ к микрофону',
    )

    await click(target, 'Диктовать ответ')
    const cancelled = speech.sessions[1]
    await click(target, 'Отменить диктовку')
    expect(cancelled.abort).toHaveBeenCalledTimes(1)
    cancelled.onresult?.({ results: [speechResult('Запоздалый результат', true)] })
    await flushUi()
    expect(input(target).value).toBe('Начатый ответ')

    await click(target, 'Диктовать ответ')
    const listening = speech.sessions[2]
    listening.onstart?.()
    await instance.unmount()
    expect(listening.abort).toHaveBeenCalledTimes(1)
  } finally {
    speech.restore()
  }
})

test('completes three GigaChat questions, reports scores, and restores the completed report', async () => {
  const answers = ['Первый ответ', 'Второй ответ', 'Третий ответ']
  const scores = [0, 75, 100]
  const feedback = ['<strong>Разбор 1</strong>\n**Совет**', 'Разбор 2', 'Разбор 3']
  const answered = serverQuestions.map((question, index) => ({
    ...question,
    answer: answers[index],
    feedback: feedback[index],
    score: scores[index],
  }))
  const completed = {
    ...serverSession,
    status: 'completed',
    current_position: 0,
    average_score: 58.333333,
    questions: answered,
  }
  const { fetch, restore } = mockServer()
  const progress = jest.fn()
  window.addEventListener('skillsprint:progress', progress)
  let releaseFeedback!: (value: Response) => void
  const firstFeedback = new Promise<Response>((resolve) => {
    releaseFeedback = resolve
  })
  fetch
    .mockResolvedValueOnce(response(null, 404))
    .mockResolvedValueOnce(response(serverSession, 201))
    .mockReturnValueOnce(firstFeedback)
    .mockResolvedValueOnce(
      response({
        ...serverSession,
        current_position: 3,
        questions: [...answered.slice(0, 2), thirdServerQuestion],
      }),
    )
    .mockResolvedValueOnce(response(completed))
    .mockResolvedValueOnce(response(completed))
  try {
    const { instance, target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    await click(target, 'Начать интервью')
    expect(target.textContent).toContain('GigaChat')
    expect(fetch.mock.calls[1]).toEqual([
      '/api/go/interview-sessions',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-SkillSprint-Request': '1' },
        body: '{}',
      }),
    ])

    for (const [index, question] of serverQuestions.entries()) {
      expect(target.textContent).toContain(question.text)
      expect(target.querySelector('em')).toBeNull()
      expect(target.textContent).toContain(`Вопрос ${index + 1} из 3`)
      const field = typeAnswer(target, answers[index]!)
      enter(field)
      if (index === 0) {
        await flushUi()
        expect(field.readOnly).toBe(true)
        expect(target.querySelector('button[aria-busy="true"]')?.textContent).toContain(
          'Готовим разбор…',
        )
        expect(progress).not.toHaveBeenCalled()
        enter(field)
        expect(fetch).toHaveBeenCalledTimes(3)
        releaseFeedback(
          response({
            ...serverSession,
            current_position: 2,
            questions: [answered[0], secondServerQuestion, thirdServerQuestion],
          }),
        )
      }
      await jest.advanceTimersByTimeAsync(0)
      expect(fetch.mock.calls[index + 2]).toEqual([
        '/api/go/interview-sessions/9/answers',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ question_id: question.id, answer: answers[index] }),
        }),
      ])
      expect(progress).toHaveBeenCalledTimes(index + 1)
      expect(target.textContent).toContain(`Оценка · ${scores[index]} из 100`)
      expect(target.textContent).toContain(feedback[index])
      expect(target.querySelector('section strong')).toBeNull()
      await click(target, index === 2 ? 'Посмотреть итог' : 'Следующий вопрос')
    }

    expect(target.textContent).toContain('Итоги тренировки')
    expect(target.textContent).toContain('Отвечено · 3 из 3')
    expect(target.textContent).toMatch(/Средняя оценка ·\s*58,3 из 100/)
    const report = [...target.querySelectorAll('article')]
    expect(report).toHaveLength(3)
    for (const [index, item] of report.entries()) {
      expect(item.querySelector('h3')?.textContent).toContain(serverQuestions[index]?.text)
      expect(item.querySelector('blockquote')?.textContent).toBe(answers[index])
      expect(item.querySelector('details p')?.textContent).toBe(feedback[index])
      expect(item.querySelector('details strong')).toBeNull()
      expect(item.textContent).toContain(`Оценка · ${scores[index]} из 100`)
    }
    await instance.unmount()
    mountServer(target)
    await jest.advanceTimersByTimeAsync(0)
    expect(fetch.mock.calls[5]?.[0]).toBe('/api/go/interview-sessions/latest')
    expect(target.querySelectorAll('article')).toHaveLength(3)
    expect(target.textContent).toMatch(/Средняя оценка ·\s*58,3 из 100/)
    expect(progress).toHaveBeenCalledTimes(3)
  } finally {
    window.removeEventListener('skillsprint:progress', progress)
    restore()
  }
})

test('shows a structured review and saves its topic from the interview or report', async () => {
  const { fetch, restore } = mockServer()
  const question = {
    ...firstServerQuestion,
    answer: 'Мой ответ',
    feedback: 'Уточни, в какой момент создаётся лексическое окружение.',
    score: 70,
    review: {
      verdict: 'partial',
      topic: 'Замыкания в JavaScript',
      explanation: 'Замыкание сохраняет доступ к переменным окружающей области.',
      code: 'const read = () => value < 2',
      sources: [
        {
          title: 'Замыкания',
          publisher: 'MDN',
          url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Closures',
        },
      ],
    },
  }
  const completed = {
    ...serverSession,
    status: 'completed',
    current_position: 0,
    average_score: 70,
    questions: [question],
  }
  fetch
    .mockResolvedValueOnce(response({ ...serverSession, questions: [firstServerQuestion] }))
    .mockResolvedValueOnce(response(completed))
    .mockResolvedValueOnce(response(null, 500))
    .mockResolvedValueOnce(response({ plan_task_id: 21 }))
    .mockResolvedValueOnce(
      response({
        ...completed,
        questions: [{ ...question, plan_task_id: 21 }],
      }),
    )
  try {
    const { instance, target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    const input = target.querySelector('textarea')!
    input.value = 'Мой ответ'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await click(target, 'Отправить')

    expect(target.querySelector('[data-verdict]')?.textContent?.trim()).toBe('Частично верно')
    expect(target.textContent).toContain(question.feedback)
    const details = target.querySelector('details')!
    expect(details.querySelector('summary')?.textContent?.trim()).toBe('Разобрать подробнее')
    expect(details.querySelector('code')?.textContent).toBe(question.review.code)
    expect(target.querySelector('a')?.href).toBe(question.review.sources[0].url)
    await click(target, 'Добавить в план')
    expect(target.querySelector('[role="alert"]')?.textContent).toContain('Не удалось сохранить')
    await click(target, 'Посмотреть итог')
    await click(target, 'Добавить в план')
    expect(fetch.mock.calls.slice(2, 4)).toEqual(
      Array.from({ length: 2 }, () => [
        '/api/go/interview-sessions/9/plan-topics/11',
        expect.objectContaining({ method: 'PUT', headers: { 'X-SkillSprint-Request': '1' } }),
      ]),
    )
    expect(target.querySelector('article [role="status"]')?.textContent).toContain(
      'Добавлено в план',
    )

    await instance.unmount()
    mountServer(target)
    await jest.advanceTimersByTimeAsync(0)
    expect(target.querySelector('article [role="status"]')?.textContent).toContain(
      'Добавлено в план',
    )
    expect(target.textContent).not.toContain('Добавить в план')
  } finally {
    restore()
  }
})

test.each([0, null])('shows a completed GigaChat session with average score %s', async (score) => {
  const { fetch, restore } = mockServer()
  fetch.mockResolvedValueOnce(
    response({
      ...serverSession,
      status: 'completed',
      current_position: 0,
      average_score: score,
      questions: serverQuestions.map((question) => ({ ...question, answer: 'Ответ', score })),
    }),
  )
  try {
    const { target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    expect(target.textContent).toContain('GigaChat')
    if (score === null) {
      expect(target.textContent).toContain('Средняя оценка недоступна.')
      expect(target.textContent).toContain('Нет оценки за ответ.')
      expect(target.textContent).not.toContain('из 100')
    } else {
      expect(target.textContent).toMatch(/Средняя оценка ·\s*0 из 100/)
      expect(target.textContent).toContain('Оценка · 0 из 100')
    }
  } finally {
    restore()
  }
})

test.each(['/api/go', 'http://localhost:8080/api/browser'])(
  'recovers an accepted answer after a network failure and restores the next question via %s',
  async (apiBaseUrl) => {
    const accepted = {
      ...serverSession,
      current_position: 2,
      questions: [
        { ...firstServerQuestion, answer: 'Мой ответ', feedback: 'Ответ разобран', score: 0 },
        secondServerQuestion,
        thirdServerQuestion,
      ],
    }
    const { fetch, restore } = mockServer()
    fetch
      .mockResolvedValueOnce(response(serverSession))
      .mockRejectedValueOnce(new TypeError('Network failure'))
      .mockResolvedValueOnce(response(accepted))
      .mockResolvedValueOnce(response(accepted))
    try {
      const { instance, target } = mountServer(undefined, apiBaseUrl)
      await jest.advanceTimersByTimeAsync(0)
      expect(target.textContent).toContain('Backend · Junior → Middle')
      enter(typeAnswer(target, 'Мой ответ'))
      await jest.advanceTimersByTimeAsync(0)
      expect(fetch.mock.calls.map(([path]) => path)).toEqual([
        `${apiBaseUrl}/interview-sessions/latest`,
        `${apiBaseUrl}/interview-sessions/9/answers`,
        `${apiBaseUrl}/interview-sessions/9`,
      ])
      expect(fetch.mock.calls[0]?.[1]).toMatchObject({ credentials: 'include' })
      expect(fetch.mock.calls[1]?.[1]).toMatchObject({
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-SkillSprint-Request': '1' },
        body: JSON.stringify({ question_id: 11, answer: 'Мой ответ' }),
      })
      expect(target.textContent).toContain('Ответ разобран')
      expect(target.textContent).toContain('Оценка · 0 из 100')
      await instance.unmount()

      mountServer(target, apiBaseUrl)
      await jest.advanceTimersByTimeAsync(0)
      expect(fetch.mock.calls[3]?.[0]).toBe(`${apiBaseUrl}/interview-sessions/latest`)
      expect(target.textContent).toContain('Второй вопрос')
      expect(input(target).value).toBe('')
    } finally {
      restore()
    }
  },
)

test('saves the required goal, completes server demo without a score, and starts a new session', async () => {
  const demo = { ...serverSession, mode: 'demo', questions: [firstServerQuestion] }
  const completed = {
    ...demo,
    status: 'completed',
    current_position: 0,
    questions: [{ ...firstServerQuestion, answer: 'Мой ответ', feedback: 'Ответ сохранён' }],
  }
  const { fetch, restore } = mockServer()
  fetch
    .mockResolvedValueOnce(response(null, 404))
    .mockResolvedValueOnce(response(null, 409))
    .mockResolvedValueOnce(response(null, 400))
    .mockResolvedValueOnce({ ok: true, status: 204 } as Response)
    .mockResolvedValueOnce(response(demo, 201))
    .mockResolvedValueOnce(response(completed))
    .mockResolvedValueOnce(response({ ...demo, id: 10 }, 201))
  try {
    const { target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    await selectQuestionCount(target, 1)
    await click(target, 'Начать интервью')
    expect(target.textContent).toContain('Цель подготовки')
    const date = target.querySelector<HTMLInputElement>('input[type=date]')!
    const hint = document.getElementById(date.getAttribute('aria-describedby') ?? '')
    expect(hint?.textContent).toContain('Выбери сегодняшнюю дату или более позднюю.')
    date.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    expect(fetch).toHaveBeenCalledTimes(2)
    date.value = '2005-03-13'
    date.dispatchEvent(new Event('input', { bubbles: true }))
    await click(target, 'Сохранить цель')
    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      'Выбери сегодняшнюю дату собеседования или более позднюю.',
    )
    date.value = '2099-01-01'
    date.dispatchEvent(new Event('input', { bubbles: true }))
    await click(target, 'Сохранить цель')
    expect(fetch.mock.calls[3]?.[0]).toBe('/api/go/goal')
    expect(fetch.mock.calls[3]?.[1]?.body).toContain('"interview_date":"2099-01-01"')
    await click(target, 'Начать интервью')
    expect(fetch.mock.calls[4]?.[1]?.body).toBe('{"count":1}')
    enter(input(target))
    await flushUi()
    expect(target.textContent).toContain('Напиши ответ')
    enter(typeAnswer(target, 'Мой ответ'))
    await jest.advanceTimersByTimeAsync(0)
    expect(target.textContent).toContain('Ответ сохранён')
    expect(target.textContent).not.toContain('Оценка ·')
    await click(target, 'Посмотреть итог')
    expect(target.textContent).toContain('Демо-интервью пройдено без AI-оценки')
    await click(target, 'Пройти ещё раз')
    expect(input(target).value).toBe('')
  } finally {
    restore()
  }
})

test.each([
  [502, 'Сервис интервью временно недоступен'],
  [503, 'Сервис AI временно недоступен'],
  [504, 'Сервер не успел ответить'],
])(
  'keeps the original draft and checks the same session again before retrying HTTP %s',
  async (status, message) => {
    const draft = '  Черновик\nответа  '
    const { fetch, restore } = mockServer()
    fetch
      .mockResolvedValueOnce(response(null, 401))
      .mockResolvedValueOnce(response(serverSession))
      .mockResolvedValueOnce(response(null, status))
      .mockResolvedValueOnce(response(null, 504))
      .mockResolvedValueOnce(response(serverSession))
      .mockResolvedValueOnce(response(serverSession))
      .mockResolvedValueOnce(response(null, 400))
    try {
      const { target } = mountServer()
      await jest.advanceTimersByTimeAsync(0)
      expect(target.textContent).toContain('Вход истёк')
      await click(target, 'Повторить загрузку')
      enter(typeAnswer(target, draft))
      await jest.advanceTimersByTimeAsync(0)
      expect(target.textContent).toContain('Сервер не успел ответить')
      await click(target, 'Проверить отправку ответа')
      expect(input(target).value).toBe(draft)
      expect(target.textContent).toContain(message)
      expect(fetch).toHaveBeenCalledTimes(5)
      enter(input(target))
      await jest.advanceTimersByTimeAsync(0)
      expect(input(target).value).toBe(draft)
      expect(target.textContent).toContain('Проверь поля формы')
      expect(
        fetch.mock.calls.slice(2).map(([path, options]) => [path, options?.method ?? 'GET']),
      ).toEqual([
        ['/api/go/interview-sessions/9/answers', 'POST'],
        ['/api/go/interview-sessions/9', 'GET'],
        ['/api/go/interview-sessions/9', 'GET'],
        ['/api/go/interview-sessions/9', 'GET'],
        ['/api/go/interview-sessions/9/answers', 'POST'],
      ])
      expect(fetch.mock.calls[6]?.[1]?.body).toBe(
        JSON.stringify({ question_id: 11, answer: draft.trim() }),
      )
    } finally {
      restore()
    }
  },
)

test('shows an answer accepted after the first check without sending it a second time', async () => {
  const accepted = {
    ...serverSession,
    current_position: 2,
    questions: [
      { ...firstServerQuestion, answer: 'Черновик', feedback: 'Ответ сохранён', score: 0 },
      secondServerQuestion,
      thirdServerQuestion,
    ],
  }
  const { fetch, restore } = mockServer()
  fetch
    .mockResolvedValueOnce(response(serverSession))
    .mockResolvedValueOnce(response(null, 502))
    .mockResolvedValueOnce(response(serverSession))
    .mockResolvedValueOnce(response(accepted))
  try {
    const { target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    enter(typeAnswer(target, ' Черновик '))
    await jest.advanceTimersByTimeAsync(0)
    expect(input(target).value).toBe(' Черновик ')
    enter(input(target))
    await jest.advanceTimersByTimeAsync(0)
    expect(target.textContent).toContain('Ответ сохранён')
    expect(target.querySelector('[role="alert"]')).toBeNull()
    expect(fetch.mock.calls.map(([path, options]) => [path, options?.method ?? 'GET'])).toEqual([
      ['/api/go/interview-sessions/latest', 'GET'],
      ['/api/go/interview-sessions/9/answers', 'POST'],
      ['/api/go/interview-sessions/9', 'GET'],
      ['/api/go/interview-sessions/9', 'GET'],
    ])
  } finally {
    restore()
  }
})

test('shows a 502 when starting and waits for an explicit retry before creating a session', async () => {
  const { fetch, restore } = mockServer()
  fetch
    .mockResolvedValueOnce(response(null, 404))
    .mockResolvedValueOnce(response(null, 502))
    .mockResolvedValueOnce(response(null, 404))
    .mockResolvedValueOnce(response(serverSession, 201))
  try {
    const { target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    await click(target, 'Начать интервью')
    await jest.advanceTimersByTimeAsync(1000)
    expect(target.querySelector('[role="alert"]')?.textContent).toContain(
      'Сервис интервью временно недоступен',
    )
    expect(fetch.mock.calls.map(([path, options]) => [path, options?.method ?? 'GET'])).toEqual([
      ['/api/go/interview-sessions/latest', 'GET'],
      ['/api/go/interview-sessions', 'POST'],
      ['/api/go/interview-sessions/latest', 'GET'],
    ])
    await click(target, 'Начать интервью')
    expect(fetch.mock.calls[3]).toEqual([
      '/api/go/interview-sessions',
      expect.objectContaining({ method: 'POST', body: '{}' }),
    ])
    expect(target.textContent).toContain('Первый вопрос')
  } finally {
    restore()
  }
})

test('uses the latest session after a timeout on start and can leave a missing session', async () => {
  const { fetch, restore } = mockServer()
  fetch
    .mockResolvedValueOnce(response(null, 404))
    .mockResolvedValueOnce(response(null, 504))
    .mockResolvedValueOnce(response(serverSession))
    .mockResolvedValueOnce(response(null, 409))
    .mockResolvedValueOnce(response(null, 404))
    .mockResolvedValueOnce(response(null, 404))
  try {
    const { target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    await click(target, 'Начать интервью')
    expect(target.textContent).toContain('Первый вопрос')
    expect(fetch.mock.calls[2]?.[0]).toBe('/api/go/interview-sessions/latest')
    enter(typeAnswer(target, 'Черновик'))
    await jest.advanceTimersByTimeAsync(0)
    expect(target.textContent).toContain('Сессия недоступна')
    await click(target, 'Повторить загрузку')
    expect(target.textContent).toContain('Начать интервью')
  } finally {
    restore()
  }
})

test('shows server and invalid response errors and can retry loading the interview', async () => {
  const { fetch, restore } = mockServer()
  const invalidJson = response(null)
  invalidJson.json = async () => {
    throw new SyntaxError('Expected JSON')
  }
  fetch
    .mockResolvedValueOnce(response(null, 500))
    .mockResolvedValueOnce(invalidJson)
    .mockResolvedValueOnce(response({ ...serverSession, current_position: 0 }))
    .mockResolvedValueOnce(response(serverSession))
  try {
    const { target } = mountServer()
    await jest.advanceTimersByTimeAsync(0)
    expect(target.textContent).toContain('Сервер не смог обработать запрос')

    await click(target, 'Повторить загрузку')
    expect(target.textContent).toContain('Сервер прислал данные в неожиданном формате')
    await click(target, 'Повторить загрузку')
    expect(target.textContent).toContain('Сервер прислал данные в неожиданном формате')

    await click(target, 'Повторить загрузку')
    expect(target.textContent).toContain('Первый вопрос')
  } finally {
    restore()
  }
})
