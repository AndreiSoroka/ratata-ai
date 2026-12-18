import type {
    AdminModelSettings,
    AdminNpcProfile,
    AdminNpcRow,
} from '@my-game-ratata/contracts'

import { roleLabel } from '@/shared/config'

import { tCharacters as t } from './messages'

export type Profile = AdminNpcProfile
export const modes = {
    controller: 'controlAndDialogue',
    dialogue_only: 'dialogueOnly',
    scripted: 'scripted',
} as const
export function actorRoleId(actor: AdminNpcRow) {
    return actor.role ?? (actor.canSpeak ? 'resident' : 'creature')
}
export function actorRoleLabel(id: ReturnType<typeof actorRoleId>) {
    return id === 'resident' || id === 'creature' ? t(id) : roleLabel(id)
}
export const promptKinds = {
    dialogue: 'promptDialogue',
    necromancer: 'promptNecromancer',
    ambient_conversation: 'promptAmbientConversation',
    ambient_memory: 'promptAmbientMemory',
} as const
export const statusLabels = {
    running: 'statusRunning',
    accepted: 'statusAccepted',
    started: 'statusStarted',
    completed: 'statusCompleted',
    rejected: 'statusRejected',
    cancelled: 'statusCancelled',
    timeout: 'statusTimeout',
    failed: 'statusFailed',
} as const
export const callKinds = {
    initial: 'firstCallType',
    knowledge_search: 'knowledgeSearchCall',
    deep_memory: 'memoryRequestCall',
    city_status: 'cityStatusCall',
    personal_quests: 'personalQuestsCall',
    savva_persuasion: 'persuadeSavvaCall',
    correction: 'replyCorrectionCall',
} as const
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
