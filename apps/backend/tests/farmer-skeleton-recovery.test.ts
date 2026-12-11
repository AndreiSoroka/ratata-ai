import {
    CENTER_LOCATION_ID,
    FARMING_RULES,
    type PartyClientMessage,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import type { GameCharacter } from '../src/game/character'
import { grantStartingFarmPractice } from '../src/game/farmingPractice'
import { countInventoryItem, createItemInstance } from '../src/game/inventory'
import { createSkeleton } from '../src/game/spawns'
import { required } from './containerTestHelpers'
import { createWorkerDialogues } from './workerDialogueFixture'
import { WorkerSimulation } from './workerRequestFixture'

it('abandons a threatened sow, repeats an Agafya trial on one bone, and resumes ordinary farm work after payout', () => {
    const f = new WorkerSimulation('farmer', {
        workerIdentity: { id: 'npc_farmer_1', nickname: 'Агафья' },
    })
    f.prepareFarm('bare')
    grantStartingFarmPractice(f.worker)
    f.worker.inventory.push(createItemInstance('wheat_seed', 3))
    f.characters.delete(f.enemy.id)
    const initial = addSkeleton(f, 'initial')
    f.attack(initial)
    f.tick()
    expect(f.current()).toMatchObject({
        stage: 'reporting',
        enemyName: initial.nickname,
        requiredTrophyItemId: 'bone',
    })
    expect(f.requests.list()).toEqual([])
    f.until(() => f.requests.list().length === 1)
    expect(f.worker.locationId).toBe(CENTER_LOCATION_ID)
    expect(initial.alive).toBe(true)
    expect(f.commands).toHaveLength(0)
    collectBone(f, initial)

    const { parties } = createWorkerDialogues(f)
    const command = (message: PartyClientMessage) =>
        parties.handle(f.player, message, f.characters.values(), f.now)
    command({ type: 'guild_accept', questId: f.current().id })
    const { instanceId } = required(parties.snapshot(f.player.id).activeJobs[0])
    command({ type: 'guild_report', instanceId })
    expect(f.current()).toMatchObject({
        proofAccepted: true,
        stage: 'outbound',
    })
    expect(countInventoryItem(f.player.inventory, 'bone')).toBe(0)
    f.until(() =>
        f.commands.some(({ result }) => result.farmSowing !== undefined)
    )
    const sow = required(f.commands.at(-1)?.result.farmSowing)
    expect(sow.state).toBe('pending')

    f.until(() => f.now === sow.completesAt - 50)
    const returningThreat = addSkeleton(f, 'returning')
    f.attack(returningThreat)
    f.tick()
    expect(sow.state).toBe('interrupted')
    expect(countInventoryItem(f.worker.inventory, 'wheat_seed')).toBe(3)
    expect(
        f.adventure
            .farmSnapshot(f.worksite.locationId, f.now)
            .find(({ id }) => id === sow.plotId)
    ).toMatchObject({ phase: 'bare', readyAt: 0 })
    f.until(() => f.current().stage === 'waiting')
    command({ type: 'guild_turn_in', instanceId })
    expect(f.adventure.walletFor(f.player.id).gold).toBe(0)

    returningThreat.applyDamage(returningThreat.hp, f.now)
    command({ type: 'guild_report', instanceId })
    expect(f.current().stage).toBe('outbound')
    expect(countInventoryItem(f.player.inventory, 'bone')).toBe(0)
    f.until(() => f.current().stage === 'ready')
    const completed = required(f.commands.at(-1)?.result.farmSowing)
    expect(completed).toMatchObject({ state: 'completed', plotId: sow.plotId })
    expect(f.worker.locationId).toBe(CENTER_LOCATION_ID)
    expect(countInventoryItem(f.worker.inventory, 'wheat_seed')).toBe(2)
    command({ type: 'guild_turn_in', instanceId })
    command({ type: 'guild_turn_in', instanceId })
    expect(f.current().stage).toBe('completed')
    expect(f.adventure.walletFor(f.player.id).gold).toBe(30)

    const verificationCommands = f.commands.length
    f.until(() =>
        f.commands
            .slice(verificationCommands)
            .some(
                ({ result }) =>
                    result.accepted &&
                    result.events.some(({ kind }) => kind === 'farm_harvest')
            )
    )
    expect(
        f.commands
            .slice(verificationCommands)
            .flatMap(({ result }) => result.events)
    ).toContainEqual(
        expect.objectContaining({
            kind: 'farm_harvest',
            amount: FARMING_RULES.harvestGrain,
        })
    )
})

function addSkeleton(f: WorkerSimulation, name: string): GameCharacter {
    const nav = f.world.get(f.worksite.locationId).navigation
    const spawn = nav.worldToTile({
        x: f.worksite.position.x + 32,
        y: f.worksite.position.y,
    })
    const { character } = createSkeleton(nav, `_trial_${name}`, spawn)
    f.characters.set(character.id, character)
    return character
}

function collectBone(f: WorkerSimulation, enemy: GameCharacter): void {
    const inventory = f.world.get(enemy.locationId).inventory
    enemy.applyDamage(enemy.hp, f.now)
    enemy.queueRespawn(f.now, 15_000)
    inventory.dropLootForDeaths([{ kind: 'death', targetId: enemy.id }], (id) =>
        f.characters.get(id)
    )
    f.player.locationId = enemy.locationId
    f.player.position = { ...enemy.position }
    const chestId = `corpse:${enemy.id}:${String(enemy.deathSequence)}`
    inventory.openChestById(f.player, chestId, f.now)
    const bone = required(
        inventory.containers
            .snapshot(f.player, f.now)
            ?.items.find(({ itemId }) => itemId === 'bone')
    )
    inventory.containers.handle(
        f.player,
        { type: 'take_chest_item', chestId, itemInstanceId: bone.instanceId },
        f.now
    )
    expect(countInventoryItem(f.player.inventory, 'bone')).toBe(1)
    f.player.locationId = f.clerk.locationId
    f.player.position = { ...f.clerk.position }
}
