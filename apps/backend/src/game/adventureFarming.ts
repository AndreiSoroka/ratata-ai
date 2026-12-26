import {
    ABANDONED_FARM_PLOTS,
    authoredMessage,
    FARM_ACTION_COOLDOWN_MS,
    FARM_HARVEST_GRAIN,
    FARM_HARVEST_SEED_DROPS,
    FARM_INTERACTION_RANGE,
    FARM_PLOTS,
    FARM_RESTORE_ENERGY,
    type FarmClientMessage,
    type FarmPlotDefinition,
    type FarmPlotSnapshot,
    type GameEventPayload,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { recordFarmPractice } from './farmingPractice'
import { farmHarvestGrain } from './farmParameters'
import {
    canReachPlot,
    type FarmContinuation,
    FarmSowing,
    type FarmSowReceipt,
} from './farmSowing'
import { interactionRangeText } from './interactionRangeText'
import { addInventoryItems, createItemInstance } from './inventory'
import { resetMartyrStreak } from './martyr'
import type { NavigationService } from './navigation'
import { setAuthoredNotice, setNotice } from './notices'
import { canPerformSkillAction } from './skillProgression'
import { revealOnNoise } from './stealth'
import { withWorldSound } from './worldSound'

export type { FarmSowReceipt } from './farmSowing'

export class AdventureFarming {
    private readonly plots: FarmPlotSnapshot[]
    private readonly seedYields = new Map<string, number>()
    private readonly sowing = new FarmSowing((plotId) =>
        this.seedYields.set(plotId, rollHarvestSeeds(this.random))
    )

    public constructor(
        definitions: readonly FarmPlotDefinition[] = [
            ...FARM_PLOTS,
            ...ABANDONED_FARM_PLOTS,
        ],
        private readonly random: () => number = Math.random
    ) {
        this.plots = definitions.map(
            ({ initiallyOvergrown, initiallyRipe, ...definition }) => ({
                ...structuredClone(definition),
                phase:
                    initiallyOvergrown === true
                        ? 'overgrown'
                        : initiallyRipe === true
                          ? 'ripe'
                          : 'bare',
                readyAt: 0,
            })
        )
        for (const plot of this.plots) {
            if (plot.phase === 'ripe') {
                this.seedYields.set(plot.id, rollHarvestSeeds(this.random))
            }
        }
    }

    public registerBed(plot: FarmPlotDefinition): void {
        if (!this.plots.some(({ id }) => id === plot.id)) {
            this.plots.push({ ...plot, phase: 'bare', readyAt: 0 })
        }
    }

    public canRemoveBed(id: string): boolean {
        return (
            this.sowing.until(id) === undefined &&
            this.plots.some((plot) => plot.id === id && plot.phase === 'bare')
        )
    }

    public removeBed(id: string): void {
        if (this.canRemoveBed(id)) {
            this.plots.splice(
                this.plots.findIndex((plot) => plot.id === id),
                1
            )
            this.seedYields.delete(id)
        }
    }

    public snapshot(locationId: string, now: number): FarmPlotSnapshot[] {
        return this.plots
            .filter((plot) => plot.locationId === locationId)
            .map((plot) => {
                const sowingUntil = this.sowing.until(plot.id)
                return {
                    ...plot,
                    position: { ...plot.position },
                    phase: phaseAt(plot, now),
                    ...(sowingUntil === undefined ? {} : { sowingUntil }),
                }
            })
    }

    public pendingSow(actor: GameCharacter): FarmSowReceipt | undefined {
        return this.sowing.forActor(actor)
    }

    public act(
        actor: GameCharacter,
        state: PlayerAdventure,
        message: FarmClientMessage,
        now: number,
        navigation?: NavigationService
    ): GameEventPayload[] {
        const plot = this.plots.find(
            (candidate) => candidate.id === message.plotId
        )
        if (this.pendingSow(actor) !== undefined) {
            setAuthoredNotice(state, 'notice.waitToWork')
            return []
        }
        if (!canWork(actor, plot, now, navigation)) {
            setNotice(
                state,
                `Для работы нужна грядка ${interactionRangeText(FARM_INTERACTION_RANGE, navigation?.grid.tileWidth)} в твоей локации.`,
                authoredMessage('farm.nearby')
            )
            return []
        }
        if (now < state.gatherAllowedAt) {
            setAuthoredNotice(state, 'notice.waitToWork')
            return []
        }
        if (message.action === 'restore') {
            return restore(actor, state, plot, now)
        }
        if (plot.phase === 'overgrown') {
            setAuthoredNotice(state, 'farm.restoreRequired')
            return []
        }
        if (message.action === 'sow') {
            this.sowing.start(actor, state, plot, message, now)
            return []
        }
        const events = harvest(
            actor,
            state,
            plot,
            now,
            this.seedYields.get(plot.id) ?? 0
        )
        if (events.length > 0) {
            this.seedYields.delete(plot.id)
            recordFarmPractice(actor, 'harvest')
        }
        return events
    }

    public advanceSowing(
        now: number,
        allowed: FarmContinuation,
        navigationFor?: (locationId: string) => NavigationService
    ): GameEventPayload[] {
        return this.sowing.advance(now, allowed, navigationFor)
    }
}

function canWork(
    actor: GameCharacter,
    plot: FarmPlotSnapshot | undefined,
    now: number,
    navigation?: NavigationService
): plot is FarmPlotSnapshot {
    return (
        canPerformSkillAction(actor, now) &&
        canReachPlot(actor, plot, navigation)
    )
}

function phaseAt(
    plot: FarmPlotSnapshot,
    now: number
): FarmPlotSnapshot['phase'] {
    return plot.phase === 'growing' && now >= plot.readyAt ? 'ripe' : plot.phase
}

function restore(
    actor: GameCharacter,
    state: PlayerAdventure,
    plot: FarmPlotSnapshot,
    now: number
): GameEventPayload[] {
    if (plot.phase !== 'overgrown') {
        setAuthoredNotice(state, 'farm.notOvergrown')
        return []
    }
    const energy = FARM_RESTORE_ENERGY
    if (actor.energy < energy) {
        setAuthoredNotice(state, 'farm.restoreEnergy', { energy })
        return []
    }
    actor.spendEnergy(energy, now)
    resetMartyrStreak(actor)
    plot.phase = 'bare'
    state.gatherAllowedAt = now + FARM_ACTION_COOLDOWN_MS
    setAuthoredNotice(state, 'farm.restored', { energy })
    return [{ actorId: actor.id, plotId: plot.id, kind: 'farm_restore' }]
}

function harvest(
    actor: GameCharacter,
    state: PlayerAdventure,
    plot: FarmPlotSnapshot,
    now: number,
    seedQuantity: number
): GameEventPayload[] {
    if (phaseAt(plot, now) !== 'ripe') {
        setAuthoredNotice(
            state,
            plot.phase === 'bare' ? 'farm.sowFirst' : 'farm.notRipe'
        )
        return []
    }
    const seeds =
        seedQuantity > 0 ? [createItemInstance('wheat_seed', seedQuantity)] : []
    const preferred = farmHarvestGrain(actor)
    const addHarvest = (grain: number) =>
        addInventoryItems(actor.inventory, [
            createItemInstance('grain', grain),
            ...seeds,
        ])
    let grain = preferred
    if (!addHarvest(preferred)) {
        grain =
            preferred > FARM_HARVEST_GRAIN && addHarvest(FARM_HARVEST_GRAIN)
                ? FARM_HARVEST_GRAIN
                : 0
    }
    if (grain === 0) {
        setAuthoredNotice(state, 'farm.noSpace')
        return []
    }
    resetMartyrStreak(actor)
    plot.phase = 'bare'
    plot.readyAt = 0
    state.gatherAllowedAt = now + FARM_ACTION_COOLDOWN_MS
    if (seedQuantity === 0) {
        setAuthoredNotice(state, 'farm.harvest', { grain })
    } else {
        setAuthoredNotice(state, 'farm.harvestWithSeeds', {
            seeds: seedQuantity,
            grain,
        })
    }
    revealOnNoise(actor)
    return [
        withWorldSound(
            {
                actorId: actor.id,
                plotId: plot.id,
                kind: 'farm_harvest',
                amount: grain,
            },
            'harvest',
            plot.locationId,
            plot.position
        ),
    ]
}

function rollHarvestSeeds(random: () => number): number {
    const roll = random() * 100
    let boundary = 0
    for (const drop of FARM_HARVEST_SEED_DROPS) {
        boundary += drop.weight
        if (roll < boundary) {
            return drop.quantity
        }
    }
    return 0
}
