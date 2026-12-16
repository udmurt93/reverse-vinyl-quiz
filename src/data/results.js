/**
 * Тиры сертификата (DESIGN.md, разделы 4.5 и 5.8).
 * Порядок — по убыванию min: первый подходящий тир и есть итоговый.
 */
export const tiers = [
  {
    min: 12,
    name: 'Главный звукорежиссёр',
    line: 'Слышит ленту насквозь и узнаёт трек с первой обратной ноты.',
  },
  {
    min: 9,
    name: 'Звукорежиссёр со стажем',
    line: 'Уверенно работает с плёнкой, иногда доверяется интуиции.',
  },
  {
    min: 6,
    name: 'Младший техник студии',
    line: 'Знает, где кнопка «пуск», и это уже половина дела.',
  },
  {
    min: 0,
    name: 'Первокурсник консерватории',
    line: 'Свежий слух и много энтузиазма — приходите на следующий сеанс.',
  },
]

/** Тексты экрана итогов и сертификата (DESIGN.md, разделы 4.5 и 6.3). */
export const certificateTexts = {
  kicker: 'ПРОТОКОЛ ПРОСЛУШИВАНИЯ № 001',
  title: 'СЕРТИФИКАТ',
  guest: 'Гость студии',
  intro: 'Настоящим подтверждается, что гость студии прослушал 12 записей в обратном направлении.',
  introWithScore: 'Настоящим подтверждается, что гость студии прослушал 12 записей в обратном направлении и набрал(а)',
  scoreUnit: 'из 12',
  signature: 'Главный звукорежиссёр',
  disclaimer: 'Оценка субъективна. Плёнка не пострадала.',
  serial: 'RVQ-2026-001',
  resetCta: 'Перевернуть пластинку и сыграть снова',
  returnCta: 'Вернуться к пропущенным',
  flipBackKicker: 'СТОРОНА B · ENCORE',
  missedMark: '—',
  correctMark: '✓',
  wrongMark: '✗',
}

/** Тир для итогового счёта 0..12. */
export function getTier(score) {
  const value = Number.isFinite(score) ? score : 0
  return tiers.find((tier) => value >= tier.min) ?? tiers[tiers.length - 1]
}

/** Дата сеанса в формате ДД.ММ.ГГГГ. */
export function formatCertificateDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(d.getTime())) return ''
  const day = String(d.getDate()).padStart(2, '0')
  const month = String(d.getMonth() + 1).padStart(2, '0')
  return `${day}.${month}.${d.getFullYear()}`
}

/**
 * Разбор ответов для сертификата.
 * Возвращает по строке на раунд:
 *   «01 · Кино — Группа крови · ✓»
 *   «02 · ABBA — Dancing Queen · ✗ (вы: …)»
 *   «03 · … — … · —»
 *
 * @param {{artist: string, title: string, options: {artist: string, title: string}[], correctIndex: number}[]} tracks
 * @param {{chosen: number|null}[]} rounds
 */
export function formatBreakdown(tracks = [], rounds = []) {
  return tracks.map((track, index) => {
    const number = String(index + 1).padStart(2, '0')
    const round = rounds[index] ?? {}
    const correctLabel = `${track.artist} — ${track.title}`
    const base = { index, number, correctLabel }

    if (round.chosen == null) {
      return {
        ...base,
        status: 'missed',
        correct: false,
        mark: certificateTexts.missedMark,
        chosenLabel: null,
        text: `${number} · ${correctLabel} · ${certificateTexts.missedMark}`,
      }
    }

    const option = track.options?.[round.chosen] ?? null
    const chosenLabel = option ? `${option.artist} — ${option.title}` : null

    if (round.chosen === track.correctIndex) {
      return {
        ...base,
        status: 'correct',
        correct: true,
        mark: certificateTexts.correctMark,
        chosenLabel,
        text: `${number} · ${correctLabel} · ${certificateTexts.correctMark}`,
      }
    }

    return {
      ...base,
      status: 'wrong',
      correct: false,
      mark: certificateTexts.wrongMark,
      chosenLabel,
      text: `${number} · ${correctLabel} · ${certificateTexts.wrongMark}${chosenLabel ? ` (вы: ${chosenLabel})` : ''}`,
    }
  })
}
