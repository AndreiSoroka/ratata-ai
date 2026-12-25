import {
    FARM_ACTION_COOLDOWN_MS,
    FARM_INTERACTION_RANGE,
    FARM_SOW_CHARGE_INTERVAL_MS,
    FARM_SOW_SEEDS,
    type FarmClientMessage,
    type FarmPlotSnapshot,
    type GameEventPayload,
    type ProfessionActionSnapshot,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { PlayerAdventure } from './adventureState'
import type { GameCharacter } from './character'
import { recordFarmPractice } from './farmingPractice'
import {
    farmGrowthDuration,
    farmSowDuration,
    farmSowEnergyUnits,
    sowEnergyScale,
} from './farmParameters'
import { pauseSowingEnergyRecovery } from './fieldWorkRecovery'
import { consumeInventoryItems } from './inventory'
import { canConsumeInventoryItems } from './inventoryStacks'
import { resetMartyrStreak } from './martyr'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { setAuthoredNotice } from './notices'
import {
    clearProfessionAction,
    startProfessionAction,
} from './professionAction'
import {
    confirmLifeWorkSpends,
    recordResourceSpend,
    type ResourceSpendReceipt,
} from './resourcePractice'
import { canPerformSkillAction } from './skillProgression'
import { parkCart } from './worldCart'

export interface FarmSowReceipt {
    readonly plotId: string
    readonly startedAt: number
    readonly completesAt: number
    state: 'pending' | 'completed' | 'interrupted'
}

interface PendingSow {
    actor: GameCharacter
    state: PlayerAdventure
    plot: FarmPlotSnapshot
    message: FarmClientMessage
    receipt: FarmSowReceipt
    professionAction: ProfessionActionSnapshot
    origin: Vector2
    energyUnits: number
    chargedEnergyUnits: number
    spends: ResourceSpendReceipt[]
    growMs: number
    resumeRecovery: () => void
    interrupt: () => void
}

const sowCost = { wheat_seed: FARM_SOW_SEEDS }

export type FarmContinuation = (
    actor: GameCharacter,
    message: FarmClientMessage,
    receipt: FarmSowReceipt,
    now: number
) => boolean

export class FarmSowing {
    private readonly pending = new Map<string, PendingSow>()

    public constructor(private readonly onSown: (plotId: string) => void) {}

    public forActor(actor: GameCharacter): FarmSowReceipt | undefined {
        for (const sow of this.pending.values()) {
            if (sow.actor === actor) {
                return sow.receipt
            }
        }
        return undefined
    }

    public until(plotId: string): number | undefined {
        return this.pending.get(plotId)?.receipt.completesAt
    }

    public advance(
        now: number,
        allowed: FarmContinuation,
        navigationFor?: (locationId: string) => NavigationService
    ): GameEventPayload[] {
        const events: GameEventPayload[] = []
        for (const sow of this.pending.values()) {
            if (
                !canContinue(sow, now, navigationFor) ||
                !allowed(sow.actor, sow.message, sow.receipt, now)
            ) {
                sow.interrupt()
                continue
            }
            const complete = now >= sow.receipt.completesAt
            if (complete && !canPerformSkillAction(sow.actor, now)) {
                sow.interrupt()
                continue
            }
            if (!canConsumeInventoryItems(sow.actor.inventory, sowCost)) {
                sow.interrupt()
                setAuthoredNotice(sow.state, 'farm.seedRequired')
                continue
            }
            if (!this.charge(sow, now, complete)) {
                sow.interrupt()
                continue
            }
            if (complete) {
                this.releaseSow(sow)
                events.push(...this.complete(sow, now))
            }
        }
        return events
    }

    private charge(sow: PendingSow, now: number, complete: boolean): boolean {
        const { actor, energyUnits, receipt } = sow
        const elapsed = now - receipt.startedAt
        const installments = Math.floor(elapsed / FARM_SOW_CHARGE_INTERVAL_MS)
        const totalInstallments =
            (receipt.completesAt - receipt.startedAt) /
            FARM_SOW_CHARGE_INTERVAL_MS
        // Cumulative thousandths carry remainders between installments and collect
        // every elapsed installment once even if a simulation tick arrives late.
        const due = complete
            ? energyUnits
            : Math.floor((energyUnits * installments) / totalInstallments)
        const amount = (due - sow.chargedEnergyUnits) / sowEnergyScale
        if (amount <= 0) {
            return true
        }
        if (actor.energy + 1e-8 < amount) {
            return false
        }
        const spend = recordResourceSpend(
            actor,
            'energy',
            actor.spendEnergy(amount, now)
        )
        if (spend !== undefined) {
            sow.spends.push(spend)
        }
        sow.chargedEnergyUnits = due
        return true
    }

    private complete(
        {
            actor,
            plot,
            receipt,
            state,
            energyUnits,
            growMs,
            spends,
        }: PendingSow,
        now: number
    ): GameEventPayload[] {
        if (!consumeInventoryItems(actor.inventory, sowCost)) {
            receipt.state = 'interrupted'
            setAuthoredNotice(state, 'farm.seedRequired')
            return []
        }
        const practice = confirmLifeWorkSpends(actor, spends, now)
        resetMartyrStreak(actor)
        plot.phase = 'growing'
        plot.readyAt = now + growMs
        state.gatherAllowedAt = now + FARM_ACTION_COOLDOWN_MS
        this.onSown(plot.id)
        receipt.state = 'completed'
        recordFarmPractice(actor, 'sow')
        setAuthoredNotice(state, 'farm.sown', {
            energy: energyUnits / sowEnergyScale,
            seconds: growMs / 1000,
        })
        return [
            { actorId: actor.id, plotId: plot.id, kind: 'farm_sow' },
            ...practice,
        ]
    }

    public start(
        actor: GameCharacter,
        state: PlayerAdventure,
        plot: FarmPlotSnapshot,
        message: FarmClientMessage,
        now: number
    ): void {
        if (plot.phase !== 'bare') {
            setAuthoredNotice(state, 'notice.plotAlreadySown')
            return
        }
        if (this.pending.has(plot.id)) {
            setAuthoredNotice(state, 'farm.sowingBusy')
            return
        }
        const energyUnits = farmSowEnergyUnits(actor)
        const energy = energyUnits / sowEnergyScale
        if (actor.energy < energy) {
            setAuthoredNotice(state, 'notice.farmEnergy', { energy })
            return
        }
        if (!canConsumeInventoryItems(actor.inventory, sowCost)) {
            setAuthoredNotice(state, 'farm.seedRequired')
            return
        }
        const duration = farmSowDuration(actor)
        const receipt: FarmSowReceipt = {
            plotId: plot.id,
            startedAt: now,
            completesAt: now + duration,
            state: 'pending',
        }
        actor.interruptWork?.()
        parkCart(actor)
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        actor.lockAction(now, duration)
        const sow: PendingSow = {
            actor,
            state,
            plot,
            message,
            receipt,
            professionAction: startProfessionAction(
                actor,
                'sowing',
                now,
                receipt.completesAt
            ),
            origin: { ...actor.position },
            energyUnits,
            chargedEnergyUnits: 0,
            spends: [],
            growMs: farmGrowthDuration(actor),
            resumeRecovery: pauseSowingEnergyRecovery(
                actor,
                now,
                receipt.completesAt
            ),
            interrupt: () => {
                this.releaseSow(sow)
                receipt.state = 'interrupted'
                setAuthoredNotice(state, 'farm.sowingInterrupted')
            },
        }
        actor.interruptWork = sow.interrupt
        this.pending.set(plot.id, sow)
        setAuthoredNotice(state, 'farm.sowing', { seconds: duration / 1000 })
    }

    private releaseSow({
        actor,
        plot,
        receipt,
        professionAction,
        interrupt,
        resumeRecovery,
    }: PendingSow): void {
        this.pending.delete(plot.id)
        resumeRecovery()
        if (actor.interruptWork === interrupt) {
            actor.interruptWork = undefined
        }
        const cleared = clearProfessionAction(actor, professionAction)
        if (cleared && actor.actionLockUntil === receipt.completesAt) {
            actor.actionLockUntil = 0
        }
    }
}

function canContinue(
    { actor, origin, plot }: PendingSow,
    now: number,
    navigationFor?: (locationId: string) => NavigationService
): boolean {
    const input = actor.getMoveInput()
    return (
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        actor.stunUntil <= now &&
        plot.phase === 'bare' &&
        distance(actor.position, origin) <= 1e-8 &&
        !actor.hasPath() &&
        input.x === 0 &&
        input.y === 0 &&
        canReachPlot(actor, plot, navigationFor?.(plot.locationId))
    )
}

export function canReachPlot(
    actor: GameCharacter,
    plot: FarmPlotSnapshot | undefined,
    navigation?: NavigationService
): plot is FarmPlotSnapshot {
    return (
        actor.locationId === plot?.locationId &&
        distance(actor.position, plot.position) <= FARM_INTERACTION_RANGE &&
        (navigation === undefined ||
            navigation.hasLineOfSight(actor.position, plot.position))
    )
}
