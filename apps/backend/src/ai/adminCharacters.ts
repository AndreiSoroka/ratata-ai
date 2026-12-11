import type {
    AdminNpcMemory,
    AdminNpcMemoryMessage,
    AdminNpcMemoryPerson,
    AdminNpcProfile,
    AdminNpcRoster,
    AdminNpcRow,
} from '@my-game-ratata/contracts'
import { MAX_SATIETY } from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import { satietyPoints, usesSatiety } from '../game/characterHunger'
import {
    effectiveMaxEnergy,
    effectiveMaxMana,
} from '../game/effectiveResources'
import { npcAiRoster } from '../game/npcRoster'
import type { GameRoom } from '../game/room'
import { adminActor, adminNames } from './adminActor'
import { adminPrompts } from './adminTurns'
import type { CharacterMemory } from './characterMemory'
import { memoryInvolves } from './characterMemoryPeople'
import { peekMemoryForCharacter } from './characterMinds'
import { npcIdentityContext } from './npcIdentityInstructions'
import { npcSpeechContext } from './npcSpeechInstructions'

export { adminActor } from './adminActor'
export { adminPair, adminRelationships } from './adminRelationships'

function row(room: GameRoom, actor: GameCharacter): AdminNpcRow {
    const controller = room.inspectNpc(actor)
    const profile = controller ?? npcAiRoster[actor.id]
    return {
        id: actor.id,
        ...adminNames(actor),
        locationId: actor.locationId,
        locationName: room.locationName(actor.locationId),
        alive: actor.alive,
        archetype: actor.archetype,
        creatureType: actor.creatureType,
        canSpeak: actor.soul.canSpeak,
        controlSource:
            actor.soul.controlSource === 'model' ? 'model' : 'script',
        mode: controller?.aiEnabled === true ? controller.mode : 'scripted',
        role: profile?.role ?? null,
        aiEnabled: controller?.aiEnabled ?? false,
    }
}

export function adminRoster(room: GameRoom): AdminNpcRoster {
    const actors: AdminNpcRow[] = []
    for (const id of room.characterIds()) {
        const actor = adminActor(room, id)
        if (actor !== undefined) {
            actors.push(row(room, actor))
        }
    }
    return { at: room.gameplayNow(), actors }
}

export function adminCharacter(
    room: GameRoom,
    id: string
): AdminNpcProfile | undefined {
    const actor = adminActor(room, id)
    if (actor === undefined) {
        return undefined
    }
    const at = room.gameplayNow()
    return {
        ...row(room, actor),
        at,
        vitals: {
            health: { current: actor.hp, max: actor.maxHp },
            energy: { current: actor.energy, max: effectiveMaxEnergy(actor) },
            mana: { current: actor.mana, max: effectiveMaxMana(actor) },
            satiety: usesSatiety(actor)
                ? { current: satietyPoints(actor), max: MAX_SATIETY }
                : null,
        },
        settings: adminPrompts(room, actor.id).settings,
        personality: actor.soul.personality,
        selfIdentity: npcIdentityContext(actor) ?? null,
        speechStyle: npcSpeechContext(actor) ?? null,
        traits: { ...actor.temperament.traits },
        emotions: structuredClone(actor.temperament.emotions.snapshot(at)),
        runtime: room.inspectNpc(actor)?.runtime(at, room.realNow()) ?? null,
    }
}

const pageSize = 50

export function adminMemory(
    room: GameRoom,
    id: string,
    before?: string,
    personId?: string
): AdminNpcMemory | undefined {
    const actor = adminActor(room, id)
    if (actor === undefined) {
        return undefined
    }
    const mind = peekMemoryForCharacter(actor)
    const page = messagePage(mind, before, personId)
    if (page === undefined) {
        return undefined
    }
    const summaries = room.inspectNpc(actor)?.summaries(personId)
    return {
        actorId: actor.id,
        conversationId: mind?.conversationId ?? null,
        memory: summaries?.memory ?? '',
        conversations: summaries?.conversations ?? [],
        people: memoryPeople(mind, personId),
        ...page,
    }
}

function memoryPeople(
    mind?: CharacterMemory,
    personId?: string
): AdminNpcMemoryPerson[] {
    if (mind === undefined) {
        return []
    }
    const ids = personId === undefined ? mind.knownIds() : [personId]
    const people: AdminNpcMemoryPerson[] = []
    for (const id of ids) {
        const person = mind.personRecord(id)
        if (person !== undefined) {
            people.push({ ...person, status: person.status ?? 'active' })
        }
    }
    return people.sort((a, b) =>
        b.lastAt === a.lastAt ? a.id.localeCompare(b.id) : b.lastAt - a.lastAt
    )
}

/** A cursor points at the first item of the following page, even as newer events arrive. */
function messagePage(
    mind?: CharacterMemory,
    before?: string,
    personId?: string
): Pick<AdminNpcMemory, 'messages' | 'nextBefore'> | undefined {
    if (mind === undefined) {
        return before === undefined
            ? { messages: [], nextBefore: null }
            : undefined
    }
    const entries = mind.entries()
    const end =
        before === undefined
            ? entries.length
            : entries.findLastIndex((entry) => entry.id === before)
    if (end < 0) {
        return undefined
    }
    const messages: AdminNpcMemoryMessage[] = []
    let nextBefore: string | null = null
    for (let index = end - 1; index >= 0; index--) {
        const entry = entries[index]
        if (
            entry === undefined ||
            (personId !== undefined && !memoryInvolves(entry, personId))
        ) {
            continue
        }
        if (messages.length === pageSize) {
            nextBefore = messages.at(-1)?.id ?? null
            break
        }
        messages.push({
            ...entry,
            archived: !mind.isActiveMessage(entry),
        })
    }
    return { messages: messages.reverse(), nextBefore }
}
