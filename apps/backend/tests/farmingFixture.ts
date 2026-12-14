import {
    FARM_PLOTS,
    type FarmClientMessage,
    type FarmPlotDefinition,
} from '@my-game-ratata/contracts'

import { AdventureService } from '../src/game/adventure'
import { GameCharacter } from '../src/game/character'
import { NavigationService } from '../src/game/navigation'

const flatNavigation = () =>
    new NavigationService({
        id: 'farm-fixture',
        width: 96,
        height: 96,
        tileWidth: 16,
        tileHeight: 16,
        solidLayerNames: [],
        solid: Array<boolean>(96 * 96).fill(false),
    })

export function plotAt(index: number): FarmPlotDefinition {
    const plot = FARM_PLOTS[index]
    if (plot === undefined) {
        throw new Error('Missing farm definition')
    }
    return plot
}

export function farmer(
    id: string,
    plot: FarmPlotDefinition,
    controllerKind: GameCharacter['controllerKind'] = 'network_player'
): GameCharacter {
    return new GameCharacter({
        id,
        nickname: id,
        archetype: 'human',
        controllerKind,
        faction: 'peaceful',
        spawnPosition: plot.position,
        locationId: plot.locationId,
    })
}

export function fixture(farmRandom: () => number = () => 0) {
    const clock = { now: 1_000 }
    const ripe = plotAt(0)
    const bare = plotAt(1)
    const service = new AdventureService({
        now: () => clock.now,
        farmRandom,
        resourceNodes: [],
        worldObjects: [],
    })
    return {
        clock,
        ripe,
        bare,
        service,
        actor: farmer('hero', bare),
        navigation: flatNavigation(),
    }
}

type FarmingFixture = ReturnType<typeof fixture>

export function act(
    service: AdventureService,
    actor: GameCharacter,
    plot: FarmPlotDefinition,
    action: FarmClientMessage['action']
) {
    return service.handle(
        actor,
        { type: 'farm_action', plotId: plot.id, action },
        []
    )
}

export function state(service: AdventureService, actor: GameCharacter) {
    return service.snapshot(actor.id, actor.locationId, actor)
}

export function advance(f: FarmingFixture, ms: number) {
    f.clock.now += ms
    return f.service.advanceFarmSowing(f.clock.now, () => f.navigation)
}

export function beginSow(f: FarmingFixture, actor: GameCharacter) {
    return f.service.handleResult(
        actor,
        { type: 'farm_action', plotId: f.bare.id, action: 'sow' },
        [actor],
        f.navigation,
        f.clock.now
    )
}
