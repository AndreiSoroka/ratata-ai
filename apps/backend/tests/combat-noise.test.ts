import {
    type GameEventPayload,
    MOVEMENT_RULES,
    WORLD_SOUND_RADII,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { recordActionNoises } from '../src/game/combatNoise'
import { observeCombatEvent } from '../src/game/combatObservation'
import { lastHeardCombatNoise } from '../src/game/hearing'
import { withWorldSound } from '../src/game/worldSound'
import { chestHero, chestNavigation, now } from './chestTestHelpers'
import { pursuitFixture } from './pursuitTestHelpers'

const swings = [
    { kind: 'attack', delivery: 'melee_physical', attackOrigin: 'basic' },
    { kind: 'attack', delivery: 'melee_physical', attackOrigin: 'counter' },
] as const
const casts = [
    { kind: 'cast', abilityId: 'pray', phase: 'started' },
    {
        kind: 'cast',
        abilityId: 'pray_grave',
        phase: 'completed',
        castMode: 'devotion',
    },
    { kind: 'cast', abilityId: 'chains', phase: 'started' },
    { kind: 'cast', abilityId: 'dispel_magic', phase: 'completed' },
    { kind: 'attack', delivery: 'magic', abilityId: 'fireball' },
] as const

it.each([...swings, ...casts])(
    'remembers $kind $abilityId $attackOrigin only at the noise point, within the respective hearing radius',
    (action) => {
        const { room, actor, target } = pursuitFixture()
        const radius =
            'attackOrigin' in action ? WORLD_SOUND_RADII.attack : 8 * 16
        const event = { ...action, actorId: target.id }
        target.movement.mode = 'sneaking'
        target.position = {
            x: actor.position.x - radius - 1,
            y: actor.position.y,
        }
        recordActionNoises(room, [event], now)
        expect(lastHeardCombatNoise(actor, room, now)).toBeUndefined()
        target.position.x += 1
        const heard = { position: { ...target.position }, emittedAt: now }
        recordActionNoises(room, [event], now)
        target.position.x += 10
        expect(lastHeardCombatNoise(actor, room, now + 1)).toEqual(heard)
        expect(
            lastHeardCombatNoise(
                actor,
                room,
                now + MOVEMENT_RULES.investigationMs
            )
        ).toBeUndefined()
    }
)

it('does not renew the sound on a completed or interrupted chant or when aiming a bow', () => {
    const { room, actor, target } = pursuitFixture()
    recordActionNoises(
        room,
        [
            {
                kind: 'cast',
                actorId: target.id,
                abilityId: 'pray',
                phase: 'completed',
            },
            {
                kind: 'cast',
                actorId: target.id,
                abilityId: 'chains',
                phase: 'interrupted',
            },
            {
                kind: 'attack',
                actorId: target.id,
                abilityId: 'shot',
                delivery: 'ranged_physical',
            },
        ],
        now
    )
    expect(lastHeardCombatNoise(actor, room, now)).toBeUndefined()
})

function observerView() {
    const observer = chestHero('observer', { x: 56, y: 72 })
    const actor = chestHero('secret-caster', { x: 152, y: 72 })
    actor.movement.mode = 'sneaking'
    const navigation = chestNavigation()
    const view = {
        observer,
        now,
        getCharacter: (id: string) =>
            [actor, observer].find((c) => c.id === id),
        navigation,
    }
    const project = (event: GameEventPayload) => observeCombatEvent(event, view)
    return { actor, observer, view, navigation, project }
}

it('hides aim and cancellation, projects a coarse sound at release and keeps the owner trajectory', () => {
    const { actor, observer, view, navigation, project } = observerView()
    const aim: GameEventPayload = {
        actorId: actor.id,
        targetId: observer.id,
        kind: 'attack',
        attackOrigin: 'ability',
        actionId: actor.id + ':1',
        abilityId: 'sniper_shot',
        delivery: 'ranged_physical',
        attackGeometry: { kind: 'circle', center: actor.position, radius: 32 },
    }
    expect(project(aim)).toBeUndefined()
    expect(project({ ...aim, phase: 'interrupted' })).toBeUndefined()
    const launch = withWorldSound<GameEventPayload>(
        {
            ...aim,
            phase: 'completed',
            projectile: { origin: actor.position, endpoint: observer.position },
        },
        'attack',
        actor.locationId,
        actor.position,
        { sourceActorId: actor.id }
    )
    const audible = project(launch)
    const id = audible?.heardAction?.id
    expect(id).toMatch(/^heard-action:/)
    const second = chestHero('second', { ...observer.position })
    const other = observeCombatEvent(launch, { ...view, observer: second })
    expect(other?.heardAction?.id).toBeDefined()
    expect(other?.heardAction?.id).not.toBe(id)
    expect(audible).toEqual({
        kind: 'heard_action',
        heardAction: {
            id,
            locationId: actor.locationId,
            effect: 'attack',
            side: 1,
            faint: false,
        },
    })
    expect(project(launch)).toEqual(audible)
    expect(
        observeCombatEvent(launch, { ...view, observer: actor })
    ).toMatchObject({
        ...launch,
        audioCue: { position: actor.position },
    })
    navigation.grid.solid[4 * navigation.grid.width + 6] = true
    expect(project(launch)?.heardAction?.faint).toBe(true)
    observer.position.x -= 1
    expect(project(launch)).toBeUndefined()
    navigation.grid.solid.fill(false)
    observer.position = { x: 143, y: 72 }
    expect(project(launch)?.projectile).toEqual(launch.projectile)
})

it('projects even a self-targeted hidden prayer only to an authorized, active, nearby listener', () => {
    const { actor, observer, project } = observerView()
    const event: GameEventPayload = {
        kind: 'cast',
        abilityId: 'pray',
        actorId: actor.id,
        targetId: actor.id,
        phase: 'started',
    }
    expect(project(event)).toMatchObject({
        kind: 'heard_action',
        heardAction: { effect: 'prayerWhisper', side: 1, faint: true },
    })
    expect(project({ ...event, audienceIds: [actor.id] })).toBeUndefined()
    expect(project({ ...event, phase: 'completed' })).toBeUndefined()
    expect(
        project({ ...event, abilityId: 'chains' })?.heardAction?.effect
    ).toBe('magicCast')
    observer.connected = false
    expect(project(event)).toBeUndefined()
    observer.connected = true
    observer.position.x = actor.position.x - 129
    expect(project(event)).toBeUndefined()
    observer.position.x += 1
    expect(project(event)?.heardAction).toBeDefined()
    observer.locationId = 'other-map'
    expect(project(event)).toBeUndefined()
})
