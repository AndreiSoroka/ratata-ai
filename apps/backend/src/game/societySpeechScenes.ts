import type { GameCharacter } from './character'
import type { ReactionTrigger } from './characterReactions'
import { afterNpcSpokenName } from './npcSpeechNames'
import type { NpcHeardSpeech } from './roomNpcConversations'

const minorSpeechWindowMs = 30_000
export interface RecentSpeechScene {
    incidentId: string
    until: number
    contextual: boolean
}
const recentSpeechScenes = new WeakMap<
    GameCharacter,
    Map<string, RecentSpeechScene>
>()

export function rememberSpeechScene(
    npc: GameCharacter,
    event: NpcHeardSpeech,
    trigger: ReactionTrigger,
    incidentId: string,
    contextual = false
): RecentSpeechScene | undefined {
    if (trigger !== 'insult' && trigger !== 'threat' && trigger !== 'request') {
        return undefined
    }
    const now = event.at
    const recently =
        recentSpeechScenes.get(npc) ?? new Map<string, RecentSpeechScene>()
    const key = speechSceneKey(npc, event, trigger)
    const prior = recently.get(key)
    if (prior !== undefined && prior.until > now) {
        return prior
    }
    for (const [source, { until }] of recently) {
        if (until <= now) {
            recently.delete(source)
        }
    }
    recently.set(key, {
        incidentId,
        until: now + minorSpeechWindowMs,
        contextual,
    })
    recentSpeechScenes.set(npc, recently)
    return undefined
}

export function claimContextualInsult(
    npc: GameCharacter,
    event: NpcHeardSpeech,
    incidentId: string
): boolean {
    return (
        rememberSpeechScene(npc, event, 'insult', incidentId, true) ===
        undefined
    )
}

function requestWords(npc: GameCharacter, event: NpcHeardSpeech): string {
    return addressedWords(npc, event.text)
        .normalize('NFC')
        .trim()
        .toLowerCase()
        .replaceAll('ё', 'е')
        .replace(/[.!?…]+$/u, '')
        .replace(/\s+/gu, ' ')
}

function speechSceneKey(
    npc: GameCharacter,
    event: NpcHeardSpeech,
    trigger: 'insult' | 'threat' | 'request'
): string {
    return JSON.stringify([
        event.senderId,
        trigger === 'insult' ? undefined : event.locationId,
        trigger,
        trigger === 'request'
            ? [requestWords(npc, event), event.focus?.key]
            : undefined,
    ])
}

export function addressedWords(npc: GameCharacter, speech: string): string {
    return (
        afterNpcSpokenName(npc.id, npc.nickname, speech)?.replace(
            /^[\s,!?:.…—-]+/u,
            ''
        ) ?? speech
    )
}
