import {
    CENTER_LOCATION_ID,
    formatAuthoredText,
    getWorldLocationDefinition,
} from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { hasPendingCorpseReturn } from '../src/game/corpseReturns'
import { starveCharacter } from '../src/game/damageEvents'
import { createItemInstance } from '../src/game/inventory'
import type { NavigationService } from '../src/game/navigation'
import { createWildAnimal } from '../src/game/wildlifeSpawns'
import { WorldInventory } from '../src/game/worldInventory'
import { chestHero, chestNavigation, now } from './chestTestHelpers'
import { required } from './containerTestHelpers'
import { createWorkerDialogues } from './workerDialogueFixture'
import { WorkerSimulation } from './workerRequestFixture'

function animal(
    navigation: NavigationService,
    locationId: string,
    species: 'hare' | 'wolf',
    sequence: number
) {
    const location = required(getWorldLocationDefinition(locationId))
    return required(
        createWildAnimal(
            navigation,
            location,
            species,
            sequence,
            [],
            undefined,
            now
        )
    ).character
}

function wolfFixture() {
    const navigation = chestNavigation('map-2-1')
    const inventory = new WorldInventory(navigation)
    const target = animal(navigation, navigation.grid.id, 'wolf', 1)
    const actor = chestHero('hunter', target.position)
    actor.locationId = target.locationId
    const corpses = () =>
        inventory.snapshotChests().filter((chest) => chest.kind === 'corpse')
    return { actor, target, inventory, corpses }
}

it('leaves one fang in a defeated wolf’s body, even when the death is processed again', () => {
    const { actor, target, inventory, corpses } = wolfFixture()
    const { events } = resolveCharacterDamage({
        actor,
        target,
        now,
        damageKind: 'physical',
        amount: 10_000,
        respawnDelayMs: 15_000,
    })
    inventory.dropLootForDeaths(events, () => target)
    inventory.finalizeDeath(target, now)
    expect(inventory.dropLootForDeaths(events, () => target)).toEqual([])
    expect(inventory.finalizeDeath(target, now)).toEqual([])
    expect(hasPendingCorpseReturn(target)).toBe(false)
    expect(actor.inventory).toEqual([])
    expect(corpses()).toMatchObject([
        { itemCount: 1, corpse: { characterId: target.id, visualId: 'wolf' } },
    ])
    const chestId = required(corpses()[0]).id
    inventory.openChestById(actor, chestId, now)
    inventory.containers.handle(
        actor,
        { type: 'take_all_chest_items', chestId },
        now
    )
    expect(actor.inventory).toMatchObject([{ itemId: 'wolf_fang' }])
    expect(inventory.dropLootForDeaths(events, () => target)).toEqual([])
    expect(corpses()).toEqual([])
})

it('does not award a fang for starvation', () => {
    const { target, inventory, corpses } = wolfFixture()
    const death = starveCharacter(target, now)
    expect(target.alive).toBe(false)
    expect(inventory.dropLootForDeaths([death], () => target)).toEqual([])
    expect(inventory.finalizeDeath(target, now)).toEqual([])
    expect(corpses()).toEqual([])
})

it('reports a visible wolf pack once and verifies the site again without a second fang', () => {
    const test = new WorkerSimulation('lumberjack', { genericResource: true })
    const { worker, player, requests } = test
    const addAnimal = (archetype: 'wolf' | 'hare', offset: number) => {
        const visitor = animal(
            test.room.navigationFor(worker),
            worker.locationId,
            archetype,
            test.characters.size
        )
        visitor.position = {
            x: worker.position.x + offset,
            y: worker.position.y,
        }
        test.characters.set(visitor.id, visitor)
        return visitor
    }
    addAnimal('hare', 16)
    const first = addAnimal('wolf', 320)
    test.tick()
    expect(requests.forWorker(worker.id)).toBeNull()

    first.position = { x: worker.position.x + 48, y: worker.position.y }
    const second = addAnimal('wolf', 64)
    test.until(() => requests.forWorker(worker.id) !== null)
    expect(worker.hp).toBe(worker.maxHp)
    expect(test.current()).toMatchObject({
        stage: 'reporting',
        enemyName: 'Волк',
        requiredTrophyItemId: 'wolf_fang',
    })
    expect(requests.allowsWork(worker.id, 'worker_delivery')).toBe(false)
    expect(requests.list()).toEqual([])
    first.alive = false
    second.alive = false
    test.enemy.alive = false
    test.until(() => requests.list().length === 1)
    expect(test.reports).toHaveLength(1)
    expect(test.reports[0]?.text).toContain('волка')
    const { parties } = createWorkerDialogues(test)
    const offer = required(
        parties
            .boardDefinitions(player.id)
            .find(({ id }) => id === test.current().id)
    )
    expect(
        formatAuthoredText(required(offer.descriptionMessage), 'en')
    ).toContain('a wolf')
    test.accept()
    player.inventory.push(
        createItemInstance('bone'),
        createItemInstance('slime_heart')
    )
    expect(test.report()).toContain('трофей')
    player.inventory.push(createItemInstance('wolf_fang'))
    expect(test.report()).toBeNull()
    expect(player.inventory.map(({ itemId }) => itemId)).toEqual([
        'bone',
        'slime_heart',
    ])
    test.until(() => test.current().stage === 'ready')
    expect(worker.locationId).toBe(CENTER_LOCATION_ID)
    first.alive = true
    expect(
        requests.checkTurnIn(
            test.current().id,
            'solo:hero',
            test.room,
            test.now
        )
    ).toContain('снова опасно')
    first.alive = false
    expect(test.report()).toBeNull()
    test.until(() => test.current().stage === 'ready')
    expect(
        requests.checkTurnIn(
            test.current().id,
            'solo:hero',
            test.room,
            test.now
        )
    ).toBeNull()
})
