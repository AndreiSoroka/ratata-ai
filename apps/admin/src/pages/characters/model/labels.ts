import type {
    AdminModelSettings,
    AdminNpcProfile,
    AdminNpcRow,
} from '@my-game-ratata/contracts'

import { roleLabels } from '@/shared/config'

export type Profile = AdminNpcProfile
export const modes = {
    controller: 'Действия и диалог',
    dialogue_only: 'Только диалог',
    scripted: 'Сценарий',
}
export function role(actor: AdminNpcRow) {
    return actor.role
        ? roleLabels[actor.role]
        : actor.canSpeak
          ? 'Житель'
          : 'Существо'
}
export const promptKinds = {
    dialogue: 'Диалог и действия',
    necromancer: 'Тактика некроманта',
    ambient_conversation: 'Разговор жителей',
    ambient_memory: 'Итоги беседы',
}
export const statusLabels = {
    running: 'В процессе',
    accepted: 'Принято',
    started: 'Действие начато',
    completed: 'Завершено',
    rejected: 'Отклонено',
    cancelled: 'Отменено',
    timeout: 'Тайм-аут',
    failed: 'Ошибка',
}
export function modelText(settings: AdminModelSettings) {
    return [
        settings.provider,
        settings.model,
        settings.reasoningEffort,
        settings.serviceTier,
    ]
        .filter(Boolean)
        .join(' · ')
}
