import { createAdminTranslator } from '@/shared/lib/i18n'

export const tWorld = createAdminTranslator('world', {
    npcCount: ['Total NPCs', 'Всего NPC'],
    modelCount: ['Model-controlled', 'С моделью'],
    scriptedCount: ['Scripted', 'По сценарию'],
    locationsCount: ['Locations with NPCs', 'Локаций с NPC'],
    aiRetry: [
        'The server will retry the AI check in 30 seconds. You can change which providers are enabled.',
        'Сервер повторит проверку ИИ через 30 секунд. Вы можете изменить выбор провайдеров.',
    ],
    openCharacters: ['Open characters →', 'Открыть персонажей →'],
    settings: ['World settings', 'Настройки мира'],
    emptyWorld: ['When the world is empty', 'Когда в мире нет игроков'],
    online_ai: ['AI waits for a player', 'ИИ ждёт игрока'],
    onlineAiHint: [
        'Game actions and timers continue. AI makes plans while someone is in the world.',
        'Игровые действия и таймеры идут. ИИ планирует, пока кто-то в мире.',
    ],
    always: ['Keep the world running', 'Мир живёт без игроков'],
    alwaysHint: [
        'Game actions, timers and autonomous AI continue.',
        'Игровые действия, таймеры и автономный ИИ продолжаются.',
    ],
    paused_when_empty: ['Pause the world', 'Мир на паузе без игроков'],
    pausedWhenEmptyHint: [
        'Simulation and game timers resume when a player joins.',
        'Симуляция и игровые сроки продолжаются после входа игрока.',
    ],
    saving: ['Saving…', 'Сохраняем…'],
    loading: ['Loading the world mode…', 'Загружаем режим мира…'],
    saved: ['Saved', 'Сохранено'],
    saveFailed: [
        'Could not save the world mode.',
        'Не удалось сохранить режим мира.',
    ],
    loadFailed: [
        'Could not load the world mode.',
        'Не удалось загрузить режим мира.',
    ],
})
