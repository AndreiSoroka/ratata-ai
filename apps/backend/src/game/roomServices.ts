import { seededRoll } from '../../../../scripts/generate-dungeons.mjs'
import type { NpcAiCoordinator } from '../ai/coordinator'
import { AdventureService } from './adventure'
import { adventureWorldOptions } from './adventureWorld'
import type { GameCharacter } from './character'
import { recordActionNoises } from './combatNoise'
import type { CompanionService } from './companions'
import type { CharacterController } from './controllers'
import { createRoomScavenger } from './mobScavenging'
import { NpcConflict } from './npcConflict'
import type { GameRoom } from './room'
import { RoomCartography } from './roomCartography'
import { RoomConstruction } from './roomConstruction'
import { RoomEventPipeline } from './roomEventPipeline'
import type { RoomLife } from './roomLife'
import type { RoomSocket } from './roomMessaging'
import {
    createRoomScenarioService,
    createScenarioRequester,
} from './roomScenarios'
import { registerRoomSlimeFeeding } from './roomSlimeFeeding'
import { createRoomSnapshotter } from './roomSnapshot'
import { RoomSocial } from './roomSocial'
import { createRoomTheftRequester } from './roomTheft'
import { createRoomParties } from './roomWorkerRequests'
import type { TheftService } from './theft'
import { observeWolfHits } from './wildlifeSignals'
import type { WorldLocations } from './worldLocations'
import type { WorldMaps } from './worldMaps'

interface Options {
    room: GameRoom
    characters: Map<string, GameCharacter>
    controllers: ReadonlyMap<string, CharacterController>
    connections: Map<RoomSocket, string | undefined>
    world: () => WorldLocations
    companions: CompanionService
    life: RoomLife
    theft: TheftService
    ai: () => NpcAiCoordinator | undefined
    tick: () => number
    worldMaps: WorldMaps | undefined
}

export interface RoomServices {
    adventure: AdventureService
    cartography: RoomCartography
    construction: (locations: WorldLocations) => RoomConstruction
    closeConversations: (actorId: string) => void
    scenarios: ReturnType<typeof createRoomScenarioService>
    parties: ReturnType<typeof createRoomParties>
    social: RoomSocial
    events: RoomEventPipeline
    requestTheft: ReturnType<typeof createRoomTheftRequester>
    requestScavenge: ReturnType<typeof createRoomScavenger>
    requestAutomation: ReturnType<typeof createScenarioRequester>
    snapshot: ReturnType<typeof createRoomSnapshotter>
}

export function createRoomServices(options: Options): RoomServices {
    const { room, characters, companions, life, theft, ai, world, tick } =
        options
    const debugWorld = room.profile === 'debug'
    const adventure = createRoomAdventure(options, debugWorld)
    const scenarios = createRoomScenarioService(
        room,
        companions,
        () => characters.values(),
        adventure
    )
    const parties = createRoomParties(room, adventure)
    const social = new RoomSocial(room, adventure, parties, ai, () =>
        characters.values()
    )
    const events = createRoomEventPipeline(options, adventure, parties, social)
    const cartography = new RoomCartography(
        options.worldMaps,
        adventure,
        world,
        characters
    )
    return {
        adventure,
        cartography,
        construction: (locations) =>
            new RoomConstruction(room, locations, adventure, characters),
        closeConversations: closeRoomConversations(
            adventure,
            cartography,
            social
        ),
        scenarios,
        parties,
        social,
        events,
        requestScavenge: createRoomScavenger(world, (events) =>
            room.publishEvents(events)
        ),
        requestTheft: createRoomTheftRequester(
            theft,
            adventure,
            characters,
            room.navigationFor
        ),
        requestAutomation: createScenarioRequester(room, scenarios),
        snapshot: createRoomSnapshotter(
            () => ({
                adventure,
                theft,
                characters,
                parties,
                tick: tick(),
                world: world(),
                life,
                social,
                debugWorld,
                magicEffects: room.magicEffectsFor,
            }),
            room
        ),
    }
}

function createRoomEventPipeline(
    options: Options,
    adventure: AdventureService,
    parties: RoomServices['parties'],
    social: RoomSocial
): RoomEventPipeline {
    const { room, characters, connections, companions, ai, world } = options
    const observeCombat = createCombatObserver(options, social)
    return new RoomEventPipeline(
        characters,
        connections,
        adventure,
        parties,
        social,
        {
            archivePerson: (id, now) => ai()?.archivePerson(id, now),
            hasModelLease: (actor, now) =>
                companions.hasActiveLease(actor, now, room),
            observeCombat,
            world,
            now: room.gameplayNow,
            speechTranslations: () => room.speechTranslations,
        }
    )
}

function closeRoomConversations(
    adventure: AdventureService,
    cartography: RoomCartography,
    social: RoomSocial
) {
    return (id: string) => {
        cartography.closeFor(id)
        adventure.closeConversations(id)
        social.npcSpeech.turns.close(id)
        social.merchantVisits.cancelFor(id)
    }
}

function createRoomAdventure(
    { life, room, world, worldMaps }: Options,
    debugWorld: boolean
): AdventureService {
    const ovenRoll =
        debugWorld && worldMaps !== undefined
            ? seededRoll(`${worldMaps.seed}:oven`)
            : undefined
    const adventure = new AdventureService({
        ...adventureWorldOptions(world),
        ...worldMaps?.adventureData(),
        ...(debugWorld
            ? {
                  debugMasteryStones: true,
                  debugMerchant: true,
                  herbRegrowMs: 10_000,
              }
            : {}),
        now: room.gameplayNow,
        realNow: room.realNow,
        ...(ovenRoll === undefined
            ? {}
            : { ovenRandom: () => ovenRoll(2 ** 32) / 2 ** 32 }),
    })
    registerRoomSlimeFeeding(room, life)
    return adventure
}

function createCombatObserver(options: Options, social: RoomSocial) {
    const { room, theft, characters, ai, companions, controllers } = options
    const conflict = new NpcConflict(
        room,
        theft,
        social.society.history,
        () => characters.values(),
        (attacker, victim, now) => {
            if (attacker === victim) {
                return
            }
            if (victim.soul.companion?.leaderId === attacker.id) {
                companions.releaseAssistance(attacker.id, victim)
            }
            const exchange = social.exchanges.snapshot(victim.id)
            if (
                exchange?.status === 'active' ||
                exchange?.status === 'invited'
            ) {
                social.exchanges.handle(
                    victim,
                    { type: 'exchange_cancel', exchangeId: exchange.id },
                    now
                )
            }
        }
    )
    social.society.conflicts = conflict
    theft.onCaught = conflict.onCaught
    theft.reconsider = conflict.reconsider
    theft.onAbsolved = conflict.clearEvidence
    return (events: Parameters<NpcConflict['onCombat']>[0], now: number) => {
        recordActionNoises(room, events, now)
        room.workerRequests.observeSkeletonAttacks(
            events,
            room,
            now,
            (worker) => controllers.get(worker.id)
        )
        const fresh = conflict.onCombat(events, now)
        observeWolfHits(room, fresh, events, now)
        ai()?.observeCombat(fresh, now)
    }
}
