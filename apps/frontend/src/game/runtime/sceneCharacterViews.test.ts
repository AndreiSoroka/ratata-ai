import type { CharacterSnapshot, WorldObjectSnapshot } from '@my-game-ratata/contracts'
import type { Engine } from 'excalibur'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { characterFixture, worldFixture } from '../testing/characterFixture'
import { type MapVisibility, updateObstacleVisibility } from './mapVisibility'
import { SceneCharacterViews } from './sceneCharacterViews'

const graphics = vi.hoisted(() => ({
    update: vi.fn<(body: unknown, snapshot: CharacterSnapshot, time: number) => void>(),
}))
vi.mock('./characterGraphics', () => ({
    CharacterGraphics: class {
        public update = graphics.update
    },
}))
vi.mock('./damageFeedback', () => ({
    DamageFeedback: class {
        public elapsed = () => undefined
        public clear = vi.fn<() => void>()
        public dispose = vi.fn<() => void>()
        public forget = vi.fn<() => void>()
        public show = vi.fn<() => void>()
    },
}))
vi.mock('excalibur', () => ({
    Actor: class {
        public pos = { x: 0, y: 0 }
        public z = 0
        public graphics = { use: vi.fn<() => void>(), isVisible: true, opacity: 1 }
    },
    Label: class {
        public text = ''
        public pos = { x: 0, y: 0 }
        public z = 0
        public graphics = { isVisible: true, opacity: 1 }
    },
    Font: class {},
    Rectangle: class {},
    Color: { White: 'white', Green: 'green', Red: 'red', fromHex: (hex: string) => hex },
    vec: (x: number, y: number) => ({ x, y }),
}))

interface FakeActor {
    pos: { x: number; y: number }
    z: number
    graphics: { use: () => void; opacity: number }
}
function setup() {
    let time = 0
    vi.spyOn(performance, 'now').mockImplementation(() => time)
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    const handlers = new Map<string, () => void>()
    const actors: FakeActor[] = []
    const removed = vi.fn<(id: string) => void>()
    const placed = vi.fn<() => void>()
    const off = vi.fn<(name: string, handler: () => void) => void>((name) => {
        handlers.delete(name)
    })
    const remove = vi.fn<(actor: FakeActor) => void>()
    const engine = {
        add: (actor: FakeActor) => actors.push(actor),
        remove,
        on: (name: string, handler: () => void) => handlers.set(name, handler),
        off,
    } as unknown as Engine
    const views = new SceneCharacterViews(engine, new Map(), removed, placed)
    views.setMap({
        width: 20,
        height: 20,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(400).fill(false),
    } as MapVisibility)
    const actor = characterFixture('npc', {
        position: { x: 80, y: 80 },
        velocity: { x: 5, y: 0 },
        animation: { action: 'walk', startedAt: 1000 },
    })
    views.sync({ ...worldFixture([actor], 1000), stepMs: 50 }, undefined, () => true)
    return {
        views,
        actors,
        removed,
        placed,
        off,
        remove,
        frame: (now: number) => {
            time = now
            handlers.get('preupdate')?.()
        },
        draw: () => handlers.get('postdraw')?.(),
    }
}
afterEach(() => {
    vi.restoreAllMocks()
    graphics.update.mockClear()
})

it('reuses unchanged health graphics and updates opacity independently of the visible ratio', () => {
    const { views, actors } = setup()
    try {
        const back = actors[2]!.graphics
        const fill = actors[3]!.graphics
        const sync = (snapshot: CharacterSnapshot, playerId?: string) =>
            views.sync(worldFixture([snapshot]), playerId, () => true)
        sync(characterFixture('npc', { position: { x: 91, y: 80 } }))
        expect(fill.use).toHaveBeenCalledOnce()

        const injured = characterFixture('npc', { health: { kind: 'percent', percent: 35 } })
        sync(injured)
        expect(fill.use).toHaveBeenCalledTimes(2)
        sync({ ...injured, alive: false })
        expect(fill.opacity).toBe(0.35)
        expect(back.opacity).toBe(0.35)
        sync(injured, injured.id)
        expect(fill.opacity).toBe(0)
        sync({ ...injured, trainingTarget: { areaId: 'arena' } })
        expect(back.opacity).toBe(0)
        sync(injured)
        expect(fill.opacity).toBe(1)
        expect(fill.use).toHaveBeenCalledTimes(2)
    } finally {
        views.dispose()
    }
})

describe('scene character presentation scheduling', () => {
    it('moves body, name, health and sort keys together before camera callbacks and freezes after 200 ms', () => {
        const { views, actors, frame, placed } = setup()
        try {
            frame(50)
            expect(actors[0]?.pos).toEqual({ x: 85, y: 80 })
            expect(actors[1]?.pos).toEqual({ x: 85, y: 36 })
            expect(actors[2]?.pos).toEqual({ x: 69, y: 48 })
            expect(actors[3]?.pos).toEqual({ x: 69, y: 48 })
            expect(placed).toHaveBeenCalledOnce()
            frame(500)
            expect(views.position('npc')).toEqual({ x: 100, y: 80 })
            expect(graphics.update.mock.lastCall?.[1].animation.action).toBe('idle')
            const copied = views.rendered()
            copied[0]!.position.x = 999
            expect(views.position('npc')?.x).toBe(100)
        } finally {
            views.dispose()
        }
    })
    it('clears hidden/resumed motion, lost characters and subscriptions on disposal', () => {
        const { views, frame, actors, removed, off, remove } = setup()
        frame(50)
        document.dispatchEvent(new Event('visibilitychange'))
        frame(200)
        expect(actors[0]?.pos.x).toBe(85)
        expect(graphics.update.mock.lastCall?.[1].animation.action).toBe('idle')
        views.sync({ ...worldFixture([], 1100), tick: 3, stepMs: 50 }, undefined, () => true)
        expect(removed).toHaveBeenCalledWith('npc')
        expect(remove).toHaveBeenCalledTimes(4)
        views.dispose()
        views.dispose()
        expect(off).toHaveBeenCalledTimes(2)
        expect(off).toHaveBeenNthCalledWith(1, 'preupdate', expect.any(Function))
        expect(off).toHaveBeenNthCalledWith(2, 'postdraw', expect.any(Function))
    })

    it('uses the painted point and its snapshot reference even if a newer snapshot updated the body', () => {
        const { views, frame, draw } = setup()
        const owner = characterFixture('hero', {
            position: { x: 80, y: 80 },
            velocity: { x: 5, y: 0 },
            animation: { action: 'walk', startedAt: 1050 },
        })
        try {
            views.sync(
                { ...worldFixture([owner], 1050), tick: 2, stepMs: 50 },
                owner.id,
                () => true,
                { streamId: 1, seq: 1 }
            )
            frame(50)
            draw()
            const next = {
                ...owner,
                position: { x: 89, y: 80 },
                movement: { ...owner.movement!, continuationUntil: 1090 },
            }
            views.sync(
                { ...worldFixture([next], 1100), tick: 3, stepMs: 50 },
                owner.id,
                () => true,
                { streamId: 1, seq: 2 }
            )
            expect(views.position(owner.id)).toEqual({ x: 89, y: 80 })
            expect(views.beginStop(owner.id, 3)).toEqual({
                id: 3,
                streamId: 1,
                seq: 1,
                position: { x: 85, y: 80 },
            })
            frame(66)
            expect(views.position(owner.id)).toEqual({ x: 85, y: 80 })
        } finally {
            views.dispose()
        }
    })

    it('dims only other names and applies the focus to newly rendered characters', () => {
        const { views } = setup()
        const npc = characterFixture('npc')
        const other = characterFixture('other')
        const hero = characterFixture('hero')
        const deceased = characterFixture('deceased', { alive: false })
        try {
            views.sync(worldFixture([npc, other, hero], 1050), hero.id, () => true)
            views.setNameFocus(npc.id)
            expect(views.nameOpacity(npc.id)).toBe(1)
            expect(views.nameOpacity(other.id)).toBe(0.35)
            expect(views.nameOpacity(hero.id)).toBe(0)
            expect(views.body(other.id)?.graphics.opacity).toBe(1)

            views.sync(worldFixture([npc, other, hero, deceased], 1100), hero.id, () => true)
            expect(views.nameOpacity(deceased.id)).toBeCloseTo(0.55 * 0.35)
            views.setNameFocus(other.id)
            expect(views.nameOpacity(other.id)).toBe(1)
            expect(views.nameOpacity(npc.id)).toBe(0.35)

            views.setNameFocus(undefined)
            expect(views.nameOpacity(npc.id)).toBe(1)
            expect(views.nameOpacity(deceased.id)).toBe(0.55)
        } finally {
            views.dispose()
        }
    })

    it('restores visible labels when the focused character disappears or is hidden', () => {
        const { views } = setup()
        const npc = characterFixture('npc')
        const other = characterFixture('other')
        try {
            views.sync(worldFixture([npc, other], 1050), undefined, () => true)
            views.setNameFocus(npc.id)
            views.sync(worldFixture([other], 1100), undefined, () => true)
            expect(views.nameOpacity(other.id)).toBe(1)

            views.sync(worldFixture([npc, other], 1150), undefined, () => true)
            views.setNameFocus(npc.id)
            views.sync(worldFixture([npc, other], 1200), undefined, (actor) => actor.id !== npc.id)
            expect(views.nameOpacity(npc.id)).toBeUndefined()
            expect(views.nameOpacity(other.id)).toBe(1)
        } finally {
            views.dispose()
        }
    })
})

it('keeps the rescue countdown visible and on the server clock until revival or expiry', () => {
    const { views, actors, frame } = setup()
    const other = characterFixture('other')
    const target = characterFixture('npc', {
        alive: false,
        life: { retired: false, reviveMsLeft: 3100, reviveUntil: 4200 },
    })
    try {
        views.sync(worldFixture([target, other], 1100), undefined, () => true)
        views.setNameFocus(other.id)
        frame(2000)
        expect(actors[1]).toMatchObject({ text: 'npc · спасение 4 с' })
        expect(views.nameOpacity('npc')).toBe(1)
        target.life!.reviveMsLeft = 100
        views.sync(worldFixture([target, other], 4100), undefined, () => true)
        expect(actors[1]).toMatchObject({ text: 'npc · спасение 1 с' })
        target.life!.reviveMsLeft = 0
        views.sync(worldFixture([target, other], 4200), undefined, () => true)
        expect(actors[1]).toMatchObject({ text: 'npc' })
    } finally {
        views.dispose()
    }
})

it('hides an underground nameplate behind either half of a closed door', () => {
    const { views } = setup()
    const map: MapVisibility = {
        width: 10,
        height: 10,
        tileWidth: 16,
        tileHeight: 16,
        solid: Array<boolean>(100).fill(false),
    }
    const door: WorldObjectSnapshot = {
        id: 'door',
        kind: 'door',
        name: 'Door',
        position: { x: 80, y: 72 },
        bounds: { x: 64, y: 64, width: 32, height: 16 },
        depleted: false,
        door: { state: 'closed' },
    }
    const hero = characterFixture('hero', { position: { x: 80, y: 56 } })
    const enemies = [72, 88].map((x) =>
        characterFixture(`skeleton-${String(x)}`, { position: { x, y: 88 } })
    )
    const sync = (time: number) =>
        views.sync(worldFixture([hero, ...enemies], time), hero.id, () => true)
    const names = () => enemies.map(({ id }) => views.nameOpacity(id))
    try {
        views.setMap(map, true)
        updateObstacleVisibility(map, [], undefined, [door])
        sync(1050)
        expect(names()).toEqual([undefined, undefined])

        updateObstacleVisibility(map, [], undefined, [{ ...door, door: { state: 'open' } }])
        sync(1100)
        expect(names()).toEqual([1, 1])

        updateObstacleVisibility(map, [], undefined, [door])
        sync(1150)
        expect(names()).toEqual([undefined, undefined])

        views.setMap(map)
        sync(1200)
        expect(names()).toEqual([1, 1])
    } finally {
        views.dispose()
    }
})
