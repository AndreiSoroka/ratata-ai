import {
    CENTER_LOCATION_ID,
    worldSignMessages,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from '../game/character'
import { CONVERSATION_REACH } from '../game/conversationSessions'
import { isNpcIdle } from '../game/idleNpcSpacing'
import type { GameRoom } from '../game/room'
import {
    type BusyResident,
    isCityRumorResident,
} from '../game/roomRumorMeetings'
import {
    canConverseWithNpc,
    canHearNearbySpeech,
    speechAvailable,
} from '../game/socialSpeech'
import type {
    NpcAmbientConversationContext,
    NpcAmbientParticipant,
} from './ambientConversationProtocol'
import { npcSpeechContext } from './npcSpeechInstructions'

export interface AmbientPair {
    actors: readonly [GameCharacter, GameCharacter]
    deaths: readonly [number, number]
    key: string
}

export const ambientCityFacts = [
    'tavern',
    'workshops',
    'chapel',
    'guild',
].flatMap((landmark) => {
    const name = worldSignMessages['authored.sign.' + landmark + '.name']?.[0]
    return name === undefined ? [] : ['Указатель в Новогороде: ' + name]
})

type ResidentRoom = Pick<
    GameRoom,
    'getCharacter' | 'navigationFor' | 'charactersFor'
>

export function selectAmbientPair(
    room: ResidentRoom,
    actors: Iterable<GameCharacter>,
    busy: BusyResident,
    now: number,
    recentPairs: ReadonlyMap<string, number>
): AmbientPair | undefined {
    const residents = [...actors]
        .filter((actor) => residentAvailable(actor, busy, now))
        .sort((left, right) => left.id.localeCompare(right.id))
    const pairs = residents.flatMap((first, index) =>
        residents.slice(index + 1).flatMap((second) =>
            inReach(room, first, second, now)
                ? [
                      {
                          actors: [first, second] as const,
                          deaths: [
                              first.deathSequence,
                              second.deathSequence,
                          ] as const,
                          key: JSON.stringify([first.id, second.id]),
                      },
                  ]
                : []
        )
    )
    const watched = pairs.filter(({ actors }) =>
        actors.some((actor) => playerCanHear(room, actor, now))
    )
    return (watched.length > 0 ? watched : pairs).sort(
        (left, right) =>
            (recentPairs.get(left.key) ?? 0) - (recentPairs.get(right.key) ?? 0)
    )[0]
}

export function ambientPairAvailable(
    room: ResidentRoom,
    pair: AmbientPair,
    busy: BusyResident,
    now: number
): boolean {
    const [first, second] = pair.actors
    return (
        ambientPairCurrent(room, pair) &&
        residentAvailable(first, busy, now) &&
        residentAvailable(second, busy, now) &&
        inReach(room, first, second, now)
    )
}

export function ambientPairCurrent(
    room: Pick<GameRoom, 'getCharacter'>,
    pair: AmbientPair
): boolean {
    return (
        sameLife(room, pair.actors[0], pair.deaths[0]) &&
        sameLife(room, pair.actors[1], pair.deaths[1])
    )
}

export function sameLife(
    room: Pick<GameRoom, 'getCharacter'>,
    actor: GameCharacter,
    deathSequence: number
): boolean {
    return (
        room.getCharacter(actor.id) === actor &&
        actor.deathSequence === deathSequence &&
        speechAvailable(actor)
    )
}

export function ambientConversationContext(
    pair: AmbientPair
): NpcAmbientConversationContext {
    const [first, second] = pair.actors
    return {
        actorId: first.id,
        participants: [publicResident(first), publicResident(second)],
        publicFacts: ambientCityFacts,
    }
}

export function publicResident(actor: GameCharacter): NpcAmbientParticipant {
    const style = npcSpeechContext(actor)
    const occupation = actor.npcIdentityProfile?.description
    return {
        name: actor.nickname,
        ...(occupation === undefined ? {} : { occupation }),
        ...(style === undefined
            ? {}
            : {
                  speechStyle: [
                      style.tone.label,
                      ...style.traits.map(({ label }) => label),
                  ].join(', '),
              }),
    }
}

function residentAvailable(
    actor: GameCharacter,
    busy: BusyResident,
    now: number
): boolean {
    return (
        isCityRumorResident(actor, CENTER_LOCATION_ID) &&
        speechAvailable(actor) &&
        actor.soul.controlSource === 'script' &&
        actor.soul.companion?.leaderId == null &&
        isNpcIdle(actor, now) &&
        !busy(actor)
    )
}

function inReach(
    room: ResidentRoom,
    first: GameCharacter,
    second: GameCharacter,
    now: number
): boolean {
    return canConverseWithNpc(
        first,
        second,
        room.navigationFor(first),
        now,
        CONVERSATION_REACH
    )
}

function playerCanHear(
    room: ResidentRoom,
    actor: GameCharacter,
    now: number
): boolean {
    const navigation = room.navigationFor(actor)
    return room
        .charactersFor(actor)
        .some(
            (listener) =>
                listener.controllerKind === 'network_player' &&
                canHearNearbySpeech(listener, actor, navigation, now)
        )
}
