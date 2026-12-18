import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { resolveDungeonFloorMovement } from './dungeonFloorMovement'
import { recordMovementNoise } from './hearing'
import { harvestHerbsWhileWalking } from './herbAutoHarvest'
import { idleSideStep } from './idleNpcSpacing'
import {
    advanceCharacter,
    type MovementContext,
    type MovementLeg,
} from './movement'
import type { SimulationContext } from './roomSimulation'
import {
    characterMovementIntent,
    sendTravelNotice,
    stairMovementSteps,
    travelRoomCharacter,
} from './roomTravel'
import { advanceCharacterPoison } from './slimePoison'
import { practiceStealthMovement } from './stealthPractice'
import type { LocationState } from './worldLocationState'
import { dungeonPassageCrossing, type PassageMovement } from './worldPassages'

export function advanceWorldCharacter(
    character: GameCharacter,
    context: SimulationContext,
    yielding: ReadonlySet<string>,
    onEnergyRegen?: Parameters<typeof advanceCharacter>[0]['onEnergyRegen'],
    onMotionResolved?: Parameters<
        typeof advanceCharacter
    >[0]['onMotionResolved']
): void {
    const { now, deltaMs, world, onEvents } = context
    const poison = advanceCharacterPoison(character, now, deltaMs)
    if (poison.length > 0) {
        onEvents(poison)
    }
    const intent = characterMovementIntent(character, now, deltaMs)
    const before = { ...character.position }
    const location = world.get(character.locationId)
    const { navigation } = location
    const traces = traceMovement(location)
    const idleDestination = yielding.has(character.id)
        ? idleSideStep(
              character,
              context.room.charactersFor(character),
              yielding,
              navigation,
              now
          )
        : undefined
    advanceMovement(context, {
        character,
        deltaMs,
        now,
        ...(idleDestination === undefined ? {} : { idleDestination }),
        ...(onMotionResolved === undefined ? {} : { onMotionResolved }),
        travelSteps: traces.travel,
        onHazardMovement:
            location.pondSlimes?.movementFor(character, now) ??
            traces.recordHazard,
        navigation,
        ...(onEnergyRegen === undefined ? {} : { onEnergyRegen }),
    })
    onEvents(
        practiceStealthMovement(
            character,
            before,
            context.characters.values(),
            navigation,
            now
        )
    )
    finishMovementTravel(character, context, location, before, intent, traces)
}

function traceMovement({
    navigation,
    description,
    collapses,
    spikes,
}: LocationState) {
    // The travel trace records only collision-resolved voluntary movement.
    const travel =
        description.dungeonId === undefined
            ? stairMovementSteps(navigation)
            : []
    const hazard =
        collapses === undefined && spikes === undefined
            ? undefined
            : { steps: [] as MovementLeg[], involuntary: false }
    return {
        travel,
        hazard,
        recordHazard:
            hazard === undefined
                ? undefined
                : (leg: MovementLeg, forced: boolean) => {
                      hazard.steps.push(leg)
                      hazard.involuntary ||= forced
                  },
    }
}

function finishMovementTravel(
    character: GameCharacter,
    context: SimulationContext,
    location: LocationState,
    before: Vector2,
    intent: Vector2,
    { travel: travelSteps, hazard }: ReturnType<typeof traceMovement>
): void {
    const travel = () =>
        finishTravel(character, context, intent, travelSteps ?? before)
    if (hazard === undefined) {
        travel()
    } else {
        resolveFloorTravel(
            character,
            context,
            location,
            intent,
            hazard,
            travelSteps,
            travel
        )
    }
    context.room.cartography.field.routes.travelTrail(
        character,
        location,
        travelSteps ?? []
    )
}

function resolveFloorTravel(
    character: GameCharacter,
    context: SimulationContext,
    location: LocationState,
    intent: Vector2,
    {
        steps,
        involuntary,
    }: NonNullable<ReturnType<typeof traceMovement>['hazard']>,
    travelSteps: readonly MovementLeg[] | undefined,
    travel: () => void
): void {
    const crossing = dungeonPassageCrossing(
        location.navigation,
        travelSteps,
        character.position,
        intent
    )
    const legIndex = crossing === undefined ? -1 : steps.indexOf(crossing.step)
    const passage =
        crossing === undefined || legIndex < 0
            ? undefined
            : { order: legIndex + crossing.fraction, resolve: travel }
    const locationId = character.locationId
    const fell = resolveDungeonFloorMovement(
        location,
        character,
        steps,
        involuntary,
        context,
        passage
    )
    if (
        !fell &&
        passage === undefined &&
        character.alive &&
        character.locationId === locationId
    ) {
        travel()
    }
}

function finishTravel(
    character: GameCharacter,
    context: SimulationContext,
    intent: Vector2,
    movement: PassageMovement
): void {
    const notice = travelRoomCharacter(
        character,
        intent,
        context.world,
        context.characters,
        context.now,
        movement,
        (passage, _, destination) =>
            context.room.cartography.field.routes.cross(
                character,
                passage,
                context.world.get(character.locationId),
                context.world.get(destination.id)
            )
    )
    if (notice !== undefined) {
        sendTravelNotice(character, notice, context)
    }
}

function advanceMovement(
    { room, characters, onEvents }: SimulationContext,
    movement: MovementContext
): void {
    const { character, navigation, now } = movement
    const event = advanceCharacter({
        ...movement,
        onEvents,
        onOrdinaryWalk: (origin) =>
            harvestHerbsWhileWalking(room, character, navigation, origin, now),
        onNoise: (noise) =>
            recordMovementNoise(room, noise, characters.values()),
    })
    if (event !== undefined) {
        onEvents([event])
    }
}
