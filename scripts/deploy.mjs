/**
 * Публикация production-сборки на GitHub Pages через ветку gh-pages.
 * Не требует дополнительных npm-зависимостей: только Node.js, npm и git.
 *
 * Использование: npm run deploy
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const isWindows = process.platform === 'win32'
const PAGES_BRANCH = 'gh-pages'

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    shell: isWindows,
    ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`Команда завершилась с кодом ${result.status}: ${command} ${args.join(' ')}`)
  }
  return result
}

function capture(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    shell: isWindows,
    ...options,
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || `Команда завершилась с кодом ${result.status}: ${command}`)
  }
  return result.stdout.trim()
}

function hasGhAuth() {
  const result = spawnSync('gh', ['auth', 'status'], { stdio: 'ignore' })
  return !result.error && result.status === 0
}

console.log('1/3 Сборка проекта…')
run('npm', ['run', 'build'], { cwd: root, shell: isWindows })

const distDir = join(root, 'dist')
const remote = capture('git', ['remote', 'get-url', 'origin'], { cwd: root, shell: false })
const stage = mkdtempSync(join(tmpdir(), 'reverse-vinyl-quiz-pages-'))

try {
  console.log(`2/3 Подготовка ветки ${PAGES_BRANCH}…`)
  cpSync(distDir, stage, { recursive: true })
  // Отключает Jekyll на GitHub Pages, чтобы статика отдавалась как есть.
  writeFileSync(join(stage, '.nojekyll'), '')

  run('git', ['init', '-b', PAGES_BRANCH], { cwd: stage, shell: false })
  run('git', ['add', '-A'], { cwd: stage, shell: false })
  run(
    'git',
    [
      '-c',
      'user.name=Reverse Vinyl Quiz Deploy',
      '-c',
      'user.email=deploy@users.noreply.github.com',
      'commit',
      '-m',
      `Deploy ${new Date().toISOString()}`,
    ],
    { cwd: stage, shell: false },
  )

  console.log(`3/3 Публикация в ${remote}…`)
  const pushArgs = ['push', '--force', remote, `HEAD:${PAGES_BRANCH}`]
  const hasGh = hasGhAuth()
  const push = spawnSync(
    'git',
    hasGh
      ? [
          '-c',
          'credential.helper=',
          '-c',
          'credential.helper=!gh auth git-credential',
          ...pushArgs,
        ]
      : pushArgs,
    {
      cwd: stage,
      stdio: 'inherit',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    },
  )
  if (push.error) throw push.error
  if (push.status !== 0) {
    throw new Error(
      'Не удалось отправить ветку gh-pages. Проверьте доступ к репозиторию (git push или gh auth login).',
    )
  }
  console.log('Готово. GitHub Pages обновится в течение 1–2 минут.')
} finally {
  rmSync(stage, { recursive: true, force: true })
}
