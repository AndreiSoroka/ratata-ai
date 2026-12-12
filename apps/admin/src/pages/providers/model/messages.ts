import { createAdminTranslator } from '@/shared/lib/i18n'

export const tProviders = createAdminTranslator('providers', {
    heading: ['NPC AI', 'ИИ для NPC'],
    intro: [
        'Changes apply on the next turn. When several providers are enabled, the server assigns characters to them in turn.',
        'Новый выбор применяется со следующего хода. Если включены несколько провайдеров, сервер распределяет между ними персонажей по очереди.',
    ],
    check: ['Check', 'Проверить'],
    ready: ['Ready', 'Работает'],
    missing: ['Unavailable', 'Недоступен'],
    failed: ['Check failed', 'Ошибка проверки'],
    checking: ['Checking…', 'Проверяется…'],
    active: ['Active', 'В работе'],
    missingHint: [
        'Check the CLI installation and configuration on the server.',
        'Проверьте установку и конфигурацию CLI на сервере.',
    ],
    failedHint: [
        'Check authentication, model availability, and provider limits.',
        'Проверьте авторизацию, доступность модели и лимиты провайдера.',
    ],
    model: ['Model', 'Модель'],
    reasoning: ['Reasoning effort', 'Глубина рассуждений'],
    config: ['Use NPC configuration', 'Как в конфигурации NPC'],
    low: ['Low', 'Низкая'],
    medium: ['Medium', 'Средняя'],
    high: ['High', 'Высокая'],
    xhigh: ['Extra high', 'Очень высокая'],
    max: ['Maximum', 'Максимальная'],
    ultra: ['Ultra', 'Ультра'],
    unsaved: ['There are unsaved changes', 'Есть несохранённые изменения'],
    assignments: ['Provider assignments', 'Кто кем управляется'],
    role: ['Role', 'Роль'],
    ai: ['AI', 'ИИ'],
    noAssignments: ['No assignments yet.', 'Назначений пока нет.'],
})
