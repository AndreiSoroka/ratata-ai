import {
    authoredPhrase,
    type CharacterSnapshot,
    type GameEventPayload,
    type SlimeEatClientMessage,
    WILDERNESS_AGGRO_POLICY,
    type WorldChestSnapshot,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { isForagingForCity } from './cityAppleForaging'
import type { GameRoom } from './room'
import type { RoomLife } from './roomLife'
import { SlimeFeeding } from './slimeFeeding'
import { createWorldCorpse, snapshotContainerLabel } from './worldChest'
import type { LocationState } from './worldLocations'

const roomFeeding = new WeakMap<GameRoom, SlimeFeeding>()

export function registerRoomSlimeFeeding(room: GameRoom, life: RoomLife): void {
    roomFeeding.set(
        room,
        new SlimeFeeding(
            () => room.adventureForWorkers().slimeForage,
            life,
            room.navigationFor,
            (actor, now) =>
                room.findVisibleTarget(
                    actor,
                    actor.id === 'npc_magic_slime_1'
                        ? 240
                        : WILDERNESS_AGGRO_POLICY.sightRadius,
                    now
                ) !== undefined,
            (actor) =>
                actor.id === 'npc_magic_slime_1' &&
                (room.social.npcSpeech.hasRequest(actor.id) ||
                    room.social.npcSpeech.turns.hasPendingFor(actor) ||
                    room.scenarios.busy(actor.id) ||
                    isForagingForCity(actor))
        )
    )
}

export function slimeFeedingFor(room: GameRoom): SlimeFeeding | undefined {
    return roomFeeding.get(room)
}

export function choosePlayerSlimeMeal(
    room: GameRoom,
    actor: GameCharacter,
    message: SlimeEatClientMessage,
    now: number
): GameEventPayload[] {
    if (
        canChooseSlimeMeal(actor, room.profile === 'debug') &&
        slimeFeedingFor(room)?.choose(actor, message, now) === true
    ) {
        room.scenarios.pause(actor)
        return []
    }
    return [
        {
            kind: 'notice',
            actorId: actor.id,
            audienceIds: [actor.id],
            ...authoredPhrase('combat.actionTargetUnavailable'),
        },
    ]
}

function canChooseSlimeMeal(
    actor: GameCharacter | undefined,
    debugWorld: boolean | undefined
): actor is GameCharacter {
    return (
        debugWorld === true &&
        actor?.archetype === 'slime' &&
        actor.connected &&
        actor.controllerKind === 'network_player' &&
        actor.soul.controlSource === 'human' &&
        actor.alive &&
        actor.trainingTarget === undefined &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired')
    )
}

export function playerSlimeMealCapability(
    debugWorld: boolean | undefined,
    observer: GameCharacter | undefined,
    characterId: string
): Pick<CharacterSnapshot, 'canStartSlimeMeal'> {
    return observer?.id === characterId &&
        canChooseSlimeMeal(observer, debugWorld)
        ? { canStartSlimeMeal: true }
        : {}
}

export function snapshotPlayerSlimeMealChests(
    debugWorld: boolean | undefined,
    observer: GameCharacter | undefined,
    location: LocationState,
    life: RoomLife | undefined,
    now: number
): WorldChestSnapshot[] {
    const chests = location.inventory.snapshotChests(now, observer)
    if (
        life === undefined ||
        !canChooseSlimeMeal(observer, debugWorld) ||
        observer.locationId !== location.description.id
    ) {
        return chests
    }
    const known = new Map(chests.map((chest) => [chest.id, chest]))
    for (const { id, position } of life.slimeCorpses(observer)) {
        const chest = known.get(id)
        if (chest !== undefined) {
            chest.edible = true
            continue
        }
        const corpse = location.inventory.deathLoot.edibleCorpses.get(id)
        if (corpse !== undefined) {
            const body = createWorldCorpse(corpse.character, id, [], 0)
            chests.push({
                id,
                kind: 'corpse',
                ...(body.corpse === undefined ? {} : { corpse: body.corpse }),
                ...(body.title === undefined ? {} : { title: body.title }),
                ...snapshotContainerLabel(body),
                edible: true,
                mealOnly: true,
                itemCount: 0,
                position,
                state: 'closed',
            })
        }
    }
    return chests
}
