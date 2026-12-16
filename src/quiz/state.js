/**
 * Состояние викторины без DOM и аудио (DESIGN.md, раздел 5.4).
 *
 * Форма состояния:
 *   { sound: { unlocked, muted }, activeRound, score,
 *     rounds: [{ status, chosen, revealed }], finished }
 *
 * События шины:
 *   round:active, round:answered, round:revealed, round:closed,
 *   score:change, quiz:finished, quiz:reset.
 */

const ROUND_STATUSES = new Set(['idle', 'reverse', 'braking', 'forward', 'revealed', 'closed'])
/** chosen для вердикта «Мимо»: не совпадает ни с одним индексом варианта. */
const WRONG_CHOICE = -1

export function createQuizState(tracks = []) {
  const list = Array.isArray(tracks) ? tracks : []
  const state = {
    sound: { unlocked: false, muted: false },
    activeRound: null,
    score: 0,
    rounds: list.map(() => ({
      status: 'idle',
      chosen: null,
      revealed: false,
    })),
    finished: false,
  }

  const listeners = new Set()

  function emit(type, payload = {}) {
    if (typeof type !== 'string' || !type) return
    const event = { type, ...payload }
    for (const fn of Array.from(listeners)) {
      try {
        fn(event)
      } catch {
        // ошибка подписчика не должна ломать состояние
      }
    }
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {}
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }

  function get() {
    return state
  }

  function correctIndexFor(index) {
    const track = list[index]
    return track && Number.isInteger(track.correctIndex) ? track.correctIndex : -1
  }

  function isCorrect(index, round = state.rounds[index]) {
    return Boolean(round && round.chosen != null && round.chosen === correctIndexFor(index))
  }

  /** Служебное обновление статуса раунда (без отдельного события). */
  function setStatus(index, status) {
    const round = state.rounds[index]
    if (!round || !ROUND_STATUSES.has(status)) return false
    round.status = status
    return true
  }

  /** Синхронизация звукового флага с AudioEngine. */
  function setSound(patch = {}) {
    if (!patch || typeof patch !== 'object') return state.sound
    if (typeof patch.unlocked === 'boolean') state.sound.unlocked = patch.unlocked
    if (typeof patch.muted === 'boolean') state.sound.muted = patch.muted
    return state.sound
  }

  /** activeRound = index; null снимает активный раунд (звук не играет). */
  function setActive(index) {
    if (index == null) {
      state.activeRound = null
      return
    }
    const round = state.rounds[index]
    if (!round) return
    state.activeRound = index
    if (round.chosen == null && (round.status === 'idle' || round.status === 'closed')) {
      round.status = 'reverse'
    }
    emit('round:active', { index })
  }

  /**
   * Вердикт ведущего по раунду. Повторный вердикт запрещён.
   * @param {number} index
   * @param {boolean} correct
   * @returns {{correct: boolean, correctIndex: number, duplicate?: boolean}}
   */
  function judge(index, correct) {
    const round = state.rounds[index]
    const track = list[index]
    const correctIndex = correctIndexFor(index)
    if (!round || !track) return { correct: false, correctIndex: 0 }

    if (round.chosen != null) {
      return { correct: isCorrect(index, round), correctIndex, duplicate: true }
    }

    const verdict = Boolean(correct)
    round.chosen = verdict ? correctIndex : WRONG_CHOICE
    round.status = 'braking'
    if (verdict) state.score += 1

    emit('round:answered', {
      index,
      optionIndex: round.chosen,
      chosen: round.chosen,
      correct: verdict,
      correctIndex,
      score: state.score,
      manual: true,
    })
    if (verdict) emit('score:change', { score: state.score, delta: 1, index })

    return { correct: verdict, correctIndex }
  }

  /** Переход braking/forward → revealed (после показа ответа и факта). */
  function markRevealed(index) {
    const round = state.rounds[index]
    if (!round || round.chosen == null || round.revealed) return
    round.revealed = true
    round.status = 'revealed'
    emit('round:revealed', {
      index,
      chosen: round.chosen,
      correct: isCorrect(index, round),
      correctIndex: correctIndexFor(index),
      score: state.score,
    })
  }

  /** Закрытие раунда: уход из секции или конец воспроизведения. */
  function closeRound(index) {
    const round = state.rounds[index]
    if (!round) return
    const wasActive = state.activeRound === index
    if (wasActive) state.activeRound = null
    if (round.status === 'closed' && !wasActive) return
    round.status = 'closed'
    emit('round:closed', {
      index,
      chosen: round.chosen,
      revealed: round.revealed,
      correct: round.chosen != null ? isCorrect(index, round) : false,
    })
  }

  function finish() {
    if (state.finished) return
    state.finished = true
    emit('quiz:finished', { score: state.score, total: list.length })
  }

  function reset() {
    state.activeRound = null
    state.score = 0
    state.finished = false
    for (const round of state.rounds) {
      round.status = 'idle'
      round.chosen = null
      round.revealed = false
    }
    emit('quiz:reset', { total: list.length })
    emit('score:change', { score: 0, delta: 0 })
  }

  return {
    get,
    subscribe,
    emit,
    setActive,
    judge,
    markRevealed,
    closeRound,
    finish,
    reset,
    // служебные методы для main.js (не входят в минимальный контракт 5.4)
    setStatus,
    setSound,
  }
}
