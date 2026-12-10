import {
    plotMaterials,
    type PlotPiece,
    plotPieceCost,
    type ProfessionActionSnapshot,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import { adjacent, occupied, workPath } from './constructionApproach'
import { operationCost, recordConstruction } from './constructionPractice'
import { refreshRelated, type Site, workableParts } from './constructionSite'
import { setConstructionPath } from './doorNavigation'
import { consumeInventoryItems } from './inventory'
import { accepted, failed, type Outcome } from './plotPlacement'
import type { PlotWorld } from './plotWorld'
import {
    clearProfessionAction,
    startProfessionAction,
} from './professionAction'
import type { GameRoom } from './room'
import { canPerformSkillAction } from './skillActionAvailability'
import { unsafeWorkPoint } from './workerRequestSafety'
import { parkCart } from './worldCart'
import type { WorldLocations } from './worldLocations'

interface Job {
    actor: GameCharacter
    site: Site
    piece: PlotPiece
    damage: number
    life: number
    cancel: () => void
    deadline: number
    receipt?: ProfessionActionSnapshot
    trial: string | undefined
    energy: number
}

export interface ConstructionEnvironment {
    actors: ReadonlyMap<string, GameCharacter>
    world: WorldLocations
    fixtures: PlotWorld
    sites: Map<string, Site>
    room: GameRoom
}

export function present(actor: GameCharacter) {
    return (
        actor.alive &&
        actor.trainingTarget === undefined &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        (actor.controllerKind !== 'network_player' || actor.connected)
    )
}
const unavailable =
    'Нужны материалы, свободный подход или новый уровень планировщика.'

export class ConstructionWork {
    private readonly jobs = new Map<GameCharacter, Job>()
    public readonly finishedTrial = new WeakMap<GameCharacter, string>()
    public constructor(
        private readonly env: ConstructionEnvironment,
        private readonly notice: (actor: GameCharacter, result: Outcome) => void
    ) {}
    public active(actor: GameCharacter) {
        return this.jobs.get(actor)?.site.plot.id
    }
    public stopSite(site: Site) {
        for (const job of this.jobs.values()) {
            if (job.site === site) {
                this.stop(job.actor)
            }
        }
    }
    public stop(actor: GameCharacter) {
        const job = this.jobs.get(actor)
        if (job === undefined) {
            return
        }
        this.jobs.delete(actor)
        if (actor.interruptWork === job.cancel) {
            actor.interruptWork = undefined
        }
        actor.clearPath()
        const action = job.receipt
        if (
            action !== undefined &&
            clearProfessionAction(actor, action) &&
            actor.actionLockUntil === action.completesAt
        ) {
            actor.actionLockUntil = 0
        }
    }

    public start(
        actor: GameCharacter,
        site: Site,
        now: number,
        trial?: string
    ) {
        if (
            this.jobs.has(actor) ||
            !this.allowed(actor, site, now, trial) ||
            !canPerformSkillAction(actor, now)
        ) {
            return failed('Сейчас это недоступно.')
        }
        if (actor.energy < operationCost(actor).energy) {
            return failed('Не хватает сил.')
        }
        const choice = this.choose(actor, site, now)
        if (choice === undefined) {
            return failed(unavailable)
        }
        cancelCharacterControl(actor)
        parkCart(actor)
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        this.assign(actor, site, now, choice, trial)
        return accepted('Строительство началось.')
    }
    private assign(
        actor: GameCharacter,
        site: Site,
        now: number,
        choice: { piece: PlotPiece; path: Vector2[] },
        trial?: string
    ) {
        const job: Job = {
            actor,
            site,
            piece: choice.piece,
            trial,
            damage: actor.combat.hpDamageSequence,
            life: actor.deathSequence,
            deadline: now + 30000,
            energy: operationCost(actor).energy,
            cancel: () => this.stop(actor),
        }
        this.jobs.set(actor, job)
        actor.interruptWork = job.cancel
        if (choice.path.length > 0) {
            setConstructionPath(actor, choice.path)
        } else {
            this.begin(job, now)
        }
    }
    private choose(actor: GameCharacter, site: Site, now: number) {
        const { plot } = site
        const location = this.env.world.get(plot.locationId)
        const claimed = new Set<string>()
        const free = { ...plot.stock }
        for (const job of this.jobs.values()) {
            if (job.site !== site) {
                continue
            }
            claimed.add(job.piece.id)
            const cost = plotPieceCost(job.piece)
            for (const mat of plotMaterials) {
                free[mat] = (free[mat] ?? 0) - (cost[mat] ?? 0)
            }
        }
        for (const piece of workableParts(site)) {
            const cost = plotPieceCost(piece)
            if (
                claimed.has(piece.id) ||
                plotMaterials.some((mat) => (free[mat] ?? 0) < (cost[mat] ?? 0))
            ) {
                continue
            }
            if (
                occupied(
                    plot,
                    piece,
                    location,
                    this.env.actors.values(),
                    now,
                    actor
                )
            ) {
                continue
            }
            const path = workPath(location.navigation, actor, plot, piece)
            if (path !== undefined) {
                return { path, piece }
            }
        }
        return undefined
    }
    private allowed(
        actor: GameCharacter,
        site: Site,
        now: number,
        trial?: string
    ) {
        const { room, actors } = this.env
        if (
            !present(actor) ||
            actors.get(actor.id) !== actor ||
            actor.locationId !== site.plot.locationId ||
            room.social.exchanges.isPaused(actor.id)
        ) {
            return false
        }
        if (trial === undefined) {
            return room.workerRequests.allowsWork(actor.id, 'construction')
        }
        return (
            room.workerRequests.constructionTrial(actor.id, site.plot.id) ===
                trial && !unsafeWorkPoint(actor, actor, actors, room, now)
        )
    }
    private begin(job: Job, now: number) {
        const { actor } = job
        const { duration } = operationCost(actor)
        actor.lockAction(now, duration)
        job.receipt = startProfessionAction(
            actor,
            'building',
            now,
            now + duration
        )
    }
    public advance(now: number) {
        for (const job of [...this.jobs.values()]) {
            const { actor, trial, site, damage, life } = job
            if (
                actor.combat.hpDamageSequence !== damage ||
                actor.deathSequence !== life ||
                actor.interruptWork !== job.cancel ||
                !this.allowed(actor, site, now, trial) ||
                (now > job.deadline && job.receipt === undefined)
            ) {
                this.stop(actor)
                continue
            }
            this.step(job, now)
        }
    }
    private step(job: Job, now: number) {
        const { actor, site, piece, receipt } = job
        const location = this.env.world.get(site.plot.locationId)
        if (receipt === undefined && actor.hasPath()) {
            return
        }
        if (
            receipt !== undefined &&
            actor.actionLockUntil !== receipt.completesAt
        ) {
            this.stop(actor)
            return
        }
        if (receipt !== undefined && now < receipt.completesAt) {
            return
        }
        if (
            !canPerformSkillAction(actor, now) ||
            actor.energy < job.energy ||
            !adjacent(location.navigation, actor, site.plot, piece) ||
            occupied(site.plot, piece, location, this.env.actors.values(), now)
        ) {
            this.stop(actor)
            return
        }
        if (receipt === undefined) {
            this.begin(job, now)
            return
        }
        this.finish(job, now)
    }
    private finish(job: Job, now: number) {
        const { actor, site, piece, trial } = job
        const { actors, fixtures, sites } = this.env
        this.stop(actor)
        if (
            !site.pending.some((p) => p.id === piece.id) ||
            !consumeInventoryItems(site.inventory, plotPieceCost(piece))
        ) {
            return
        }
        actor.drainEnergy(job.energy)
        site.plot.built = [...site.plot.built, piece]
        fixtures.install(site.plot, piece)
        const planner = actors.get(site.plannerId)
        recordConstruction(actor, planner, site.receipts, piece)
        refreshRelated(site, planner, sites.values())
        if (trial !== undefined) {
            this.finishedTrial.set(actor, trial)
            return
        }
        if (site.plot.complete) {
            this.notice(actor, accepted('Постройка готова.'))
            return
        }
        const outcome = this.start(actor, site, now)
        if (!outcome.ok) {
            this.notice(actor, outcome)
        }
    }
}
