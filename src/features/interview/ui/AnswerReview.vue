<script setup lang="ts">
import { inject } from 'vue'
import {
  ArrowUpRight,
  BookOpen,
  BookmarkPlus,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleX,
} from '@lucide/vue'
import { cssKey } from '../../../shared/styles/context'
import type { AnswerReview } from '../model/types'
import { createReviewStyles } from './review-styles'

defineProps<{
  review: AnswerReview
  feedback: string
  score: number | null
  saved: boolean
  saving?: boolean
  saveError?: string
}>()
defineEmits<{ save: [] }>()

const css = inject(cssKey)
if (!css) throw new Error('Interview styles must be provided by mount')
const s = createReviewStyles(css)
const verdicts = {
  correct: { label: 'Верно', icon: CircleCheck },
  partial: { label: 'Частично верно', icon: CircleAlert },
  incorrect: { label: 'Неверно', icon: CircleX },
  ungraded: { label: 'Без оценки', icon: CircleHelp },
}
</script>

<template>
  <div :class="s.review">
    <div :class="s.header">
      <span :class="s.verdict" :data-verdict="review.verdict">
        <component :is="verdicts[review.verdict].icon" :size="16" aria-hidden="true" />
        {{ verdicts[review.verdict].label }}
      </span>
      <span v-if="score !== null" :class="s.score">Оценка · {{ score }} из 100</span>
    </div>

    <p :class="s.summary">{{ feedback }}</p>

    <details :class="s.details">
      <summary>
        <span>Разобрать подробнее</span>
        <ChevronDown :size="16" aria-hidden="true" />
      </summary>
      <div :class="s.explanation">
        <p>{{ review.explanation }}</p>
        <pre
          v-if="review.code"
          tabindex="0"
          aria-label="Пример кода"
        ><code>{{ review.code }}</code></pre>
      </div>
    </details>

    <div :class="s.docs">
      <strong>Документация</strong>
      <ul v-if="review.sources.length" :class="s.sources">
        <li v-for="source in review.sources" :key="source.url">
          <a :href="source.url" target="_blank" rel="noopener noreferrer">
            <BookOpen :size="17" aria-hidden="true" />
            <span>
              <span>{{ source.title }}</span>
              <small>{{ source.publisher }}</small>
            </span>
            <ArrowUpRight :size="16" aria-hidden="true" />
          </a>
        </li>
      </ul>
      <p v-else :class="s.score">Для этой темы пока нет ссылки в каталоге.</p>
    </div>

    <div :class="s.save">
      <div :class="s.topic">
        <span :class="s.score">Тема на повторение</span>
        <strong>{{ review.topic }}</strong>
      </div>
      <button
        type="button"
        :class="s.saveButton"
        :aria-disabled="saved || saving"
        :aria-busy="saving"
        :tabindex="saved ? -1 : undefined"
        :data-saved="saved"
        @click="!saved && !saving && $emit('save')"
      >
        <Check v-if="saved" :size="16" aria-hidden="true" />
        <BookmarkPlus v-else :size="16" aria-hidden="true" />
        {{ saved ? 'Добавлено в план' : saving ? 'Сохраняем…' : 'Добавить в план' }}
      </button>
      <span :class="s.status" role="status">{{ saved ? 'Добавлено в план' : '' }}</span>
      <p v-if="saveError" :class="s.error" role="alert">{{ saveError }}</p>
    </div>
  </div>
</template>
