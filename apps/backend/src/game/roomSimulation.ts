import type { GameEventPayload, WorldSnapshot } from '@my-game-ratata/contracts'

import type { OnProjectileRelease } from './abilityContext'
import { expireAshExhaustion } from './ashExhaustion'
import type { GameCharacter } from './character'
import { resolveRespawnDelayMs } from './characterDamage'
import {
    advanceCharacterSatiety,
    refreshAstralSatiety,
} from './characterHunger'
import { resolvePendingAttackHit } from './combat'
import { takeProjectileInterruptions } from './combatInterruption'
import type { CompanionService } from './companions'
import type { CharacterController } from './controllers'
import { cityStarvationDeath, isCityResident } from './deathCause'
import { resolveDungeonFloorMovement } from './dungeonFloorMovement'
import { advanceEquipmentChange } from './equipmentChange'
import { spoilWorldFood } from './foodSpoilage'
import { recordProjectileNoise } from './hearing'
import { advanceMagicChannel } from './magicAbilities'
import { magicChannelFor } from './magicState'
import { observeNecromancerScene } from './necromancerTactics'
import type { PartyService } from './parties'
import { validatePrayerChannel } from './prayer'
import { trackRoadPrayerRecovery } from './roadPrayerRecovery'
import type { GameRoom } from './room'
import { advanceWorldCharacter } from './roomCharacterMovement'
import { advanceControllers } from './roomControllers'
import { advanceRoomEconomy } from './roomEconomy'
import type { RoomLife } from './roomLife'
import type { RoomSocket } from './roomMessaging'
import type { BusyResident } from './roomRumorMeetings'
import { slimeFeedingFor } from './roomSlimeFeeding'
import { publishRoomSnapshots } from './roomSnapshotPublication'
import { prepareRoomStopCorrections } from './roomStopCorrections'
import { wellVisitsFor } from './roomWellVisits'
import { advanceSavvaTerritory, SAVVA_ID } from './savvaTerritory'
import type { TheftService } from './theft'
import type { WorldLocations } from './worldLocations'

export interface SimulationContext {
    advanceAmbient?:
        | ((
              now: number,
              actors: Iterable<GameCharacter>,
              busy: BusyResident
          ) => void)
        | undefined
    companions: CompanionService
    characters: Map<string, GameCharacter>
    connections: Map<RoomSocket, string | undefined>
    controllers: Map<string, CharacterController>
    deltaMs: number
    nicknames: Map<string, string>
    life: RoomLife
    now: number
    observeAttackResolution?:
        | ((
              actor: GameCharacter,
              actionId: string,
              events: readonly GameEventPayload[]
          ) => void)
        | undefined
    onEvents: (events: GameEventPayload[]) => void
    parties: PartyService
    theft: TheftService
    room: GameRoom
    snapshot: (
        now: number,
        locationId: string | undefined,
        playerId: string | undefined
    ) => WorldSnapshot
    world: WorldLocations
}

export function advanceRoomSimulation(context: SimulationContext): void {
    const { characters, room, now, onEvents } = context
    advanceRoomHunger(context)
    const stops = prepareRoomStopCorrections(context)
    room.social.update(now, characters.values())
    room.refreshPrayerAuraEnvironment()
    context.world.portals.expire(now)
    context.parties.update(characters.values(), now)
    room.workerRequests.reconcile(characters, now)
    advanceRoomEconomy(context)
    for (const character of characters.values()) {
        expireAshExhaustion(character, now)
        context.companions.hasActiveLease(character, now, room)
    }
    const reacting = context.theft.update(room, characters.values(), now)
    room.scenarios.reconcile(characters, now)
    advanceSavvaTerritory(room, now)
    const conversations = reconcileRoomConversations(context, reacting)
    const wellVisits = wellVisitsFor(room)
    const busyResident: BusyResident = (actor) =>
        reacting.has(actor.id) ||
        conversations.has(actor.id) ||
        room.social.merchantVisits.has(actor.id) ||
        room.scenarios.busy(actor.id) ||
        wellVisits.controls(actor) ||
        room.social.exchanges.isPaused(actor.id) ||
        context.companions.blocksScenario(actor, now, room)
    room.social.society.prepareMeetings(now, busyResident)
    for (const character of characters.values()) {
        if (magicChannelFor(character) !== undefined) {
            const abilityContext = room.abilityContextFor(character, now)
            context.onEvents(advanceMagicChannel(character, abilityContext))
        }
    }
    const yielding = advanceControllers(context, reacting, conversations)
    stops?.observeCombat()
    const roadRecovery = trackRoadPrayerRecovery(characters.values(), onEvents)
    const motionDeadlines = new Map<string, number>()
    // Pond encounters may register new characters while resolving movement.
    for (const character of [...characters.values()]) {
        advanceWorldCharacter(
            character,
            context,
            yielding,
            roadRecovery?.observe(character),
            ({ continuationUntil }) => {
                if (continuationUntil !== undefined) {
                    motionDeadlines.set(character.id, continuationUntil)
                }
            }
        )
    }
    for (const character of characters.values()) {
        if (character.abilities.casting === null) {
            continue
        }
        context.onEvents(
            validatePrayerChannel(
                character,
                now,
                room.abilityContextFor(character, now)
            )
        )
    }
    roadRecovery?.apply(
        (locationId) => context.world.get(locationId).navigation,
        now,
        context.deltaMs
    )
    resolveWorldCombatAndLife(context)
    room.cartography.field.advance(now)
    room.construction.advance(now)
    stops?.apply()
    room.refreshPrayerAuraEnvironment()
    context.world.updateChestViews(characters, now)
    context.onEvents(context.parties.update(characters.values(), now))
    context.advanceAmbient?.(now, characters.values(), busyResident)
    publishRoomSnapshots(context, motionDeadlines)
}

function advanceRoomHunger({
    characters,
    now,
    onEvents,
    room,
    world,
}: SimulationContext): void {
    spoilWorldFood(characters.values(), world, room.realNow())
    const { cities, economy } = room.adventureForWorkers()
    for (const character of characters.values()) {
        const events = advanceCharacterSatiety(character, now, room, (mealAt) =>
            economy.feedResidentBeforeStarvation(character, mealAt)
        )
        if (events.length > 0) {
            const death = events.find((event) => event.kind === 'death')
            if (
                death?.eventId !== undefined &&
                cityStarvationDeath(character) !== undefined &&
                isCityResident(character)
            ) {
                cities.recordResidentStarvation(character, death.eventId, now)
            }
            onEvents(events)
        }
    }
}

function reconcileRoomConversations(
    { room, now, characters }: SimulationContext,
    reacting: ReadonlySet<string>
) {
    return room.adventureForWorkers().reconcileConversations(
        characters.values(),
        (actor) => room.navigationFor(actor),
        (actor) =>
            reacting.has(actor.id) ||
            (actor.id === SAVVA_ID
                ? observeNecromancerScene(actor, room, now).threat !== undefined
                : room.findVisibleTarget(actor, 240, now) !== undefined),
        now
    )
}

function resolveWorldCombatAndLife(context: SimulationContext): void {
    const { characters, life, room, now, onEvents } = context
    for (const character of characters.values()) {
        resolveWorldAttack(character, context)
    }
    const onProjectileRelease: OnProjectileRelease = (actor, origin) =>
        recordProjectileNoise(room, actor, origin, now)
    onEvents(room.advanceMagicProjectiles(now, onProjectileRelease))
    onEvents(
        life.ashRites.advanceExhaustionCasts((actor) => ({
            ...room.abilityContextFor(actor, now),
            onProjectileRelease,
        }))
    )
    const interruptions = takeProjectileInterruptions(characters.values())
    if (interruptions.length > 0) {
        onEvents(interruptions)
    }
    life.advance(now, (actor, at) => room.abilityContextFor(actor, at))
    slimeFeedingFor(room)?.advanceAll(characters.values(), now, onEvents)
    for (const character of characters.values()) {
        refreshAstralSatiety(character, room)
        const events = advanceEquipmentChange(character, now)
        if (events.length > 0) {
            onEvents(events)
        }
    }
    onEvents(
        room
            .adventureForWorkers()
            .advanceFarmSowing(now, (id) => context.world.get(id).navigation)
    )
}

function resolveWorldAttack(
    character: GameCharacter,
    context: SimulationContext
): void {
    const { characters, room, world, now, onEvents } = context
    const pending = character.pendingAttack
    if (pending === undefined || now < pending.hitAt) {
        return
    }
    const location = world.get(character.locationId)
    const { collapses, spikes } = location
    const targets = [...characters.values()].filter(
        (target) =>
            target.locationId === character.locationId &&
            !target.tags.has('offline')
    )
    const hitEvents = resolvePendingAttackHit({
        actor: character,
        graves: context.life.graveRules,
        secrets: location.secrets,
        hitFragileFloor:
            collapses === undefined
                ? undefined
                : (geometry) => {
                      for (const collapse of collapses) {
                          const events = collapse.strike(
                              character,
                              geometry,
                              context
                          )
                          if (events !== undefined) {
                              return events
                          }
                      }
                      return undefined
                  },
        onShove:
            collapses === undefined && spikes === undefined
                ? undefined
                : (target, movement) => {
                      const events: GameEventPayload[] = []
                      resolveDungeonFloorMovement(
                          location,
                          target,
                          movement,
                          true,
                          {
                              ...context,
                              onEvents: (resolved) => events.push(...resolved),
                          }
                      )
                      return events
                  },
        portals: world.portals,
        now,
        respawnDelayMsFor: resolveRespawnDelayMs,
        targets,
        navigation: location.navigation,
        tileSize: location.navigation.grid.tileWidth,
    })
    const released = hitEvents.find(
        (event) => event.kind === 'attack' && event.phase === 'completed'
    )?.projectile
    if (released !== undefined) {
        recordProjectileNoise(room, character, released.origin, now)
    }
    if (pending.actionId !== undefined && character.pendingAttack !== pending) {
        context.observeAttackResolution?.(
            character,
            pending.actionId,
            hitEvents
        )
    }
    onEvents(hitEvents)
}

export { resolveRespawnDelayMs } from './characterDamage'
