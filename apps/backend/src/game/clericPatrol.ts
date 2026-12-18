import {
    type AbilityClientMessage,
    graveBounds,
    interactionApproachPoints,
    type PrayerIntent,
    type Vector2,
} from '@my-game-ratata/contracts'

import type { AbilityContext } from './abilityContext'
import { legalPrayerTarget, visibleTarget } from './autoActionTargets'
import type { GameCharacter } from './character'
import { clericPatrolRules } from './cityResidents'
import { harmsAlly, roadPrayer } from './clericPolicy'
import { findActorPath } from './doorNavigation'
import { canApproachGravePurification } from './gravePrayer'
import { distance } from './math'
import { planMotherPrayer } from './motherPrayerPlan'
import { canStartPrayer } from './prayerCastStart'
import { validPrayerIntent } from './prayerContext'
import { prayerParameters } from './prayerParameters'
import { canPerformSkillAction } from './skillProgression'

interface Destination {
    id: string
    position: Vector2
    intent: PrayerIntent
}

type Request = (message: AbilityClientMessage) => void
const atPost = 8
const routeTimeout = 45_000
const retryDelay = 2_000

/** Own only paths issued by this policy. Travel, conversations and leases can take over. */
export class ClericPatrol {
    private path: Vector2[] | undefined
    private destination: string | undefined
    private routeUntil = 0
    private retryAt = 0
    private startsAt: number | undefined
    private purification: string | undefined
    private stop = -1
    private returning = false

    public advance(
        actor: GameCharacter,
        context: AbilityContext,
        request: Request
    ): void {
        if (actor.hasPath() && actor.path !== this.path) {
            return
        }
        const { now } = context
        this.startsAt ??= now + clericPatrolRules.restMs
        if (this.interruptForRescue(actor, context)) {
            request({ type: 'cancel_prayer' })
        }
        if (!canPerformSkillAction(actor, now)) {
            return
        }
        for (const target of [
            ...patients(actor, context),
            ...graves(actor, context),
        ]) {
            if (this.help(actor, target, context, request)) {
                return
            }
        }
        if (this.destination !== undefined) {
            this.clear(actor)
        }
        if (!this.walk(actor, context)) {
            const song = roadPrayer(actor, context)
            if (song !== undefined) {
                request({
                    type: 'use_ability',
                    abilityId: song.abilityId,
                    intent: song.intent,
                })
            }
        }
    }

    private interruptForRescue(actor: GameCharacter, context: AbilityContext) {
        const cast = actor.abilities.casting
        return (
            cast?.mode === 'purify_grave' &&
            this.purification === cast.receiptId &&
            cast.completesAt > context.now &&
            patients(actor, context)[0]?.intent.mode === 'revive'
        )
    }

    private help(
        actor: GameCharacter,
        target: Destination,
        context: AbilityContext,
        request: Request
    ): boolean {
        const { id, position, intent } = target
        if (validPrayerIntent(actor, intent, context)) {
            this.clear(actor)
            if (readyToHelp(actor, context, target)) {
                request({ type: 'use_ability', abilityId: 'pray', intent })
                if (intent.mode === 'purify_grave') {
                    this.purification = actor.abilities.casting?.receiptId
                }
            }
            return true
        }
        if (this.destination === id && this.following(actor, context.now)) {
            return true
        }
        const points =
            intent.mode === 'purify_grave'
                ? interactionApproachPoints(
                      actor.position,
                      [graveBounds(position)],
                      8
                  )
                : [position]
        for (const point of points) {
            if (this.go(actor, context, point)) {
                this.destination = id
                if (this.stop < 0) {
                    this.returning = true
                }
                return true
            }
        }
        return false
    }

    private walk(actor: GameCharacter, context: AbilityContext): boolean {
        const { now } = context
        if (this.following(actor, now)) {
            return true
        }
        if (now < this.retryAt) {
            return false
        }
        if (this.stop < 0 && !this.returning) {
            if (now < (this.startsAt ?? Infinity)) {
                return false
            }
            this.stop = 0
        }
        if (this.visitStop(actor, context)) {
            return true
        }
        if (distance(actor.position, actor.spawnPosition) > atPost) {
            if (!this.go(actor, context, actor.spawnPosition)) {
                this.retryAt = now + retryDelay
            }
            return true
        }
        this.returning = false
        this.stop = -1
        this.startsAt = now + clericPatrolRules.restMs
        return false
    }

    private visitStop(actor: GameCharacter, context: AbilityContext) {
        const { stops } = clericPatrolRules
        while (this.stop >= 0 && this.stop < stops.length) {
            const id = stops[this.stop]
            const anchor =
                id === undefined
                    ? undefined
                    : context.navigation.grid.cityAnchors?.[id]
            if (
                anchor !== undefined &&
                distance(actor.position, anchor) > atPost &&
                this.go(actor, context, anchor)
            ) {
                return true
            }
            this.stop++
        }
        return false
    }

    private following(actor: GameCharacter, now: number): boolean {
        if (actor.path !== this.path) {
            return false
        }
        if (now < this.routeUntil) {
            return true
        }
        this.clear(actor)
        return false
    }

    private go(
        actor: GameCharacter,
        context: AbilityContext,
        point: Vector2
    ): boolean {
        const path = findActorPath(context.navigation, actor, point)
        if (path.length === 0) {
            return false
        }
        actor.setPath(path)
        if (actor.path !== path) {
            return false
        }
        this.path = path
        this.routeUntil = context.now + routeTimeout
        return true
    }

    private clear(actor: GameCharacter): void {
        if (actor.path === this.path) {
            actor.clearPath()
        }
        this.path = undefined
        this.destination = undefined
    }
}

function readyToHelp(
    actor: GameCharacter,
    context: AbilityContext,
    target: Destination
) {
    if (!canStartPrayer(actor, context.now, 'pray')) {
        return false
    }
    const plan = planMotherPrayer(actor, target.intent, context, 'pray')
    return (
        plan !== undefined &&
        plan.targets.some(
            ({ id, kind }) => id === target.id && kind === target.intent.mode
        ) &&
        !harmsAlly(actor, context, plan.targets)
    )
}

function patients(
    actor: GameCharacter,
    context: AbilityContext
): Destination[] {
    const fallen: GameCharacter[] = []
    const wounded: GameCharacter[] = []
    const duration = () =>
        prayerParameters(actor, context.navigation.grid.tileWidth).durationMs
    for (const target of context.characters) {
        if (
            target.alive
                ? target.hp >= target.maxHp
                : target.reviveUntil <= context.now + duration()
        ) {
            continue
        }
        const intent: PrayerIntent = {
            mode: target.alive ? 'restore' : 'revive',
            targetId: target.id,
        }
        if (
            legalPrayerTarget(
                actor,
                { kind: 'prayer', intent },
                target,
                context
            ) &&
            visibleTarget(actor, target, context)
        ) {
            const list = target.alive ? wounded : fallen
            list.push(target)
        }
    }
    const nearest = byDistance(actor)
    fallen.sort((a, b) =>
        a.reviveUntil === b.reviveUntil
            ? nearest(a, b)
            : a.reviveUntil - b.reviveUntil
    )
    wounded.sort((a, b) => {
        const difference = a.hp / a.maxHp - b.hp / b.maxHp
        return difference === 0 ? nearest(a, b) : difference
    })
    return [...fallen, ...wounded].map(({ id, position, alive }) => ({
        id,
        position,
        intent: { mode: alive ? 'restore' : 'revive', targetId: id },
    }))
}

function graves(actor: GameCharacter, context: AbilityContext): Destination[] {
    return (context.graves?.list(actor.locationId) ?? [])
        .filter(({ id }) => canApproachGravePurification(actor, id, context))
        .sort(byDistance(actor))
        .map(({ id, position }) => ({
            id,
            position,
            intent: { mode: 'purify_grave', target: { kind: 'grave', id } },
        }))
}

function byDistance(actor: GameCharacter) {
    return (a: { position: Vector2 }, b: { position: Vector2 }) =>
        distance(actor.position, a.position) -
        distance(actor.position, b.position)
}
