import { expect, it } from 'vitest'

import { createItemInstance } from '../src/game/inventory'
import { distance } from '../src/game/math'
import { advanceCharacter } from '../src/game/movement'
import { RoomWorkerPayouts } from '../src/game/roomWorkerPayouts'
import { workerConversation } from './workerDialogueFixture'
import { WorkerSimulation } from './workerRequestFixture'

function verificationTrip(job: 'farmer' | 'miner') {
    const f = new WorkerSimulation(job)
    if (job === 'farmer') {
        f.prepareFarm('bare')
    }
    f.publish()
    const { parties, turns, open } = workerConversation(f)
    const requestId = f.current().id
    const wallet = f.adventure.walletFor(f.player.id)
    f.player.inventory.push(createItemInstance('bone'))
    expect(open(requestId).accepted).toBe(true)
    const confirmation = turns.snapshot(f.player, f.now)
    expect(confirmation?.action).toBe('report')
    expect(
        turns.confirm(
            f.player,
            confirmation?.id ?? '',
            true,
            f.now,
            'submitter'
        ).accepted
    ).toBe(true)
    expect(f.current().stage).toBe('outbound')
    expect(f.player.inventory).toHaveLength(0)
    const instanceId = parties.boardActiveJobs(f.player.id)[0]?.instanceId ?? ''
    expect(instanceId).not.toBe('')
    Object.assign(f.room, { localeFor: () => 'ru' })
    const visits = new RoomWorkerPayouts({
        room: f.room,
        parties,
        actors: () => f.characters.values(),
    })
    const update = () => {
        f.tick()
        parties.update(f.characters.values(), f.now)
        visits.advance(f.clerk, f.now)
        visits.reconcile(f.now)
        advanceCharacter({
            character: f.clerk,
            now: f.now,
            deltaMs: 50,
            navigation: f.room.navigationFor(f.clerk),
        })
    }
    const waitForPayment = () => {
        for (let i = 0; i < 500 && wallet.gold === 0; i++) {
            update()
        }
        expect(wallet.gold).toBeGreaterThan(0)
    }
    return {
        f,
        parties,
        wallet,
        update,
        waitForPayment,
        requestId,
        instanceId,
        turns,
        open,
    }
}

it.each(['farmer', 'miner'] as const)(
    'Mira walks to the player, settles a verified %s job once and announces payment',
    (job) => {
        const {
            f,
            parties,
            wallet,
            update,
            waitForPayment,
            requestId,
            instanceId,
        } = verificationTrip(job)
        const start = { ...f.clerk.position }
        // Place the player before the worker returns. Only controllers move Mira.
        f.player.position = { x: start.x + 192, y: start.y + 32 }
        f.until(() => f.current().stage === 'returning')
        update()
        expect(wallet.gold).toBe(0)
        expect(f.clerk.position).toEqual(start)
        f.until(() => f.current().stage === 'ready')
        update()
        expect(wallet.gold).toBe(0)
        waitForPayment()
        expect(distance(start, f.clerk.position)).toBeGreaterThan(80)
        expect(
            distance(f.player.position, f.clerk.position)
        ).toBeLessThanOrEqual(64)
        const paid = wallet.gold
        expect(f.requests.snapshot(requestId)?.stage).toBe('completed')
        parties.handle(
            f.player,
            { type: 'guild_turn_in', instanceId },
            f.characters.values(),
            f.now
        )
        for (let i = 0; i < 30; i++) {
            update()
        }
        expect(wallet.gold).toBe(paid)
        expect(
            f.reports.filter(
                (e) =>
                    e.actorId === f.clerk.id &&
                    e.text?.includes('выплачена') === true
            )
        ).toHaveLength(1)
    }
)

it('defers payment across locations and invalidates a concurrent manual confirmation', () => {
    const { f, wallet, update, waitForPayment, instanceId, turns, open } =
        verificationTrip('miner')
    f.until(() => f.current().stage === 'ready')
    const city = f.player.locationId
    f.player.locationId = 'map-2-1'
    for (let i = 0; i < 10; i++) {
        update()
    }
    expect(wallet.gold).toBe(0)
    f.player.locationId = city
    expect(open(instanceId).accepted).toBe(true)
    const pending = turns.snapshot(f.player, f.now)
    expect(pending?.action).toBe('turn_in')
    waitForPayment()
    const paid = wallet.gold
    expect(
        turns.confirm(f.player, pending?.id ?? '', true, f.now).accepted
    ).toBe(false)
    expect(wallet.gold).toBe(paid)
})
