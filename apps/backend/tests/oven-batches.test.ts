import { COOKING_BASE_DURATION_MS } from '@my-game-ratata/contracts'
import { describe, expect, it, vi } from 'vitest'

import { applyCharacterDamage } from '../src/game/characterDamage'
import { restoreCharacter } from '../src/game/characterRecovery'
import {
    addInventoryItems,
    countInventoryItem,
    createItemInstance,
} from '../src/game/inventory'
import { RewardReservations } from '../src/game/rewardReservations'
import {
    character,
    collectCommand,
    fillBag,
    fixture,
    front,
    startCommand,
} from './ovenTestHelpers'

describe('oven batch quantities and fuel', () => {
    it('names the missing fixed fuel and scales the fresh unreserved ingredients by portions', () => {
        const f = fixture()
        const grain = createItemInstance('grain', 6)
        f.player.inventory.push(grain, createItemInstance('wood'))
        const reservation = new RewardReservations()
        expect(
            reservation.reserve(
                'promise',
                {
                    inventory: f.player.inventory,
                    wallet: f.service.walletFor(f.player.id),
                },
                0,
                [{ instanceId: grain.instanceId, quantity: 2 }]
            )
        ).toBe(true)

        const before = structuredClone(f.player.inventory)
        expect(
            f.send(f.player, { ...startCommand('partial'), quantity: 2 })
        ).toMatchObject({
            accepted: false,
            error: 'Не хватает материалов для выпечки. Древесина × 1, Зерно × 2.',
        })
        expect(f.player.inventory).toEqual(before)
        expect(f.snapshot(f.player).status).toBe('idle')
    })

    it('debits all ingredients with one fuel cost and rolls each portion once', () => {
        const random = vi
            .fn<() => number>()
            .mockReturnValueOnce(0.1)
            .mockReturnValueOnce(0.65)
            .mockReturnValueOnce(0.2)
        const f = fixture(random)
        f.supply(f.player)
        const start = { ...startCommand('multi'), quantity: 3 } as const
        expect(f.send(f.player, start).accepted).toBe(true)
        expect(f.send(f.player, start).accepted).toBe(true)
        expect(f.send(f.player, { ...start, quantity: 2 })).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.oven.requestUsed' },
        })
        expect(f.snapshot(f.player)).toMatchObject({
            status: 'working',
            quantity: 3,
        })
        expect(countInventoryItem(f.player.inventory, 'grain')).toBe(0)
        expect(countInventoryItem(f.player.inventory, 'wood')).toBe(2)
        f.player.position = { x: 120, y: 58 }
        f.advance(COOKING_BASE_DURATION_MS)
        f.advance(1)
        expect(random).toHaveBeenCalledTimes(3)
        expect(f.player.progression.cookPractice?.success).toBe(2)
        const ready = f.snapshot(f.player)
        if (ready.status !== 'ready') {
            throw new Error('Expected partially successful batch')
        }
        expect(ready).toMatchObject({ itemId: 'bread', quantity: 2 })
        f.player.position = { ...front }
        const collect = collectCommand('pick', ready.batchId)
        fillBag(f.player)
        f.player.inventory.pop()
        expect(f.send(f.player, collect).accepted).toBe(false)
        expect(countInventoryItem(f.player.inventory, 'bread')).toBe(0)
        f.player.inventory.pop()
        const retry = { ...collect, requestId: 'room-for-two' }
        expect(f.send(f.player, retry).accepted).toBe(true)
        expect(f.send(f.player, retry).accepted).toBe(true)
        expect(countInventoryItem(f.player.inventory, 'bread')).toBe(2)
    })

    it('cannot spend recipe ingredients without fuel or spend fuel without the recipe ingredients', () => {
        const f = fixture()
        f.supply(f.player, 1)
        expect(f.send(f.player, startCommand('missing-log')).accepted).toBe(
            false
        )
        expect(countInventoryItem(f.player.inventory, 'grain')).toBe(9)
        expect(countInventoryItem(f.player.inventory, 'wood')).toBe(1)
        expect(
            addInventoryItems(f.other.inventory, [
                createItemInstance('wood', 2),
            ])
        ).toBe(true)
        expect(f.send(f.other, startCommand('missing-grain')).accepted).toBe(
            false
        )
        expect(countInventoryItem(f.other.inventory, 'wood')).toBe(2)
        expect(f.snapshot(f.player).status).toBe('idle')
    })
})

describe('ownership after death', () => {
    it('withholds dead-cook practice and reserves output for the original living identity', () => {
        const f = fixture()
        f.supply(f.player)
        expect(f.send(f.player, startCommand('before-death')).accepted).toBe(
            true
        )
        applyCharacterDamage(f.player, f.player.hp, 1)
        f.advance(COOKING_BASE_DURATION_MS)
        expect(f.player.alive).toBe(false)
        expect(f.player.progression.cookPractice).toBeUndefined()
        expect(countInventoryItem(f.player.inventory, 'bread')).toBe(0)
        const ready = f.snapshot(f.player)
        if (ready.status !== 'ready') {
            throw new Error('Expected dead cook’s batch in the oven')
        }
        expect(ready).toMatchObject({ itemId: 'bread', canCollect: false })
        const collect = collectCommand('while-dead', ready.batchId)
        expect(f.send(f.player, collect).accepted).toBe(false)
        const successor = character(
            'successor',
            'network_player',
            f.player.nickname
        )
        expect(
            f.send(successor, collectCommand('same-name', ready.batchId))
        ).toMatchObject({
            accepted: false,
            errorMessage: { key: 'authored.oven.reserved' },
        })
        restoreCharacter(f.player, COOKING_BASE_DURATION_MS, false)
        expect(f.snapshot(f.player)).toMatchObject({
            status: 'ready',
            canCollect: true,
        })
        expect(
            f.send(f.player, { ...collect, requestId: 'alive-again' }).accepted
        ).toBe(true)
        expect(countInventoryItem(f.player.inventory, 'bread')).toBe(1)
        expect(f.player.progression.cookPractice).toBeUndefined()
    })
})
