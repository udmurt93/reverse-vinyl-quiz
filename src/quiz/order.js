/**
 * Одноразовая случайная перестановка треков викторины.
 * Порядок id хранится в localStorage и переиспользуется при следующих заходах;
 * заново перемешивается только если сохранённого порядка нет или набор треков изменился.
 */

const STORAGE_KEY = 'reverse-vinyl-quiz:track-order:v1'

/** Случайное целое из [0, maxExclusive): crypto без смещения по модулю. */
function randomIndex(maxExclusive) {
  const cryptoApi = globalThis.crypto
  if (cryptoApi?.getRandomValues) {
    const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive
    const buffer = new Uint32Array(1)
    do {
      cryptoApi.getRandomValues(buffer)
    } while (buffer[0] >= limit)
    return buffer[0] % maxExclusive
  }
  return Math.floor(Math.random() * maxExclusive)
}

/** Перемешивание Фишера — Йетса: все перестановки равновероятны. */
function shuffleIds(ids) {
  const order = ids.slice()
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = randomIndex(i + 1)
    const current = order[i]
    order[i] = order[j]
    order[j] = current
  }
  return order
}

/** Сохранённый порядок годится, только если это полная перестановка текущих id. */
function isCompleteOrder(order, ids) {
  if (!Array.isArray(order) || order.length !== ids.length) return false
  const remaining = new Set(ids)
  for (const id of order) {
    if (typeof id !== 'string' || !remaining.has(id)) return false
    remaining.delete(id)
  }
  return remaining.size === 0
}

function getStorage() {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function loadOrder(storage, ids) {
  if (!storage) return null
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return isCompleteOrder(parsed, ids) ? parsed : null
  } catch {
    return null
  }
}

function saveOrder(storage, order) {
  if (!storage) return
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(order))
  } catch {
    // Приватный режим или переполнение хранилища: порядок останется случайным до перезагрузки.
  }
}

/**
 * Возвращает треки в сохранённом случайном порядке или один раз перемешивает
 * и запоминает новый порядок.
 * @template {{id: string}} T
 * @param {T[]} sourceTracks
 * @returns {T[]}
 */
export function orderTracks(sourceTracks = []) {
  const source = Array.isArray(sourceTracks) ? sourceTracks : []
  if (source.length < 2) return source.slice()

  const ids = source.map((track) => track.id)
  const storage = getStorage()
  let order = loadOrder(storage, ids)

  if (!order) {
    order = shuffleIds(ids)
    saveOrder(storage, order)
  }

  const byId = new Map(source.map((track) => [track.id, track]))
  return order.map((id) => byId.get(id))
}
