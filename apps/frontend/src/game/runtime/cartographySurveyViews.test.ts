import type { Vector2 } from '@my-game-ratata/contracts'
import type { Engine } from 'excalibur'
import { expect, it, vi } from 'vitest'

import { atlasFixture } from '../testing/cartographyFixtures'
import { CartographySurveyViews } from './cartographySurveyViews'

interface ViewActor {
    pos: Vector2
    graphics: { isVisible: boolean }
    kill: ReturnType<typeof vi.fn>
}

vi.mock('excalibur', () => ({
    Actor: class {
        public graphics = { isVisible: true, use: vi.fn<(graphic: unknown) => void>() }
        public kill = vi.fn<() => void>()
    },
    Canvas: class {},
    vec: (x: number, y: number) => ({ x, y }),
}))

it('renders only authoritative available views and clears them when they leave the scene', () => {
    const actors: ViewActor[] = []
    const views = new CartographySurveyViews({
        add: (actor: ViewActor) => actors.push(actor),
    } as unknown as Engine)
    const { snapshot, player } = atlasFixture()
    snapshot.cartography!.maps[0] = {
        ...snapshot.cartography!.maps[0]!,
        areas: [],
    }
    snapshot.cartography!.surveys = [
        { id: 'new', position: { x: 40, y: 25 } },
        { id: 'known', position: { x: 18, y: 25 }, recordedOn: ['sheet-1'] },
    ]
    views.sync(snapshot, player, () => true)
    expect(actors).toHaveLength(1)
    expect(actors[0]?.pos).toEqual({ x: 40, y: 18 })
    views.sync(snapshot, player, () => false)
    expect(actors).toHaveLength(1)
    expect(actors[0]?.graphics.isVisible).toBe(false)
    views.clear()
    expect(actors[0]?.kill).toHaveBeenCalledOnce()
})
