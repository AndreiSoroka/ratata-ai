import { ABANDONED_FARM_PLOTS, FARM_PLOTS } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { adventureFixture, characterFixture, worldFixture } from '@/game/testing/characterFixture'

import { scenarioVisibleTargets } from './scenarioTargets'

it('offers a western plot in the grain scenario picker after it is cleared', () => {
    const player = characterFixture('hero')
    const north = FARM_PLOTS[0]!
    const west = ABANDONED_FARM_PLOTS[0]!
    const snapshot = {
        ...worldFixture([player]),
        adventure: {
            ...adventureFixture(),
            farmPlots: [
                { ...north, phase: 'bare' as const, readyAt: 0 },
                { ...west, phase: 'overgrown' as const, readyAt: 0 },
            ],
        },
    }
    const targets = () => scenarioVisibleTargets(snapshot, player, [], () => true)
    expect(targets().map(({ id }) => id)).toEqual([north.id])
    snapshot.adventure.farmPlots[1] = { ...west, phase: 'bare', readyAt: 0 }
    expect(targets().map(({ id }) => id)).toEqual([north.id, west.id])
})
