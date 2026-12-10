import { randomBytes } from 'node:crypto'

import type {
    PlotCommand,
    PlotPlacement,
    PlotProposal,
    PlotSnapshot,
    Vector2,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { practiceFor } from './constructionPractice'
import { refreshSite, type Site } from './constructionSite'
import { type ConstructionEnvironment, present } from './constructionWork'
import { inReach } from './plotAccess'
import { giveDeed } from './plotItems'
import {
    accepted,
    failed,
    type Outcome,
    type PlotPlacementRules,
} from './plotPlacement'
import { canPerformSkillAction } from './skillActionAvailability'

interface Offer {
    message: PlotPlacement
    planner: GameCharacter
    view: PlotProposal
    lives: [number, number]
}
function id() {
    return randomBytes(9).toString('hex')
}
export class PlotProposals {
    private readonly offers = new Map<GameCharacter, Offer>()
    public constructor(
        private readonly env: ConstructionEnvironment,
        private readonly rules: PlotPlacementRules,
        private readonly notify: (actor: GameCharacter, result: Outcome) => void
    ) {}
    public view(actor: GameCharacter, now: number) {
        const offer = this.offers.get(actor)
        return offer !== undefined && this.valid(offer, actor, now)
            ? offer.view
            : undefined
    }
    public advance(now: number) {
        for (const [actor, offer] of this.offers) {
            if (!this.valid(offer, actor, now)) {
                this.offers.delete(actor)
            }
        }
    }
    private valid(offer: Offer, target: GameCharacter, now: number) {
        return (
            offer.view.expiresAt > now &&
            offer.lives[0] === offer.planner.deathSequence &&
            offer.lives[1] === target.deathSequence &&
            this.together(offer.planner, target, offer.message.locationId)
        )
    }
    private together(a: GameCharacter, b: GameCharacter, locationId: string) {
        return (
            a !== b &&
            present(a) &&
            present(b) &&
            b.connected &&
            a.locationId === locationId &&
            b.locationId === locationId &&
            this.env.actors.get(a.id) === a &&
            this.env.actors.get(b.id) === b &&
            inReach(this.env.world.get(locationId).navigation, a, b.position)
        )
    }

    public place(actor: GameCharacter, message: PlotPlacement, now: number) {
        const result = this.rules.check(actor, message, now)
        if (
            message.type === 'plot_preview' ||
            !result.ok ||
            result.marker === undefined
        ) {
            return result
        }
        if (message.targetId === undefined) {
            return this.found(actor, actor, message, result.marker)
        }
        const target = this.env.actors.get(message.targetId)
        if (
            target === undefined ||
            !this.together(actor, target, message.locationId)
        ) {
            return failed('Встаньте рядом с заказчиком.')
        }
        const { x, y, blueprint } = message
        this.offers.set(target, {
            planner: actor,
            message,
            lives: [actor.deathSequence, target.deathSequence],
            view: {
                id: id(),
                plannerName: actor.nickname,
                blueprint,
                x,
                y,
                expiresAt: now + 60000,
            },
        })
        return accepted('Предложение отправлено.')
    }
    public answer(
        actor: GameCharacter,
        message: Extract<PlotCommand, { type: 'plot_answer' }>,
        now: number
    ) {
        const offer = this.offers.get(actor)
        if (
            offer?.view.id !== message.proposalId ||
            !this.valid(offer, actor, now)
        ) {
            return failed('Предложение устарело.')
        }
        this.offers.delete(actor)
        const { planner } = offer
        const result = message.accept
            ? this.confirm(offer, actor, now)
            : accepted('Предложение отклонено.')
        this.notify(planner, result)
        return result
    }
    private confirm(
        { planner, message }: Offer,
        target: GameCharacter,
        now: number
    ) {
        if (
            !canPerformSkillAction(planner, now) ||
            this.env.room.social.exchanges.isPaused(planner.id)
        ) {
            return failed('Сейчас это недоступно.')
        }
        const result = this.rules.check(planner, message, now)
        if (!result.ok || result.marker === undefined) {
            return result
        }
        if (
            !inReach(
                this.env.world.get(message.locationId).navigation,
                target,
                result.marker
            )
        ) {
            return failed('Подойдите к границе участка.')
        }
        return this.found(planner, target, message, result.marker)
    }
    private found(
        planner: GameCharacter,
        recipient: GameCharacter,
        message: PlotPlacement,
        marker: Vector2
    ) {
        const plotId = id()
        if (!giveDeed(recipient, plotId)) {
            return failed('Освободите место для грамоты.')
        }
        const { locationId, x, y, blueprint } = message
        const plot: PlotSnapshot = {
            id: plotId,
            locationId,
            x,
            y,
            blueprint,
            marker,
            revision: 1,
            built: [],
            stock: {},
            remaining: {},
            canEdit: false,
            canWork: false,
            paused: false,
            complete: false,
            plannerName: planner.nickname,
            level: practiceFor(planner).plannerLevel,
        }
        const site: Site = {
            plot,
            plannerId: planner.id,
            inventory: [],
            receipts: new Set(),
            pending: [],
        }
        refreshSite(site, planner)
        this.env.sites.set(plot.id, site)
        this.env.fixtures.reserve(plot)
        return accepted('Участок размечен.')
    }
}
