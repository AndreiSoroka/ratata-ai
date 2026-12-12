import { localizedTextPair } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { satietyNeedsFood } from './characterHunger'
import { firstFreshFood } from './foodRecovery'
import type { GameRoom } from './room'
import { readWorkerActivity, recordWorkerActivity } from './workerActivityState'
import { stop, WorkerFieldRoute } from './workerNavigation'

const mealTravelText = {
    return: ['Возвращаюсь в город за едой.', 'Returning to town for food.'],
    wait: ['Жду еды в городе.', 'Waiting in town for food.'],
} as const

export class WorkerMeals {
    private readonly home = new WorkerFieldRoute()
    private reserveOnReturn: number | undefined
    private reserveDuringShortage: number | undefined

    public get tracksMeal(): boolean {
        return (
            this.reserveOnReturn !== undefined ||
            this.reserveDuringShortage !== undefined
        )
    }

    public advance(actor: GameCharacter, room: GameRoom, now: number): boolean {
        if (!satietyNeedsFood(actor, 35)) {
            this.clearReturn()
            return false
        }
        if (this.reserveDuringShortage !== undefined) {
            this.reserveDuringShortage =
                actor.satietyReserveMs > this.reserveDuringShortage
                    ? undefined
                    : actor.satietyReserveMs
        }
        if (actor.locationId === actor.spawnLocationId) {
            return false
        }
        const food = firstFreshFood(actor.inventory, room.realNow())
        if (food !== undefined) {
            if (!satietyNeedsFood(actor)) {
                return false
            }
            const result = room.requestInventoryAction(
                actor,
                {
                    type: 'inventory_action',
                    action: 'eat',
                    itemInstanceId: food.instanceId,
                },
                now
            )
            room.publishEvents(result.events)
            if (result.accepted) {
                this.clearReturn()
            }
            return result.accepted
        }
        if (
            this.reserveDuringShortage !== undefined &&
            !this.hasTownFood(actor, room)
        ) {
            return false
        }
        this.reserveDuringShortage = undefined
        this.reserveOnReturn = actor.satietyReserveMs
        recordMealTravel(actor, now, 'return')
        this.home.advance(
            actor,
            room,
            {
                id: `meal:${actor.spawnLocationId}`,
                locationId: actor.spawnLocationId,
                position: actor.spawnPosition,
            },
            36,
            now
        )
        return true
    }

    public waitInTown(
        actor: GameCharacter,
        room: GameRoom,
        now: number,
        deliver: () => boolean
    ): boolean {
        if (
            actor.locationId !== actor.spawnLocationId ||
            this.reserveOnReturn === undefined
        ) {
            return false
        }
        if (
            !satietyNeedsFood(actor, 35) ||
            actor.satietyReserveMs > this.reserveOnReturn
        ) {
            this.clearReturn()
            return false
        }
        this.reserveOnReturn = actor.satietyReserveMs
        if (deliver()) {
            return true
        }
        if (
            satietyNeedsFood(actor) &&
            !this.hasTownFood(actor, room) &&
            firstFreshFood(actor.inventory, room.realNow()) === undefined
        ) {
            // A worker can produce supplies through a shortage after the town
            // had an opportunity to feed them. Try returning again once food arrives.
            this.reserveOnReturn = undefined
            this.reserveDuringShortage = actor.satietyReserveMs
            return false
        }
        stop(actor)
        recordMealTravel(actor, now, 'wait')
        return true
    }

    private hasTownFood(actor: GameCharacter, room: GameRoom): boolean {
        return room
            .adventureForWorkers()
            .economy.hasResidentFood(actor.spawnLocationId)
    }

    private clearReturn(): void {
        this.reserveOnReturn = undefined
        this.reserveDuringShortage = undefined
    }
}

function recordMealTravel(
    actor: GameCharacter,
    now: number,
    intent: 'return' | 'wait'
): void {
    const worksite = readWorkerActivity(actor)?.worksite
    const [text, english] = mealTravelText[intent]
    recordWorkerActivity(
        actor,
        {
            reason: 'break',
            text,
            textMessage: localizedTextPair(text, english),
            intent,
            ...(worksite === undefined ? {} : { worksite }),
        },
        now
    )
}
