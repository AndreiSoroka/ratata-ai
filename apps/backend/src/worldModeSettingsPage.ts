import { type WorldEmptyMode, worldEmptyModes } from '@my-game-ratata/contracts'

const modeLabels: Record<WorldEmptyMode, readonly [string, string]> = {
    online_ai: [
        'ИИ ждёт игрока',
        'Игровые действия и таймеры идут. ИИ планирует, пока кто-то в мире.',
    ],
    always: [
        'Мир живёт без игроков',
        'Игровые действия, таймеры и автономный ИИ продолжаются.',
    ],
    paused_when_empty: [
        'Мир на паузе без игроков',
        'Симуляция и игровые сроки продолжаются после входа игрока.',
    ],
}

export const worldModeSection = `
<section aria-labelledby="world-mode-title">
    <h2 id="world-mode-title">Настройки мира</h2>
    <form id="world-mode-form">
        <fieldset id="world-mode-options" class="world-modes" disabled>
            <legend>Когда в мире нет игроков</legend>
            ${worldEmptyModes
                .map((mode) => {
                    const [label, description] = modeLabels[mode]
                    return `
            <div class="world-mode-option">
                <input type="radio" name="mode" value="${mode}" id="${mode}" aria-describedby="${mode}-description">
                <label for="${mode}">${label}</label>
                <small class="hint" id="${mode}-description">${description}</small>
            </div>`
                })
                .join('')}
        </fieldset>
        <div class="actions">
            <button type="submit" id="world-mode-save" disabled>Сохранить</button>
            <button type="button" id="world-mode-retry" class="secondary" hidden>Повторить</button>
            <span id="world-mode-message" role="status">Загружаем режим мира…</span>
        </div>
    </form>
</section>`

export const worldModeSettingsScript = `
const form = document.getElementById('world-mode-form')
const options = document.getElementById('world-mode-options')
const selection = form.elements.namedItem('mode')
const save = document.getElementById('world-mode-save')
const retry = document.getElementById('world-mode-retry')
const message = document.getElementById('world-mode-message')
const modes = new Set(Array.from(selection, (radio) => radio.value))
let savedMode

function showMessage(text, error = false) {
    message.textContent = text
    message.dataset.error = String(error)
}

function updateSaveButton() {
    save.disabled = options.disabled || !selection.value || selection.value === savedMode
}

async function requestMode(init) {
    const response = await fetch('/api/world-mode', {
        ...init,
        signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error('World mode request failed')
    const { mode } = await response.json()
    if (!modes.has(mode)) throw new Error('Invalid world mode')
    savedMode = mode
    selection.value = mode
}

async function loadMode() {
    retry.hidden = true
    showMessage('Загружаем режим мира…')
    try {
        await requestMode()
        options.disabled = false
        showMessage('')
    } catch {
        showMessage('Не удалось загрузить режим мира.', true)
        retry.hidden = false
    }
}

retry.addEventListener('click', loadMode)
options.addEventListener('change', () => {
    showMessage('')
    updateSaveButton()
})
form.addEventListener('submit', async (event) => {
    event.preventDefault()
    if (save.disabled) return
    const mode = selection.value
    options.disabled = true
    updateSaveButton()
    showMessage('Сохраняем…')
    try {
        await requestMode({
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ mode }),
        })
        showMessage('Сохранено')
    } catch {
        showMessage('Не удалось сохранить режим мира.', true)
    } finally {
        options.disabled = false
        updateSaveButton()
    }
})

void loadMode()
`
