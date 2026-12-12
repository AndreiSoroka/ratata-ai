import { createAdminTranslator } from '@/shared/lib/i18n'

export const tRecording = createAdminTranslator('recording', {
    active: ['Recording', 'Идёт запись'],
    inactive: ['Recording off', 'Запись выключена'],
    turns: [
        '{count} turn | {count} turns',
        '{count} ход | {count} хода | {count} ходов',
    ],
    capacity: [
        '{used} of {total} MB · up to {limit} per NPC',
        '{used} из {total} МБ · до {limit} на NPC',
    ],
    confirmClear: [
        'Delete the history of all NPCs?',
        'Удалить историю всех NPC?',
    ],
    start: ['Start recording', 'Начать запись'],
    stop: ['Stop', 'Остановить'],
    clear: ['Clear history', 'Очистить историю'],
    scripted: [
        'The proving ground uses scripted NPCs. Start the standard world to record AI decisions.',
        'На полигоне действуют только сценарии. Для записи ходов ИИ запустите обычный мир.',
    ],
})
