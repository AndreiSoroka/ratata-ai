import { CENTER_LOCATION_ID } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import type { GameCharacter } from '../src/game/character'
import { attemptAttack, resolvePendingAttackHit } from '../src/game/combat'
import { createItemInstance, equipDirect } from '../src/game/inventory'
import { GameRoom } from '../src/game/room'
import { required } from './containerTestHelpers'
import { graveNavigation } from './graveTestHelpers'
import { withDungeonEntrance } from './wildernessFixture'
import { WorkerSimulation } from './workerRequestFixture'

it.each(['farmer', 'lumberjack', 'miner'] as const)(
    'lets the %s work while seeing a skeleton that attacks somebody else',
    (job) => {
        const fixture = new WorkerSimulation(job)
        const { player, enemy, worker } = fixture
        player.connected = true
        player.locationId = worker.locationId
        player.position = { x: enemy.position.x + 12, y: enemy.position.y }
        fixture.observeCombat(...resolveAttack(enemy, player, () => undefined))
        fixture.until(() => fixture.commands.length > 0)
        expect(fixture.requests.forWorker(worker.id)).toBeNull()
        expect(fixture.requests.list()).toEqual([])
    }
)

it.each([
    'miss',
    'dodge',
    'parry',
    'damage',
    'absorb',
    'partial absorb',
] as const)(
    'stops the worker only once after the skeleton resolves a %s',
    (outcome) => {
        const fixture = new WorkerSimulation('farmer')
        const { worker, enemy, room, requests } = fixture
        enemy.position = { x: worker.position.x + 12, y: worker.position.y }
        if (outcome === 'parry') {
            equipDirect(worker.equipment, createItemInstance('simple_sword'))
            worker.combat.defensiveStance = true
        }
        if (outcome === 'absorb' || outcome === 'partial absorb') {
            worker.mana = outcome === 'absorb' ? 100 : 1
            worker.abilities.barrier = { expiresAt: 5000, practiced: false }
        }
        const events = resolveAttack(
            enemy,
            worker,
            (started) => {
                fixture.observeCombat(...started)
                expect(requests.forWorker(worker.id)).toBeNull()
                if (outcome === 'miss') {
                    worker.position.x -= 100
                }
            },
            outcome === 'dodge' || outcome === 'parry' ? 0 : 0.99
        )
        expect(events).toContainEqual(
            expect.objectContaining({
                kind:
                    outcome === 'dodge'
                        ? 'miss'
                        : outcome === 'partial absorb'
                          ? 'absorb'
                          : outcome,
                targetId: worker.id,
                ...(outcome === 'dodge' ? { text: 'Уклонение' } : {}),
            })
        )
        if (outcome === 'absorb') {
            expect(events.some(({ kind }) => kind === 'damage')).toBe(false)
        }
        if (outcome === 'partial absorb') {
            const absorb = required(
                events.find(({ kind }) => kind === 'absorb')
            )
            const damage = required(
                events.find(({ kind }) => kind === 'damage')
            )
            expect(absorb.actionId).toBeTruthy()
            expect(damage.actionId).toBe(absorb.actionId)
        }
        fixture.observeCombat(...events)
        expect(requests.forWorker(worker.id)).toMatchObject({
            stage: 'reporting',
            enemyName: enemy.nickname,
            requiredTrophyItemId: 'bone',
        })
        expect(worker.hasPath()).toBe(false)
        expect(requests.allowsWork(worker.id, 'worker_delivery')).toBe(false)
        worker.combat.defensiveStance = false
        enemy.alive = false
        fixture.until(() => requests.list().length === 1)
        expect(worker.locationId).toBe(CENTER_LOCATION_ID)
        expect(fixture.reports).toHaveLength(1)
        fixture.accept()
        fixture.player.inventory.push(createItemInstance('bone'))
        expect(fixture.report()).toBeNull()
        fixture.until(() => fixture.current().stage === 'ready')
        expect(
            requests.checkTurnIn(
                fixture.current().id,
                'solo:hero',
                room,
                fixture.now
            )
        ).toBeNull()
        expect(requests.complete(fixture.current().id, 'solo:hero')).toBe(true)
        enemy.alive = true
        enemy.locationId = worker.locationId
        fixture.observeCombat(...structuredClone(events))
        expect(requests.forWorker(worker.id)?.stage).toBe('completed')
        expect(requests.snapshot('worker-request-2')).toBeNull()
    }
)

it('ignores a targeted miss across a location boundary', () => {
    const fixture = new WorkerSimulation('miner')
    const { worker, enemy, requests } = fixture
    enemy.position = { x: worker.position.x + 12, y: worker.position.y }
    const events = resolveAttack(enemy, worker, () => {
        worker.locationId = CENTER_LOCATION_ID
    })
    expect(events).toContainEqual(
        expect.objectContaining({
            kind: 'miss',
            targetId: worker.id,
        })
    )
    fixture.observeCombat(...events)
    expect(requests.forWorker(worker.id)).toBeNull()
})

it('retains the attack on a fallen worker without publishing a report', () => {
    const fixture = new WorkerSimulation('farmer')
    const { worker, enemy, requests } = fixture
    worker.hp = 1
    enemy.position = { x: worker.position.x + 12, y: worker.position.y }
    fixture.observeCombat(...resolveAttack(enemy, worker, () => undefined))
    expect(worker.alive).toBe(false)
    requests.reconcile(fixture.characters, fixture.now)
    expect(requests.forWorker(worker.id)).toMatchObject({
        stage: 'reporting',
        reason: 'Работник погиб и ожидает воскрешения.',
        enemyName: enemy.nickname,
    })
    expect(requests.list()).toEqual([])
    expect(fixture.reports).toEqual([])
})

it('routes the resolved attack into worker requests through the room event pipeline', () => {
    const room = new GameRoom(withDungeonEntrance(graveNavigation()))
    try {
        const worker = required(room.getCharacter('npc_farmer_1'))
        const enemy = required(
            [...room.characterIds()]
                .map((id) => room.getCharacter(id))
                .find((actor) => actor?.archetype === 'skeleton')
        )
        worker.locationId = enemy.locationId
        worker.position = { x: enemy.position.x + 12, y: enemy.position.y }
        const events = resolveAttack(enemy, worker, (started) => {
            room.publishEvents(started)
            expect(room.workerRequests.forWorker(worker.id)).toBeNull()
            worker.position.x += 90
        })
        room.publishEvents(events)
        expect(room.workerRequests.forWorker(worker.id)).toMatchObject({
            stage: 'reporting',
            enemyName: enemy.nickname,
        })
    } finally {
        room.stop()
    }
})

function resolveAttack(
    attacker: GameCharacter,
    target: GameCharacter,
    onWindup: (events: ReturnType<typeof attemptAttack>) => void,
    random = 0.99
) {
    const context = {
        actor: attacker,
        targetId: target.id,
        targets: [target],
        now: 1000,
        tileSize: 16,
        respawnDelayMsFor: () => 15_000,
        random: () => random,
    }
    const start = attemptAttack(context)
    expect(start).toContainEqual(expect.objectContaining({ kind: 'attack' }))
    const attack = required(attacker.pendingAttack)
    onWindup(start)
    return resolvePendingAttackHit({ ...context, now: attack.hitAt })
}
