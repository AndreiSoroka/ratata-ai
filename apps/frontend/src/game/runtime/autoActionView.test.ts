import type {
    AdventureResourceNode,
    CharacterControlSnapshot,
    ItemId,
    Vector2,
} from '@my-game-ratata/contracts'
import type { Engine, ImageSource } from 'excalibur'
import { expect, it, vi } from 'vitest'

import { characterFixture } from '../testing/characterFixture'
import { AutoActionView } from './autoActionView'

interface Drawn {
    draw?: (ctx: CanvasRenderingContext2D) => void
    members?: { graphic: string | Drawn }[]
}
interface Badge {
    pos: Vector2
    graphics: { isVisible: boolean; use: ReturnType<typeof vi.fn<(graphic: Drawn) => void>> }
    kill: ReturnType<typeof vi.fn<() => void>>
}
vi.mock('excalibur', () => ({
    Actor: class {
        public pos = { x: 0, y: 0 }
        public graphics = { isVisible: true, use: vi.fn<(graphic: Drawn) => void>() }
        public kill = vi.fn<() => void>()
    },
    Canvas: class {
        public readonly draw: Drawn['draw']
        public constructor(options: Drawn) {
            this.draw = options.draw
        }
    },
    GraphicsGroup: class {
        public readonly members: Drawn['members']
        public constructor(options: Drawn) {
            this.members = options.members
        }
    },
    vec: (x: number, y: number) => ({ x, y }),
}))

const tree: AdventureResourceNode = {
    id: 'tree',
    locationId: 'map-2-2',
    source: 'tree',
    kind: 'wood',
    remaining: 8,
    position: { x: 10, y: 20 },
}
const gathering = {
    mode: 'action',
    targetId: 'tree',
    action: { kind: 'gather', nodeId: 'tree' },
} as const

function fixture() {
    const actors: Badge[] = []
    const images = new Map<ItemId, ImageSource>()
    for (const id of ['axe', 'grain', 'pickaxe', 'sapling'] as const)
        images.set(id, { toSprite: () => id } as unknown as ImageSource)
    const engine = { add: (actor: Badge) => actors.push(actor) } as unknown as Engine
    const position = { x: 100, y: 100 }
    return { actors, position, view: new AutoActionView(engine, images, () => position) }
}

it('follows the local body, reuses one badge through approach and energy waits, and clears it on loss of control', () => {
    const { actors, position, view } = fixture()
    const owner = characterFixture('owner', { control: { ...gathering, waiting: 'range' } })
    view.sync(undefined, [tree])
    expect(actors).toHaveLength(0)
    view.sync(owner, [])
    const badge = actors[0]!
    expect(badge.graphics.use.mock.lastCall?.[0].draw).toBeTypeOf('function')
    view.sync(owner, [tree])
    expect(badge.graphics.use.mock.lastCall?.[0].members?.[1]?.graphic).toBe('axe')
    view.sync({ ...owner, control: { ...gathering, waiting: 'resources' } }, [tree])
    expect(badge.graphics.use).toHaveBeenCalledTimes(2)
    expect(badge.graphics.isVisible).toBe(true)
    position.x += 5
    view.reposition()
    expect(badge.pos).toEqual({ x: 105, y: 51 })
    view.sync({ ...owner, alive: false }, [tree])
    expect(badge.graphics.isVisible).toBe(false)
    view.sync(owner, [tree])
    expect(badge.graphics.isVisible).toBe(true)
    view.sync({ ...owner, connected: false }, [tree])
    expect(badge.graphics.isVisible).toBe(false)
    view.sync({ ...owner, control: { mode: 'none', targetId: null } }, [tree])
    expect(badge.graphics.isVisible).toBe(false)
    view.dispose()
    expect(actors).toHaveLength(1)
    expect(badge.kill).toHaveBeenCalledOnce()
})

it('uses the tool for mining and the sapling graphic for planting', () => {
    const { actors, view } = fixture()
    const owner = characterFixture('owner', { control: gathering })
    view.sync(owner, [{ ...tree, kind: 'stone', source: 'stone' }])
    const badge = actors[0]!
    expect(badge.graphics.use.mock.lastCall?.[0].members?.[1]?.graphic).toBe('pickaxe')
    view.sync(
        {
            ...owner,
            control: {
                mode: 'action',
                targetId: null,
                action: { kind: 'plant_tree', position: owner.position },
            },
        },
        []
    )
    expect(badge.graphics.use.mock.lastCall?.[0].members?.[1]?.graphic).toBe('sapling')
    expect(actors).toHaveLength(1)
})

it('shows a grain badge with a separate bar during sowing and clears it at the deadline', () => {
    const { actors, view } = fixture()
    const owner = characterFixture('owner')
    const sow = { kind: 'sowing', startedAt: 1_000, completesAt: 16_000 } as const
    view.sync(owner, [], { professionAction: sow, serverTime: 1_000 })
    const badge = actors[0]!
    const graphic = badge.graphics.use.mock.lastCall?.[0]
    expect(graphic?.members?.[0]?.graphic).toMatchObject({
        members: [expect.anything(), { graphic: 'grain' }],
    })
    expect(graphic?.members?.[1]?.graphic).toMatchObject({ draw: expect.any(Function) })
    view.sync(owner, [], { professionAction: sow, serverTime: 2_500 })
    expect(badge.graphics.use).toHaveBeenCalledTimes(2)
    view.sync(owner, [], { professionAction: sow, serverTime: 16_000 })
    expect(badge.graphics.isVisible).toBe(false)
})

it.each<[CharacterControlSnapshot, string]>([
    [{ mode: 'attack', targetId: 'enemy' }, '⚔'],
    [{ mode: 'follow', targetId: 'friend' }, '➤'],
    [{ mode: 'route', targetId: null }, '➜'],
    [{ mode: 'action', targetId: 'enemy', action: { kind: 'attack' } }, '⚔'],
    [{ mode: 'action', targetId: 'enemy', action: { kind: 'ability', abilityId: 'spark' } }, 'ϟ'],
    [
        {
            mode: 'action',
            targetId: null,
            action: { kind: 'prayer', intent: { mode: 'devotion' } },
        },
        '✦',
    ],
])('shows the glyph for a running control %#', (control, glyph) => {
    const { actors, view } = fixture()
    view.sync(characterFixture('owner', { control }), [])
    const noop = () => undefined
    const fillText = vi.fn<CanvasRenderingContext2D['fillText']>()
    actors[0]?.graphics.use.mock.lastCall?.[0].draw?.({
        beginPath: noop,
        arc: noop,
        fill: noop,
        stroke: noop,
        fillText,
    } as unknown as CanvasRenderingContext2D)
    expect(fillText).toHaveBeenCalledExactlyOnceWith(glyph, 9, 9)
})

it('leaves a single automatic approach and strike to its normal animation', () => {
    const { actors, view } = fixture()
    const owner = characterFixture('owner', {
        control: {
            mode: 'action',
            targetId: 'enemy',
            action: { kind: 'attack', targetId: 'enemy', once: true },
        },
    })
    view.sync(owner, [])
    expect(actors).toHaveLength(0)
})
