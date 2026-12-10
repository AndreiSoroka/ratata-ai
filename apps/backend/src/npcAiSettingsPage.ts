import { worldModeSection } from './worldModeSettingsPage'

// Self-contained local page; served with a strict CSP, so no inline script or style.

export function advancedSettingsHtml({
    worldMode,
    npcAi,
}: {
    worldMode: boolean
    npcAi: boolean
}): string {
    return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ratata · Дополнительные настройки</title>
<link rel="stylesheet" href="/settings.css">
${worldMode ? '<script type="module" src="/world-mode.js"></script>' : ''}
${npcAi ? '<script type="module" src="/settings.js"></script>' : ''}
</head>
<body>
<main>
    <h1>Дополнительные настройки</h1>
    ${worldMode ? worldModeSection : ''}
    ${npcAi ? npcAiSection : ''}
</main>
</body>
</html>
`
}

const npcAiSection = `
<section aria-labelledby="npc-ai-title">
    <h2 id="npc-ai-title">ИИ для NPC</h2>
    <p class="lead">Выберите, какие модели ведут диалоги и решения NPC. Изменения применяются к следующим ходам NPC сразу, и до старта мира, и во время игры.</p>
    <p id="world" class="world" role="status"></p>
    <form id="form">
        <div id="providers" class="providers"></div>
        <p class="hint">Если включено несколько провайдеров, NPC распределяются между ними по очереди: каждый персонаж ведёт свои разговоры через одну и ту же модель.</p>
        <div class="actions">
            <button type="submit" id="save" disabled>Сохранить</button>
            <span id="message" role="status"></span>
        </div>
    </form>
    <h3>Кто кем управляется</h3>
    <table>
        <thead><tr><th scope="col">NPC</th><th scope="col">Роль</th><th scope="col">ИИ</th></tr></thead>
        <tbody id="assignments"></tbody>
    </table>
</section>
`

export const advancedSettingsStyle = `
:root { color-scheme: dark; font: 15px/1.5 system-ui, sans-serif; background: #0f1a17; color: #eef7ee; }
main { max-width: 760px; margin: 0 auto; padding: 32px 20px 48px; }
h1 { margin: 0 0 8px; color: #e3cd9d; font-size: 1.8rem; }
h2 { margin: 32px 0 8px; font-size: 1.1rem; color: #e3cd9d; }
h3 { margin: 24px 0 8px; font-size: 1rem; color: #e3cd9d; }
.lead, .hint { color: #b8c9bd; margin: 0 0 16px; }
.world { padding: 8px 12px; border-radius: 4px; background: #1b2b26; }
.world-modes { min-inline-size: 0; display: grid; gap: 12px; margin: 0 0 12px; padding: 12px 16px; border: 1px solid #3a5148; border-radius: 6px; background: #15241f; }
.world-modes legend { padding-inline: 4px; }
.world-mode-option { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: 2px 8px; }
.world-mode-option input { margin: 4px 0 0; accent-color: #e3cd9d; }
.world-mode-option .hint { grid-column: 2; margin: 0; }
.world-mode-option label { cursor: pointer; }
.providers { display: grid; gap: 12px; margin-block: 16px; }
.provider { border: 1px solid #3a5148; border-radius: 6px; padding: 14px 16px; background: #15241f; display: grid; gap: 10px; }
.provider[data-active="true"] { border-color: #e3cd9d; }
.provider header { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; justify-content: space-between; }
.provider label.toggle { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 1.05rem; }
.fields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.fields label { display: grid; gap: 4px; font-size: 0.875rem; color: #b8c9bd; }
input[type="text"], select { font: inherit; padding: 6px 8px; border-radius: 4px; border: 1px solid #3a5148; background: #0f1a17; color: inherit; }
input[type="checkbox"] { inline-size: 18px; block-size: 18px; accent-color: #e3cd9d; }
button { font: inherit; padding: 6px 14px; border-radius: 4px; border: 1px solid #e3cd9d; background: #2b3a2f; color: #eef7ee; cursor: pointer; }
button.secondary { border-color: #3a5148; background: transparent; font-size: 0.875rem; padding: 3px 10px; }
button:disabled { opacity: 0.5; cursor: default; }
.status { font-size: 0.875rem; padding: 2px 8px; border-radius: 999px; background: #24332e; }
.status[data-state="ready"] { background: #23472f; }
.status[data-state="failed"], .status[data-state="missing"] { background: #4a2620; color: #ffb2a6; }
.reason { margin: 0; font-size: 0.875rem; color: #ffb2a6; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.actions [data-error="true"] { color: #ffb2a6; }
table { inline-size: 100%; border-collapse: collapse; font-size: 0.9rem; }
th, td { text-align: start; padding: 4px 8px; border-block-end: 1px solid #24332e; }
td:first-child { font-family: ui-monospace, monospace; }
@media (max-width: 560px) { .fields { grid-template-columns: 1fr; } }
`

export const npcAiSettingsScript = `
const worldText = {
    checking: 'Мир ждёт проверки ИИ. Выбор можно сделать уже сейчас.',
    ready: 'Мир запущен. Новый выбор применится к следующим ходам NPC.',
    ai_unavailable: 'Ни один выбранный ИИ не прошёл проверку. Мир повторит попытку через 30 секунд.',
}
const statusText = { checking: 'проверяется…', ready: 'работает', failed: 'проверка не прошла', missing: 'недоступен' }
const effortText = { config: 'как в конфигурации NPC', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max', ultra: 'ultra' }
const roleText = { city_coordinator: 'координатор города', companion: 'спутник', advisor: 'советник', necromancer: 'некромант' }

const form = document.getElementById('form')
const providersBox = document.getElementById('providers')
const message = document.getElementById('message')
const save = document.getElementById('save')
const cards = new Map()
let state
let dirty = false
let editVersion = 0
let writing = false
let requestId = 0
let appliedId = 0

function element(tag, props = {}, children = []) {
    const node = document.createElement(tag)
    Object.assign(node, props)
    for (const child of children) node.append(child)
    return node
}

function createCard({ name, label, models, efforts }) {
    const toggle = element('input', { type: 'checkbox', name: name + '.enabled' })
    const listId = name + '-models'
    const model = element('input', { type: 'text', name: name + '.model', required: true, spellcheck: false, autocomplete: 'off' })
    model.setAttribute('list', listId)
    const list = element('datalist', { id: listId }, models.map((value) => element('option', { value })))
    const effort = element('select', { name: name + '.reasoningEffort' }, efforts.map((value) =>
        element('option', { value, textContent: effortText[value] ?? value })))
    const status = element('span', { className: 'status' })
    const reason = element('p', { className: 'reason' })
    const recheck = element('button', { type: 'button', className: 'secondary', textContent: 'Проверить' })
    recheck.addEventListener('click', () => post('/api/check', { provider: name }, 'POST'))
    const card = element('fieldset', { className: 'provider' }, [
        element('header', {}, [
            element('label', { className: 'toggle' }, [toggle, label]),
            element('span', {}, [status, ' ', recheck]),
        ]),
        element('div', { className: 'fields' }, [
            element('label', {}, ['Модель', model, list]),
            element('label', {}, ['Reasoning', effort]),
        ]),
        reason,
    ])
    providersBox.append(card)
    return { card, toggle, model, effort, status, reason, recheck }
}

function renderProviders() {
    for (const provider of state.providers) {
        if (!cards.has(provider.name)) cards.set(provider.name, createCard(provider))
        const { card, toggle, model, effort, status, reason, recheck } = cards.get(provider.name)
        const missing = provider.status.state === 'missing'
        card.dataset.active = String(provider.active)
        status.dataset.state = provider.status.state
        status.textContent = statusText[provider.status.state]
        reason.hidden = !provider.status.reason
        reason.textContent = provider.status.reason ?? ''
        toggle.disabled = missing
        recheck.disabled = writing || missing || provider.status.state === 'checking'
        if (dirty) continue
        toggle.checked = provider.choice.enabled
        if (model.value !== provider.choice.model) model.value = provider.choice.model
        effort.value = provider.choice.reasoningEffort
    }
    save.disabled = writing || !state.providers.length
}

function renderAssignments() {
    const labels = Object.fromEntries(state.providers.map((provider) => [provider.name, provider.label]))
    document.getElementById('assignments').replaceChildren(...state.assignments.map((row) => element('tr', {}, [
        element('td', { textContent: row.actorId }),
        element('td', { textContent: roleText[row.role] ?? row.role }),
        element('td', { textContent: row.provider ? labels[row.provider] : '—' }),
    ])))
}

function render(next) {
    state = next
    document.getElementById('world').textContent = worldText[state.world]
    renderProviders()
    renderAssignments()
}

function selection() {
    const data = new FormData(form)
    return Object.fromEntries(state.providers.map((provider) => [provider.name, {
        enabled: data.get(provider.name + '.enabled') === 'on',
        model: String(data.get(provider.name + '.model') ?? '').trim(),
        reasoningEffort: String(data.get(provider.name + '.reasoningEffort')),
    }]))
}

async function post(path, body, method) {
    if (!state || writing) return
    const submittedVersion = editVersion
    writing = true
    // A poll started before this write must never restore its old selection or status.
    appliedId = ++requestId
    renderProviders()
    message.textContent = ''
    message.dataset.error = 'false'
    try {
        const response = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })
        const result = await response.json()
        if (!response.ok) throw new Error(result.error ?? 'Ошибка')
        if (method === 'PUT') {
            dirty = editVersion !== submittedVersion
            message.textContent = dirty ? 'Есть несохранённые изменения' : 'Сохранено'
        }
        render(result)
    } catch (error) {
        message.textContent = error.message
        message.dataset.error = 'true'
    } finally {
        writing = false
        renderProviders()
    }
}

async function refresh() {
    if (writing) return
    const id = ++requestId
    try {
        const response = await fetch('/api/state', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
        if (!response.ok) throw new Error()
        const result = await response.json()
        if (id < appliedId) return
        appliedId = id
        render(result)
    } catch {
        if (id < appliedId) return
        appliedId = id
        document.getElementById('world').textContent = 'Сервер игры недоступен.'
    }
}

form.addEventListener('input', () => {
    editVersion++
    dirty = true
    message.textContent = ''
})
form.addEventListener('submit', (event) => {
    event.preventDefault()
    if (save.disabled || !state) return
    void post('/api/selection', { selection: selection() }, 'PUT')
})

await refresh()
setInterval(refresh, 2000)
`
