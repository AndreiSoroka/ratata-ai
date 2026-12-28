import type { CharacterSnapshot } from '@my-game-ratata/contracts'
import { describe, expect, it } from 'vitest'

import { characterFixture } from '../testing/characterFixture'
import type { MotionMap } from './motionCollision'
import { RemotePlayerMotion } from './remotePlayerMotion'

function player(x: number, options: Partial<CharacterSnapshot> = {}) {
    return characterFixture('other', {
        position: { x, y: 88 },
        facing: 'right',
        animation: { action: 'walk', startedAt: 1000 },
        ...options,
    })
}

function setup() {
    const map: MotionMap = {
        width: 32,
        height: 32,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(32 * 32).fill(false),
    }
    const motion = new RemotePlayerMotion(player(80), 1000)
    motion.frame(1000, 0, 50, map)
    return { motion, map }
}

describe('remote player motion', () => {
    it('interpolates confirmed positions using two nominal ticks of delay', () => {
        const { motion, map } = setup()
        motion.observe(player(85), 1050, map)
        motion.observe(player(90, { facing: 'up' }), 1100, map)
        motion.frame(1100, 100, 50, map)
        expect(motion.position.x).toBe(80)

        motion.frame(1125, 125, 50, map)
        expect(motion.position.x).toBe(82.5)
        const latest = player(90, { facing: 'up' })
        expect(motion.presentation(latest)).toMatchObject({
            facing: 'right',
            animation: latest.animation,
            position: latest.position,
        })

        motion.frame(1200, 200, 50, map)
        expect(motion.position.x).toBe(90)
        motion.frame(2000, 1000, 50, map)
        expect(motion.position.x).toBe(90)
        expect(motion.presentation(latest).animation.action).toBe('idle')
    })

    it('uses the configured tick interval for the delay', () => {
        const { motion, map } = setup()
        motion.observe(player(88), 1040, map)
        motion.frame(1060, 60, 20, map)
        expect(motion.position.x).toBe(84)
    })

    it('resumes from the held position and interpolates a confirmed backward stop', () => {
        const { motion, map } = setup()
        motion.observe(player(85), 1050, map)
        motion.frame(1250, 250, 50, map)
        expect(motion.position.x).toBe(85)

        const stopped = player(82, { animation: { action: 'idle', startedAt: 1070 } })
        motion.observe(stopped, 1100, map)
        expect(motion.position.x).toBe(85)
        motion.frame(1260, 260, 50, map)
        expect(motion.position.x).toBeCloseTo(84.1)
        motion.observe(stopped, 1150, map)
        motion.frame(1270, 270, 50, map)
        expect(motion.position.x).toBeCloseTo(83.2)
        motion.observe(stopped, 1200, map)
        motion.frame(1290, 290, 50, map)
        expect(motion.position.x).toBe(82)
        motion.frame(1370, 370, 50, map)
        expect(motion.position.x).toBe(82)
        expect(motion.presentation(stopped).animation.action).toBe('idle')
    })

    it('pins the played bracket through a burst bigger than the sample queue', () => {
        const { motion, map } = setup()
        motion.observe(player(85), 1050, map)
        motion.frame(1125, 125, 50, map)
        expect(motion.position.x).toBe(82.5)

        for (let index = 2; index <= 12; index++) {
            motion.observe(player(75 + 5 * index), 1000 + 50 * index, map)
        }
        expect(motion.position.x).toBe(82.5)
        motion.frame(1735, 135, 50, map)
        expect(motion.position.x).toBe(84)
        motion.frame(1745, 145, 50, map)
        expect(motion.position.x).toBeGreaterThan(85)
        expect(motion.position.x).toBeLessThan(86)
    })

    it('ignores out-of-order samples and uses the current combat animation and facing', () => {
        const { motion, map } = setup()
        const attack = player(85, {
            facing: 'left',
            animation: { action: 'attack', startedAt: 1050 },
        })
        motion.observe(attack, 1050, map)
        motion.observe(player(200), 1020, map)
        expect(motion.presentation(attack)).toBe(attack)
        motion.frame(1200, 200, 50, map)
        expect(motion.position.x).toBe(85)
    })

    it('applies forced movement and death without playing stale confirmed positions', () => {
        const { motion, map } = setup()
        motion.observe(player(85), 1050, map)
        const dashed = player(120)
        dashed.movement = { ...dashed.movement!, dashing: true }
        motion.observe(dashed, 1100, map, true)
        expect(motion.position.x).toBe(120)
        motion.frame(1225, 225, 50, map)
        expect(motion.position.x).toBe(120)
        expect(motion.presentation(dashed)).toBe(dashed)

        motion.observe(player(125), 1150, map)
        const dead = player(130, { alive: false, animation: { action: 'death', startedAt: 1200 } })
        motion.observe(dead, 1200, map, true)
        expect(motion.position.x).toBe(130)
        expect(motion.presentation(dead)).toBe(dead)
        motion.frame(1400, 400, 50, map)
        expect(motion.position.x).toBe(130)
    })

    it('applies a confirmed discontinuity through an obstacle at its exact endpoint', () => {
        const { motion, map } = setup()
        map.solid[5 * map.width + 6] = true
        motion.observe(player(88), 1050, map)
        motion.observe(player(120), 1100, map)
        expect(motion.position.x).toBe(120)
        motion.frame(1200, 200, 50, map)
        expect(motion.position.x).toBe(120)
    })
})

describe('sparse remote playback', () => {
    const velocity = { x: 5, y: 0 }

    it('buffers one extra tick of confirmed walking through 35 ms delivery jitter', () => {
        const { map } = setup()
        const at = (time: number) => player(80 + time * 0.09, { velocity: { x: 4.5, y: 0 } })
        const motion = new RemotePlayerMotion(at(0), 1000, 50)
        let next = 100
        for (let frame = 0; frame <= 129; frame++) {
            const time = (frame * 1000) / 60
            const jitter = next % 200 === 0 ? 0 : 35
            if (time >= next + jitter) {
                motion.observe(at(next), 1000 + next, map, false, 50)
                next += 100
            }
            motion.frame(1000 + time, time, 50, map)
            expect(motion.position.x).toBeCloseTo(80 + Math.max(0, time - 150) * 0.09)
        }
        motion.frame(4000, 3000, 50, map)
        expect(motion.position.x).toBeCloseTo(at(next - 100).position.x)
    })

    it('holds out the idle interval before playing the first actual step', () => {
        const { map } = setup()
        const stationary = player(80, { animation: { action: 'idle', startedAt: 0 } })
        const motion = new RemotePlayerMotion(stationary, 1000, 50)
        motion.frame(1000, 0, 50, map)
        const next = player(85, { velocity })
        motion.observe(next, 1250, map, false, 50)
        motion.frame(1250, 250, 50, map)
        expect(motion.presentation(next).animation.action).toBe('idle')
        motion.frame(1350, 350, 50, map)
        expect(motion.position.x).toBe(80)
        motion.frame(1375, 375, 50, map)
        expect(motion.position.x).toBeCloseTo(82.5)
        motion.frame(1400, 400, 50, map)
        expect(motion.position.x).toBe(85)
    })

    it.each([0, 35])('keeps walking across cadence changes with %i ms jitter', (jitter) => {
        const { map } = setup()
        const at = (time: number) => player(80 + time * 0.09, { velocity: { x: 4.5, y: 0 } })
        let latest = at(0)
        const motion = new RemotePlayerMotion(latest, 1000, 50)
        const positions: number[] = []
        let next = 50
        for (let frame = 0; frame <= 60; frame++) {
            const time = (frame * 1000) / 60
            if (time >= next + (next === 400 ? jitter : 0)) {
                latest = at(next)
                motion.observe(latest, 1000 + next, map, false, 50)
                next += next >= 300 && next < 700 ? 100 : 50
            }
            motion.frame(1000 + time, time, 50, map)
            positions.push(motion.position.x)
            expect(motion.position.x).toBeLessThanOrEqual(latest.position.x)
            expect(motion.presentation(latest).animation.action).toBe(time < 100 ? 'idle' : 'walk')
        }
        for (let i = 7; i < positions.length; i++) {
            expect(positions[i]).toBeGreaterThan(positions[i - 1]!)
        }
        expect(positions[18]).toBeCloseTo(at(300 - 100).position.x)
        expect(positions[36]).toBeCloseTo(at(600 - 150).position.x)
        expect(positions.at(-1)).toBeCloseTo(at(1000 - 100).position.x)
    })

    it.each([
        { name: 'turn', x: 85, y: 93, dx: 0, dy: 5 },
        { name: 'reverse', x: 80, y: 88, dx: -5, dy: 0 },
        { name: 'stop', x: 85, y: 88, dx: 0, dy: 0 },
    ])('plays the confirmed step before a $name', ({ x, y, dx, dy }) => {
        const { map } = setup()
        const motion = new RemotePlayerMotion(player(80, { velocity }), 1000, 50)
        motion.frame(1000, 0, 50, map)
        const next = player(x, { position: { x, y }, velocity: { x: dx, y: dy } })
        motion.observe(next, 1100, map, false, 50)
        motion.frame(1100, 100, 50, map)
        motion.frame(1175, 175, 50, map)
        expect(motion.position).toEqual({ x: 82.5, y: 88 })
        motion.frame(1200, 200, 50, map)
        expect(motion.position).toEqual({ x: 85, y: 88 })
        motion.frame(1250, 250, 50, map)
        expect(motion.position).toEqual({ x, y })
    })

    it('does not reconstruct a turn after a correction that disagrees with the preceding step', () => {
        const { map } = setup()
        const motion = new RemotePlayerMotion(player(80, { velocity }), 1000, 50)
        motion.frame(1000, 0, 50, map)
        motion.observe(player(83, { velocity: { x: -5, y: 0 } }), 1100, map, false, 50)
        motion.frame(1200, 200, 50, map)
        expect(motion.position.x).toBeCloseTo(81.5)
    })

    it('rejects a step start inside a newly closed obstacle', () => {
        const { map } = setup()
        map.solid[5 * map.width + 6] = true
        const motion = new RemotePlayerMotion(player(80, { velocity: { x: 16, y: 0 } }), 1000, 50)
        const turn = player(96, { position: { x: 96, y: 104 }, velocity: { x: 0, y: 16 } })
        motion.observe(turn, 1100, map, false, 50)
        expect(motion.position).toEqual(turn.position)
    })
})
