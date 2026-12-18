import { CART_HITCH_DISTANCE } from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { advanceCharacter, type MovementLeg } from '../src/game/movement'
import { abilityContext, abilityHero } from './abilityTestHelpers'
import { timedMovementFixture } from './timedMovementTestHelpers'

describe('walking a route through intermediate points', () => {
    it.each(['scripted', 'network_player'] as const)(
        'maintains the configured speed across a row of tiles for %s',
        (controller) => {
            const character = abilityHero('vanguard', 'humanoid', controller)
            const { navigation } = abilityContext([character])
            character.position = { x: 104, y: 104 }
            character.setPath(
                navigation.findPathWorld(character.position, { x: 264, y: 104 })
            )
            for (let tick = 1; tick <= 20; tick++) {
                advanceCharacter({
                    character,
                    navigation,
                    now: 1000 + tick * 50,
                    deltaMs: 50,
                })
                expect(character.velocity).toEqual({ x: 4.5, y: 0 })
            }
            expect(character.position).toEqual({ x: 194, y: 104 })
        }
    )

    it('arrives at exact coordinates even when diagonal substeps would round off the endpoint', () => {
        const character = abilityHero()
        const { navigation } = abilityContext([character])
        character.position = { x: 160, y: 193 }
        const endpoint = { x: 248, y: 264 }
        character.setPath(
            navigation.findPathWorld(character.position, endpoint)
        )
        for (let tick = 1; tick <= 50 && character.hasPath(); tick++) {
            advanceCharacter({
                character,
                navigation,
                now: 1000 + tick * 50,
                deltaMs: 50,
            })
        }
        expect(character.hasPath()).toBe(false)
        expect(character.position).toEqual(endpoint)
    })
})

describe('resolving movement legs', () => {
    it('records each turn for hazards and travel while resolving the tick just once', () => {
        const f = timedMovementFixture()
        const points = [
            { x: 108, y: 100 },
            { x: 108, y: 108 },
            { x: 140, y: 108 },
        ]
        f.actor.energy = 50
        f.actor.setPath([{ ...f.actor.position }, ...points])
        const travelSteps: MovementLeg[] = []
        const hazards: MovementLeg[] = []
        const onOrdinaryWalk = vi.fn<() => void>()
        advanceCharacter({
            character: f.actor,
            navigation: f.context.navigation,
            now: 1250,
            deltaMs: 250,
            travelSteps,
            onHazardMovement: (leg) => {
                hazards.push(leg)
            },
            onEnergyRegen: f.onEnergyRegen,
            onOrdinaryWalk,
            onNoise: f.onNoise,
        })
        expect(travelSteps.map(({ to }) => to)).toEqual([
            points[0],
            points[1],
            { x: 114.5, y: 108 },
        ])
        expect(hazards).toHaveLength(3)
        for (const [index, leg] of hazards.entries()) {
            expect(leg).toBe(travelSteps[index])
        }
        expect(f.actor.facing).toBe('right')
        expect(f.actor.velocity).toEqual({ x: 14.5, y: 8 })
        expect(f.actor.nextPathPoint()).toEqual(points[2])
        expect(f.updateFacing).toHaveBeenCalledOnce()
        expect(f.updateAnimation).toHaveBeenCalledOnce()
        expect(onOrdinaryWalk).toHaveBeenCalledOnce()
        expect(f.onEnergyRegen).toHaveBeenCalledOnce()
        expect(f.onNoise).toHaveBeenCalledOnce()
    })

    it('does not round up the last fraction of a tile or spend leftover time after arrival', () => {
        const f = timedMovementFixture()
        f.actor.setPath([
            { x: 105, y: 100 },
            { x: 105, y: 101 },
        ])
        f.step()
        expect(f.actor.position.x).toBe(104.5)
        expect(f.actor.nextPathPoint()).toEqual({ x: 105, y: 100 })
        f.step(1100)
        expect(f.actor.position).toEqual({ x: 105, y: 101 })
        expect(f.actor.hasPath()).toBe(false)
        expect(f.onMotionResolved).toHaveBeenLastCalledWith({
            continuationUntil: 1100,
        })
    })

    it('does not consume a blocked leg or cut a corner near a wall', () => {
        const f = timedMovementFixture()
        f.context.navigation.grid.solid[6 * 32 + 7] = true
        const wall = { x: 112, y: 100 }
        f.actor.setPath([{ x: 111.5, y: 100 }, wall, { x: 112, y: 116 }])
        f.step(1250, 250)
        expect(f.actor.position.x).toBeCloseTo(111.5)
        expect(f.actor.position.y).toBe(100)
        expect(f.actor.nextPathPoint()).toEqual(wall)
    })

    it('charges only the distance the cart can actually travel through waypoints', () => {
        const f = timedMovementFixture()
        f.actor.cart = {
            id: 'cart',
            kind: 'cart',
            position: { x: 100 - CART_HITCH_DISTANCE, y: 100 },
            facing: 'right',
            locationId: f.actor.locationId,
            carrierId: f.actor.id,
            attachmentRevision: 1,
            opened: false,
            contents: [],
        }
        f.actor.energy = 1
        f.actor.setPath([
            { x: 104, y: 100 },
            { x: 120, y: 100 },
        ])
        f.step(1250, 250)
        expect(f.actor.position.x).toBeCloseTo(107.5)
        expect(f.actor.energy).toBeCloseTo(0)
        expect(f.actor.nextPathPoint()).toEqual({ x: 120, y: 100 })
    })
})
