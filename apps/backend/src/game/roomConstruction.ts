import { randomUUID } from 'node:crypto'

import type {
    ConstructionSnapshot,
    PlotCommand,
    PlotFeedback,
    WorkerWorkTarget,
} from '@my-game-ratata/contracts'

import type { AdventureService } from './adventure'
import type { GameCharacter } from './character'
import { practiceFor } from './constructionPractice'
import { deliver, refreshSite, type Site } from './constructionSite'
import { ConstructionWork, present } from './constructionWork'
import { distance } from './math'
import { inReach } from './plotAccess'
import { hasDeed, voidDeed } from './plotItems'
import {
    accepted,
    failed,
    type Outcome,
    PlotPlacementRules,
} from './plotPlacement'
import { PlotProposals } from './plotProposals'
import { revise } from './plotRevision'
import { PlotWorld } from './plotWorld'
import type { GameRoom } from './room'
import { canPerformSkillAction } from './skillActionAvailability'
import { approach } from './workerNavigation'
import type { WorkerStepResult } from './workerRequestWork'
import type { WorldLocations } from './worldLocations'

export class RoomConstruction {
    private readonly sites = new Map<string, Site>()
    private readonly fixtures: PlotWorld
    private readonly feedback = new WeakMap<GameCharacter, PlotFeedback>()
    private readonly receipts = new WeakMap<
        GameCharacter,
        Map<string, Outcome>
    >()
    private readonly rules: PlotPlacementRules
    private readonly offers: PlotProposals
    private readonly work: ConstructionWork
    private readonly requests = new WeakMap<GameCharacter, number[]>()

    public constructor(
        private readonly room: GameRoom,
        private readonly world: WorldLocations,
        adventure: AdventureService,
        private readonly actors: ReadonlyMap<string, GameCharacter>
    ) {
        this.fixtures = new PlotWorld(world, adventure)
        this.rules = new PlotPlacementRules(world, adventure, this.sites)
        const env = {
            world,
            room,
            actors,
            fixtures: this.fixtures,
            sites: this.sites,
        }
        const notify = (actor: GameCharacter, result: Outcome) =>
            this.feedback.set(actor, { ...result, requestId: randomUUID() })
        this.offers = new PlotProposals(env, this.rules, notify)
        this.work = new ConstructionWork(env, notify)
    }
    public advance(now: number) {
        this.offers.advance(now)
        this.work.advance(now)
    }
    public stop(actor: GameCharacter) {
        this.work.stop(actor)
    }
    public view(actor: GameCharacter, now: number) {
        const construction: ConstructionSnapshot = { ...practiceFor(actor) }
        const feedback = this.feedback.get(actor)
        if (feedback !== undefined) {
            construction.feedback = feedback
        }
        const proposal = this.offers.view(actor, now)
        if (proposal !== undefined) {
            construction.proposal = proposal
        }
        const working = this.work.active(actor)
        if (working !== undefined) {
            construction.working = working
        }
        const plots = [...this.sites.values()]
            .filter((s) => s.plot.locationId === actor.locationId)
            .map(({ plot }) => ({ ...plot, canEdit: hasDeed(actor, plot.id) }))
        return { plots, construction }
    }
    public handle(actor: GameCharacter, message: PlotCommand, now: number) {
        const { requestId } = message
        const history = this.receipts.get(actor) ?? new Map<string, Outcome>()
        const prev = history.get(requestId)
        if (prev !== undefined) {
            this.feedback.set(actor, { requestId, ...prev })
            return
        }
        const outcome = this.resolve(actor, message, now)
        this.feedback.set(actor, { requestId, ...outcome })
        if (message.type === 'plot_preview') {
            return
        }
        history.set(requestId, outcome)
        if (history.size > 128) {
            history.delete(history.keys().next().value ?? '')
        }
        this.receipts.set(actor, history)
    }
    private resolve(
        actor: GameCharacter,
        message: PlotCommand,
        now: number
    ): Outcome {
        if (
            !present(actor) ||
            this.actors.get(actor.id) !== actor ||
            this.room.social.exchanges.isPaused(actor.id)
        ) {
            return failed('Сейчас это недоступно.')
        }
        if (
            message.type === 'plot_stop' &&
            this.work.active(actor) === message.plotId
        ) {
            this.stop(actor)
            return accepted('Стройка остановлена.')
        }
        if (!canPerformSkillAction(actor, now)) {
            return failed('Сейчас это недоступно.')
        }
        if (message.type === 'plot_answer') {
            return this.offers.answer(actor, message, now)
        }
        if (!('plotId' in message)) {
            const recent = (this.requests.get(actor) ?? []).filter(
                (t) => now - t < 1000
            )
            if (recent.length >= 15) {
                return failed('Сейчас это недоступно.')
            }
            this.requests.set(actor, [...recent, now])
            return this.offers.place(actor, message, now)
        }
        return this.siteCommand(actor, message, now)
    }
    private siteCommand(
        actor: GameCharacter,
        message: Extract<PlotCommand, { plotId: string }>,
        now: number
    ): Outcome {
        const site = this.sites.get(message.plotId)
        if (
            site?.plot.revision !== message.revision ||
            site.plot.locationId !== actor.locationId
        ) {
            return failed('Проект устарел.')
        }
        const location = this.world.get(actor.locationId)
        if (!inReach(location.navigation, actor, site.plot.marker)) {
            return failed('Подойдите к табличке стройки.')
        }
        if (message.type === 'plot_work') {
            return this.work.start(actor, site, now)
        }
        if (message.type === 'plot_supply') {
            if (
                !this.room.workerRequests.allowsWork(actor.id, 'construction')
            ) {
                return failed('Сейчас это недоступно.')
            }
            return deliver(site, actor, false)
                ? accepted('Материалы доставлены.')
                : failed('Нет подходящих материалов.')
        }
        if (!hasDeed(actor, site.plot.id)) {
            return failed('Для правки нужна грамота.')
        }
        if (message.type === 'plot_revise') {
            return revise({
                actor,
                site,
                blueprint: message.blueprint,
                now,
                rules: this.rules,
                location,
                characters: this.actors,
                fixtures: this.fixtures,
                stop: () => this.work.stopSite(site),
            })
        }
        return this.closeOrRefund(site, actor, message.type)
    }
    private closeOrRefund(site: Site, actor: GameCharacter, type: string) {
        const { plot } = site
        if (type === 'plot_cancel' && !plot.paused && !plot.complete) {
            this.work.stopSite(site)
            plot.paused = true
            plot.revision++
            refreshSite(site)
        } else if (type === 'plot_refund') {
            if (!deliver(site, actor, true)) {
                return failed('Нечего вернуть или сумка полна.')
            }
        } else {
            return failed('Сейчас это недоступно.')
        }
        if (
            plot.paused &&
            plot.built.length === 0 &&
            site.inventory.length === 0
        ) {
            this.fixtures.release(plot)
            this.sites.delete(plot.id)
            voidDeed(actor, plot.id)
        }
        return accepted(
            type === 'plot_refund'
                ? 'Материалы возвращены.'
                : 'Стройка остановлена.'
        )
    }

    public activeTarget(actor: GameCharacter): WorkerWorkTarget | undefined {
        const id = this.work.active(actor)
        if (id === undefined) {
            return undefined
        }
        const plot = this.sites.get(id)?.plot
        if (plot === undefined) {
            return undefined
        }
        return {
            kind: 'construction',
            sourceId: id,
            locationId: plot.locationId,
            position: { ...plot.marker },
        }
    }
    public nearest(actor: GameCharacter): WorkerWorkTarget | undefined {
        const site = [...this.sites.values()]
            .filter(
                (s) => s.plot.locationId === actor.locationId && s.plot.canWork
            )
            .sort(
                (a, b) =>
                    distance(a.plot.marker, actor.position) -
                    distance(b.plot.marker, actor.position)
            )[0]
        if (site === undefined) {
            return undefined
        }
        const { locationId, marker, id } = site.plot
        return {
            kind: 'construction',
            sourceId: id,
            position: { ...marker },
            locationId,
        }
    }
    public trial(
        actor: GameCharacter,
        target: WorkerWorkTarget,
        now: number
    ): WorkerStepResult {
        const site = this.sites.get(target.sourceId ?? '')
        const trial = this.room.workerRequests.constructionTrial(
            actor.id,
            target.sourceId ?? ''
        )
        if (site === undefined || trial === undefined) {
            return { done: false, reason: 'Проект устарел.' }
        }
        if (this.work.finishedTrial.get(actor) === trial) {
            this.work.finishedTrial.delete(actor)
            return { done: true, reason: null }
        }
        if (
            this.work.active(actor) !== undefined ||
            !approach(actor, this.room, target.locationId, target.position)
        ) {
            return { done: false, reason: null }
        }
        const result = this.work.start(actor, site, now, trial)
        return { done: false, reason: result.ok ? null : result.message }
    }
}
