import type {
    CartographySnapshot,
    ProfessionActionSnapshot,
    Vector2,
} from '@my-game-ratata/contracts'
import { CARTOGRAPHY_STARS } from '@my-game-ratata/contracts'

import { createCartographyItem } from './cartographyDocument'
import {
    knowsCartography as knows,
    recordDrawing,
    requiredViews,
} from './cartographyPractice'
import { CartographyRoutes } from './cartographyRoutes'
import {
    fieldView,
    replaceInventory,
    reproduceSheet,
} from './cartographySheets'
import { planCartographySupplies } from './cartographySupplies'
import {
    type CartographyNotice,
    CartographySurvey,
    type FieldAction,
    type FinishedSheet,
    type LocationFor,
} from './cartographySurvey'
import type { GameCharacter } from './character'
import { cancelCharacterControl } from './characterControl'
import { addInventoryItems, type InventoryItemInstance } from './inventory'
import { distance } from './math'
import {
    clearProfessionAction,
    startProfessionAction,
} from './professionAction'
import { canPerformSkillAction } from './skillProgression'
import { parkCart } from './worldCart'
import type { WorldMaps } from './worldMaps'
interface Drawing {
    actor: GameCharacter
    locationId: string
    point: Vector2
    death: number
    damage: number
    receipt: ProfessionActionSnapshot
    message: FieldAction
    cancel: () => void
}
export class CartographyField {
    private readonly active = new Map<GameCharacter, Drawing>()
    private readonly survey: CartographySurvey
    public readonly routes: CartographyRoutes

    public constructor(
        private readonly maps: WorldMaps | undefined,
        private readonly location: LocationFor,
        private readonly notice: CartographyNotice
    ) {
        this.survey = new CartographySurvey(maps, location, notice)
        this.routes = new CartographyRoutes(maps?.epoch)
    }

    public view(actor: GameCharacter, now: number): CartographySnapshot {
        const location = this.location(actor.locationId)
        return fieldView(actor, location, now, this.maps?.epoch, () =>
            this.survey.visiblePoints(actor, location)
        )
    }

    public reproduce(
        actor: GameCharacter,
        ids: string[],
        merge: boolean,
        now: number
    ): void {
        reproduceSheet(actor, ids, merge, now, this.maps?.epoch, this.notice)
    }
    public learn(actor: GameCharacter): void {
        actor.progression.constellations.opened.add(CARTOGRAPHY_STARS.root)
        this.notice(actor, 'Картография изучена.', 'Cartography learned.')
    }

    public start(
        actor: GameCharacter,
        message: FieldAction,
        now: number
    ): void {
        if (
            !knows(actor, CARTOGRAPHY_STARS.root) ||
            !canPerformSkillAction(actor, now)
        ) {
            this.notice(
                actor,
                'Сейчас зарисовка недоступна.',
                'Sketching is unavailable right now.'
            )
            return
        }
        const result = this.survey.prepare(actor, message)
        if (
            result === undefined ||
            this.canPay(actor, result, message) === undefined
        ) {
            return
        }
        const duration =
            message.action === 'sketch'
                ? knows(actor, CARTOGRAPHY_STARS.sketch)
                    ? 500
                    : 1000
                : knows(actor, CARTOGRAPHY_STARS.master)
                  ? 1000
                  : knows(actor, CARTOGRAPHY_STARS.fast)
                    ? 2000
                    : 3000
        cancelCharacterControl(actor)
        parkCart(actor)
        actor.clearPath()
        actor.setMoveInput({ x: 0, y: 0 })
        actor.lockAction(now, duration)
        const drawing: Drawing = {
            actor,
            locationId: actor.locationId,
            point: { ...actor.position },
            death: actor.deathSequence,
            damage: actor.combat.hpDamageSequence,
            receipt: startProfessionAction(
                actor,
                'cartography',
                now,
                now + duration
            ),
            message,
            cancel: () => {
                this.release(drawing)
                this.notice(actor, 'Зарисовка прервана.', 'Sketch interrupted.')
            },
        }
        actor.interruptWork = drawing.cancel
        this.active.set(actor, drawing)
    }

    public interrupt(actor: GameCharacter): void {
        this.active.get(actor)?.cancel()
    }

    public advance(now: number): void {
        for (const drawing of this.active.values()) {
            if (!canFinish(drawing, now)) {
                drawing.cancel()
            } else if (now >= drawing.receipt.completesAt) {
                this.complete(drawing, now)
            }
        }
    }

    private complete(drawing: Drawing, now: number): void {
        const { actor, message, locationId } = drawing
        this.release(drawing)
        if (!canPerformSkillAction(actor, now)) {
            return
        }
        const result = this.survey.prepare(actor, message)
        if (result === undefined) {
            return
        }
        const plan = this.canPay(actor, result, message)
        if (plan === undefined) {
            return
        }
        if (message.action === 'sketch') {
            this.routes.for(actor).apply(result.map)
        }
        if (result.item === undefined) {
            if (!addInventoryItems(plan, [createCartographyItem(result.map)])) {
                return
            }
        } else {
            const index = plan.indexOf(result.item)
            plan[index] = { ...result.item, mapDocument: result.map }
        }
        replaceInventory(actor, plan)
        recordDrawing(actor, message, result)
        if (message.action === 'survey' && result.discovery === undefined) {
            const count = result.map.surveys[locationId]?.length ?? 0
            this.notice(
                actor,
                `Обзоров записано: ${String(count)} из ${String(requiredViews(actor))}.`,
                `Viewpoints recorded: ${String(count)} of ${String(requiredViews(actor))}.`
            )
        } else {
            this.notice(
                actor,
                'Зарисовка добавлена на карту.',
                'Sketch added to the map.'
            )
        }
    }

    private canPay(
        actor: GameCharacter,
        result: FinishedSheet,
        message: FieldAction
    ): InventoryItemInstance[] | undefined {
        const paper = result.item === undefined ? 1 : 0
        const ink =
            message.action === 'sketch' && knows(actor, CARTOGRAPHY_STARS.ink)
                ? 1
                : 2
        const plan = planCartographySupplies(actor.inventory, {
            paper,
            nibs: 1,
            ink,
        })
        if (plan === undefined) {
            this.notice(
                actor,
                'Нужны бумага, исправное перо и чернила.',
                'You need paper, a usable quill and ink.'
            )
        } else if (
            paper > 0 &&
            !addInventoryItems(
                [...plan],
                [{ instanceId: 'capacity-check', itemId: 'cartographic_map' }]
            )
        ) {
            this.notice(
                actor,
                'Для карты нужно место в сумке.',
                'Make room in your bag for the map.'
            )
            return undefined
        }
        return plan
    }

    private release(drawing: Drawing): void {
        const { actor, cancel, receipt } = drawing
        this.active.delete(actor)
        if (actor.interruptWork === cancel) {
            actor.interruptWork = undefined
        }
        if (
            clearProfessionAction(actor, receipt) &&
            actor.actionLockUntil === receipt.completesAt
        ) {
            actor.actionLockUntil = 0
        }
    }
}

function canFinish(
    { actor, locationId, point, death, damage, receipt }: Drawing,
    now: number
): boolean {
    return (
        actor.alive &&
        !actor.tags.has('offline') &&
        !actor.tags.has('state.retired') &&
        actor.locationId === locationId &&
        actor.deathSequence === death &&
        actor.combat.hpDamageSequence === damage &&
        actor.stunUntil <= now &&
        actor.actionLockUntil === receipt.completesAt &&
        distance(actor.position, point) === 0
    )
}
