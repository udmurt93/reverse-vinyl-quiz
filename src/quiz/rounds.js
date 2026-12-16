const TONEARM_SVG = `
<svg class="tonearm" data-tonearm viewBox="0 0 140 260" aria-hidden="true" focusable="false">
  <g class="tonearm__base">
    <circle cx="44" cy="44" r="25" />
    <circle cx="44" cy="44" r="16" />
    <circle cx="44" cy="44" r="3" />
  </g>
  <g class="tonearm__lift">
    <rect x="74" y="30" width="26" height="7" rx="3" />
    <rect x="84" y="20" width="6" height="17" rx="2" />
  </g>
  <g class="tonearm__arm" transform="rotate(-14 44 44)">
    <rect class="tonearm__weight" x="27" y="6" width="34" height="22" rx="4" />
    <rect class="tonearm__tube" x="41" y="24" width="6" height="184" rx="1" />
    <path class="tonearm__shell" d="M33 198h22l4 22h-30z" />
    <rect class="tonearm__cartridge" x="36" y="220" width="16" height="10" rx="1" />
    <path class="tonearm__needle" d="M44 230v13" />
  </g>
</svg>`

const REPLAY_ICON = `
<svg class="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
  <path d="M20 12a8 8 0 1 1-2.34-5.66" />
  <path d="M20 4v5h-5" />
</svg>`

function sideFor(index, total) {
  return index < Math.ceil(total / 2) ? 'A' : 'B'
}

function roundMarkup(track, index, total) {
  const number = String(index + 1).padStart(2, '0')
  const totalStr = String(total).padStart(2, '0')
  const side = sideFor(index, total)
  const nextLabel = index === total - 1 ? 'К итогам' : 'Следующий раунд'
  const titleId = `round-${index + 1}-title`

  return `
  <section class="round" id="round-${index + 1}" data-round="${index + 1}" data-state="idle"
           aria-labelledby="${titleId}">
    <header class="round__header">
      <p class="round__kicker">РАУНД ${number} / ${totalStr} · СТОРОНА ${side}</p>
      <p class="round__score" data-round-score aria-live="polite">СЧЁТ 0 / ${total}</p>
    </header>

    <div class="round__stage">
      <div class="sleeve" aria-hidden="true">
        <span class="sleeve__top">СТУДИЯ 33⅓ · СЕАНС 01</span>
        <span class="sleeve__num">${number}</span>
        <span class="sleeve__bottom">СЕКРЕТНАЯ ЗАПИСЬ<br />НЕ ДЛЯ ЭФИРА</span>
        <span class="sleeve__window"></span>
      </div>

      <div class="turntable" data-turntable aria-hidden="true">
        <div class="vinyl" data-vinyl>
          <div class="vinyl__label vinyl__label--secret" data-label>
            <span class="vinyl__label-top">СЕКРЕТНАЯ ЗАПИСЬ</span>
            <span class="vinyl__label-question" aria-hidden="true">?</span>
            <span class="vinyl__label-bottom">33⅓ RPM · МОНО</span>
          </div>
        </div>
        ${TONEARM_SVG}
      </div>

      <div class="vu-meter" data-vu aria-hidden="true"></div>

      <button class="btn btn--secondary round__replay" data-replay type="button">
        ${REPLAY_ICON}
        <span data-replay-label>Повторить отрывок</span>
      </button>

      <p class="round__status" data-status aria-live="polite">СЛУШАЕМ РЕВЕРС…</p>
      <span class="round__demo" data-demo hidden>ДЕМО-ЗАПИСЬ</span>
    </div>

    <div class="round__panel">
      <h2 id="${titleId}" class="round__title">Что звучит наоборот?</h2>
      <p class="round__helper">Слушайте и угадывайте: варианты откроются по кнопке «Подсказка».</p>
      <div class="round__hint-row">
        <button
          class="btn btn--secondary round__hint"
          data-hint
          type="button"
          aria-controls="round-${index + 1}-answers"
          aria-expanded="false"
        >
          <svg class="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <circle cx="12" cy="12" r="9" />
            <path d="M9.6 9.2a2.5 2.5 0 1 1 3.4 2.3c-.8.4-1 1-1 1.8" />
            <path d="M12 17h.01" />
          </svg>
          <span data-hint-label>Показать подсказку</span>
        </button>
      </div>
      <ol
        class="answers"
        id="round-${index + 1}-answers"
        data-answers
        aria-labelledby="${titleId}"
        hidden
      ></ol>
      <div class="round__verdict" data-verdict-group role="group" aria-label="Вердикт ведущего">
        <span class="round__verdict-label" aria-hidden="true">ВЕРДИКТ ВЕДУЩЕГО</span>
        <div class="round__verdict-actions">
          <button
            class="btn btn--primary round__verdict-btn"
            data-verdict-btn="correct"
            type="button"
          >
            Верно · +1
          </button>
          <button
            class="btn btn--secondary round__verdict-btn"
            data-verdict-btn="wrong"
            type="button"
          >
            Мимо
          </button>
        </div>
      </div>
    </div>

    <div class="round__footer">
      <button class="btn btn--secondary round__next" data-next type="button" hidden>
        <span>${nextLabel}</span>
        <svg class="btn__icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 5v14" />
          <path d="M6 13l6 6 6-6" />
        </svg>
      </button>
    </div>
  </section>`
}

/** Собирает HTML всех секций раундов из массива треков. */
export function renderRounds(tracks = []) {
  const total = tracks.length
  return tracks.map((track, index) => roundMarkup(track, index, total)).join('\n')
}
