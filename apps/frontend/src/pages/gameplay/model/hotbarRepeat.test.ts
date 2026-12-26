import {
    ABILITY_DEFINITIONS,
    type AbilityId,
    authoredPhrase,
    type HeroClass,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { afterEach, expect, it, vi } from 'vitest'

import { bowEquipmentFixture, characterFixture } from '../../../game/testing/characterFixture'
import { clickWithPointer } from '../../../game/testing/clickWithPointer'
import ActionHotbar from '../ui/ActionHotbar.vue'

afterEach(() => vi.restoreAllMocks())
const enemy = characterFixture('enemy', { faction: 'monsters', relationship: 'hostile' })
function mage() {
    return characterFixture('mage', {
        heroClass: 'arcanist',
        abilities: { known: ['spark'], cooldowns: {}, casting: null, barrier: null },
    })
}
function oneSpark(targetId: string) {
    return {
        type: 'auto_action',
        action: { kind: 'ability', abilityId: 'spark', targetId, once: true },
    } as const
}
it.each<[HeroClass, AbilityId[]]>([
    ['vanguard', []],
    ['ranger', ['shot', 'sniper_shot']],
    ['arcanist', ['spark', 'barrier']],
    ['cleric', ['pray']],
])('starts %s with a basic attack and all its known abilities', (heroClass, known) => {
    const player = characterFixture('self', {
        heroClass,
        abilities: { known, cooldowns: {}, casting: null, barrier: null },
    })
    const wrapper = mount(ActionHotbar, { props: { player, characters: [player], blocked: false } })
    try {
        const labels = ['Удар ножом', ...known.map((id) => ABILITY_DEFINITIONS[id].name)]
        const slots = wrapper.findAll('.hotbar-slot')
        expect(slots).toHaveLength(4)
        slots.forEach((slot, index) => {
            expect(slot.attributes('aria-label')).toContain(
                `${index + 1}: ${labels[index] ?? 'Пусто'}.`
            )
        })
        expect(wrapper.emitted('command')).toBeUndefined()
        expect(wrapper.emitted('cancel')).toBeUndefined()
    } finally {
        wrapper.unmount()
    }
})
it('requests one aimed cast and ignores further presses after enabling repetition during cooldown', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = mage()
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy], target: enemy, blocked: false },
    })
    try {
        wrapper.vm.activate(1)
        await wrapper.setProps({
            player: { ...player, abilities: { ...player.abilities!, cooldowns: { spark: 500 } } },
        })
        wrapper.vm.activate(1)
        await wrapper.setProps({ player: { ...player, control: { mode: 'none', targetId: null } } })
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [oneSpark(enemy.id)],
            [
                {
                    type: 'auto_action',
                    action: { kind: 'ability', abilityId: 'spark', targetId: enemy.id },
                },
            ],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('clears only the rejected request when a one-shot ability has already been promoted', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = mage()
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy], target: enemy, blocked: false },
    })
    const reject = (once: boolean) =>
        wrapper.vm.rejectAbilityAction({
            kind: 'notice',
            actorId: player.id,
            ...authoredPhrase('combat.actionTargetUnavailable', {
                requestedAbilityId: 'spark',
                requestedTargetId: enemy.id,
                ...(once ? { requestedOnce: 1 } : {}),
            }),
        })
    try {
        wrapper.vm.activate(1)
        expect(wrapper.vm.hasPendingAttack(`character:${enemy.id}`)).toBe(true)
        reject(true)
        expect(wrapper.vm.hasPendingAttack(`character:${enemy.id}`)).toBe(false)
        wrapper.vm.activate(1)
        wrapper.vm.activate(1)
        await wrapper.vm.$nextTick()
        expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
        reject(true)
        await wrapper.vm.$nextTick()
        expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
        reject(false)
        await wrapper.vm.$nextTick()
        expect(wrapper.find('[aria-label="Автоповтор"]').exists()).toBe(false)
        expect(wrapper.vm.hasPendingAttack(`character:${enemy.id}`)).toBe(false)
        expect(wrapper.emitted('command')).toEqual([
            [oneSpark(enemy.id)],
            [oneSpark(enemy.id)],
            [
                {
                    type: 'auto_action',
                    action: { kind: 'ability', abilityId: 'spark', targetId: enemy.id },
                },
            ],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('uses the waiting attack slot for a weak strike before attempting to acquire a target', async () => {
    const player = characterFixture('self', {
        control: {
            mode: 'action',
            targetId: enemy.id,
            action: { kind: 'attack', targetId: enemy.id },
            waiting: 'resources',
        },
    })
    const acquireAttackTarget = vi.fn<() => string>(() => 'nearer-enemy')
    const wrapper = mount(ActionHotbar, {
        props: { player, acquireAttackTarget, characters: [player, enemy], blocked: false },
    })
    try {
        expect(wrapper.get('.hotbar-waiting').text()).toBe('Ждём силы · 1 — слабый удар')
        expect(wrapper.get('.hotbar-waiting [data-input-icon]').attributes('data-input-icon')).toBe(
            '1'
        )
        wrapper.vm.activate(0)
        await clickWithPointer(wrapper.get('.hotbar-slot').element)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'weak_auto_attack' }],
            [{ type: 'weak_auto_attack' }],
        ])
        expect(acquireAttackTarget).not.toHaveBeenCalled()
        expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
    } finally {
        wrapper.unmount()
    }
})

it('can promote a targeted cast to repeat after the single cast lacked resources', () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = mage()
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy], target: enemy, blocked: false },
    })
    try {
        wrapper.vm.activate(1)
        wrapper.vm.rejectAbilityAction({
            kind: 'notice',
            actorId: player.id,
            ...authoredPhrase('combat.lowSpellMana', {
                requestedAbilityId: 'spark',
                requestedTargetId: enemy.id,
                requestedOnce: 1,
            }),
        })
        expect(wrapper.vm.hasPendingAttack(`character:${enemy.id}`)).toBe(false)
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [oneSpark(enemy.id)],
            [
                {
                    type: 'auto_action',
                    action: { kind: 'ability', abilityId: 'spark', targetId: enemy.id },
                },
            ],
        ])
    } finally {
        wrapper.unmount()
    }
})

it.each([
    ['mana', 'Повтор: ждём ману'],
    ['energy', 'Повтор: ждём силы'],
] as const)(
    'uses the owner resource check when the Spark repeat is waiting for %s',
    (resource, text) => {
        const player = mage()
        player.resourceChecks!.abilities.spark = resource
        player.control = {
            mode: 'action',
            targetId: enemy.id,
            action: { kind: 'ability', abilityId: 'spark', targetId: enemy.id },
            waiting: 'resources',
        }
        const wrapper = mount(ActionHotbar, {
            props: { player, characters: [player, enemy], target: enemy, blocked: false },
        })
        try {
            expect(wrapper.get('.hotbar-waiting').text()).toBe(text)
            wrapper.vm.activate(1)
            expect(wrapper.emitted('command')).toBeUndefined()
        } finally {
            wrapper.unmount()
        }
    }
)

it('arms triage after the first prayer fills its target', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = characterFixture('self', {
        heroClass: 'cleric',
        health: { kind: 'exact' as const, current: 2, max: 24 },
        abilities: { known: ['pray'], cooldowns: {}, casting: null, barrier: null },
    })
    const wrapper = mount(ActionHotbar, { props: { player, characters: [player], blocked: false } })
    try {
        wrapper.vm.activate(1)
        const healed = {
            ...player,
            health: { kind: 'exact' as const, current: 24, max: 24 },
            abilities: { ...player.abilities!, cooldowns: { pray: 2800 } },
        }
        await wrapper.setProps({ player: healed, characters: [healed] })
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')?.[1]).toEqual([
            {
                type: 'auto_action',
                action: {
                    kind: 'prayer',
                    abilityId: 'pray',
                    targeting: { mode: 'triage' },
                },
            },
        ])
    } finally {
        wrapper.unmount()
    }
})
it('can arm a meaningful prayer while waiting for mana and displays authoritative waiting', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = characterFixture('self', {
        heroClass: 'cleric',
        health: { kind: 'exact' as const, current: 2, max: 24 },
        resources: {
            mana: { kind: 'percent', percent: 0, hasCapacity: true },
            energy: { kind: 'percent', percent: 100, hasCapacity: true },
        },
        resourceChecks: {
            ...characterFixture('self').resourceChecks!,
            prayers: {
                ...characterFixture('self').resourceChecks!.prayers,
                pray: { ...characterFixture('self').resourceChecks!.prayers.pray, restore: 'mana' },
            },
        },
        abilities: { known: ['pray'], cooldowns: {}, casting: null, barrier: null },
    })
    const wrapper = mount(ActionHotbar, { props: { player, characters: [player], blocked: false } })
    try {
        const request = { type: 'use_ability', abilityId: 'pray', targeting: { mode: 'triage' } }
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([[request]])
        wrapper.vm.activate(1)
        const action = {
            kind: 'prayer',
            abilityId: 'pray',
            targeting: { mode: 'triage' },
        } as const
        expect(wrapper.emitted('command')).toEqual([[request], [{ type: 'auto_action', action }]])
        await wrapper.setProps({
            player: {
                ...player,
                control: { mode: 'action', targetId: player.id, action, waiting: 'resources' },
            },
        })
        expect(wrapper.findAll('.hotbar-slot')[1]!.classes()).toContain('active')
        expect(wrapper.get('.hotbar-waiting').text()).toBe('Повтор: ждём ману')
        await wrapper.setProps({
            player: {
                ...player,
                control: { mode: 'action', targetId: null, action, waiting: 'target' },
            },
        })
        expect(wrapper.get('.hotbar-waiting').text()).toBe('Ждём подходящую цель')
        expect(wrapper.findAll('.hotbar-slot')[1]!.classes()).toContain('active')
        for (const waiting of ['action', null] as const) {
            await wrapper.setProps({
                player: {
                    ...player,
                    control: { mode: 'action', targetId: player.id, action, waiting },
                },
            })
            expect(wrapper.find('.hotbar-waiting').exists()).toBe(false)
            expect(wrapper.get('[aria-label="Автоповтор"]').text()).toBe('↻')
        }
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toHaveLength(2)
    } finally {
        wrapper.unmount()
    }
})
it('retargets an optimistic prayer without restarting the repeat before acknowledgement', async () => {
    vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = characterFixture('self', {
        heroClass: 'cleric',
        health: { kind: 'exact', current: 2, max: 24 },
        abilities: { known: ['pray'], cooldowns: {}, casting: null, barrier: null },
    })
    const wrapper = mount(ActionHotbar, { props: { player, characters: [player], blocked: false } })
    try {
        wrapper.vm.activate(1)
        wrapper.vm.activate(1)
        await wrapper.setProps({ prayerFocusId: player.id, target: player })
        const action = {
            kind: 'prayer',
            abilityId: 'pray',
            targeting: { mode: 'triage', preferredTargetId: player.id },
        } as const
        expect(wrapper.emitted('command')?.at(-1)).toEqual([
            { type: 'set_prayer_focus', targetId: player.id },
        ])
        await wrapper.setProps({
            player: { ...player, control: { mode: 'action', targetId: player.id, action } },
        })
        await wrapper.setProps({ prayerFocusId: undefined, target: enemy })
        expect(wrapper.emitted('command')?.at(-1)).toEqual([
            { type: 'set_prayer_focus', targetId: null },
        ])
        expect(wrapper.findAll('.hotbar-slot')[1]!.classes()).toContain('active')
        await wrapper.setProps({ player: { ...player, control: { mode: 'none', targetId: null } } })
        expect(wrapper.findAll('.hotbar-slot')[1]!.classes()).not.toContain('active')
    } finally {
        wrapper.unmount()
    }
})
it('expires a double-press gesture at 301 ms and resets it when the target changes', async () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const player = mage(),
        other = { ...enemy, id: 'other' }
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy, other], target: enemy, blocked: false },
    })
    try {
        wrapper.vm.activate(1)
        now += 301
        wrapper.vm.activate(1)
        await wrapper.setProps({ target: other })
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [oneSpark(enemy.id)],
            [oneSpark(enemy.id)],
            [oneSpark(other.id)],
        ])
    } finally {
        wrapper.unmount()
    }
})
it('consumes food once per double-press gesture and allows rebinding the basic attack', async () => {
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    const player = mage()
    player.inventory = [{ instanceId: 'apple', itemId: 'food' }]
    player.health = { kind: 'exact', current: 27, max: 30 }
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy], target: enemy, blocked: false },
    })
    try {
        wrapper.vm.assignItem(3, 'food')
        wrapper.vm.activate(3)
        await wrapper.setProps({
            player: { ...player, inventory: [{ instanceId: 'apple-2', itemId: 'food' }] },
        })
        wrapper.vm.activate(3)
        expect(wrapper.emitted('command')).toEqual(
            Array.from({ length: 1 }, () => [
                { type: 'inventory_action', action: 'eat', itemInstanceId: 'apple' },
            ])
        )
        now += 301
        wrapper.vm.activate(3)
        expect(wrapper.emitted('command')?.at(-1)).toEqual([
            { type: 'inventory_action', action: 'eat', itemInstanceId: 'apple-2' },
        ])
        await wrapper.vm.edit(1)
        await wrapper
            .findAll('.hotbar-picker button')
            .find((button) => button.text().includes('Удар ножом'))!
            .trigger('click')
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')?.at(-1)).toEqual([
            { type: 'auto_action', action: { kind: 'attack', targetId: enemy.id, once: true } },
        ])
    } finally {
        wrapper.unmount()
    }
})

it('keeps automatic repetition on one slot when the same ability is bound twice', async () => {
    const player = mage()
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy], target: enemy, blocked: false },
    })
    try {
        await wrapper.vm.edit(2)
        await wrapper.get('.hotbar-picker button').trigger('click')
        wrapper.vm.activate(1)
        wrapper.vm.activate(1)
        const action = { kind: 'ability', abilityId: 'spark', targetId: enemy.id } as const
        await wrapper.setProps({
            player: {
                ...player,
                control: { mode: 'action', targetId: enemy.id, action, waiting: 'cooldown' },
            },
        })
        expect(wrapper.findAll('.hotbar-slot.active')).toHaveLength(1)
        expect(wrapper.findAll('.hotbar-slot')[1]!.classes()).toContain('active')
        wrapper.vm.activate(2)
        expect(wrapper.emitted('command')).toEqual([
            [oneSpark(enemy.id)],
            [{ type: 'auto_action', action }],
        ])
        wrapper.vm.activate(2)
        await wrapper.vm.$nextTick()
        expect(wrapper.emitted('command')).toHaveLength(2)
        expect(wrapper.findAll('.hotbar-slot.active')).toHaveLength(1)
        expect(wrapper.findAll('.hotbar-slot')[1]!.classes()).toContain('active')
    } finally {
        wrapper.unmount()
    }
})

it('fires Shot forward without selecting a target and previews the shared facing range', async () => {
    const player = characterFixture('ranger', {
        heroClass: 'ranger',
        basicAttackKind: 'melee',
        facing: 'left',
        position: { x: 100, y: 100 },
        ...bowEquipmentFixture(),
        abilities: { known: ['shot'], cooldowns: {}, barrier: null, casting: null },
    })
    const wrapper = mount(ActionHotbar, { props: { player, characters: [player], blocked: false } })
    try {
        expect(wrapper.findAll('.hotbar-slot')[1]!.attributes('title')).toContain(
            'Быстрый выстрел вперёд ←'
        )
        expect(wrapper.emitted('shotPreviewChange')?.at(-1)).toEqual([
            { origin: { x: 100, y: 100 }, endpoint: { x: 36, y: 100 } },
        ])
        wrapper.vm.activate(1)
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'use_ability', abilityId: 'shot' }],
            [{ type: 'auto_action', action: { kind: 'ability', abilityId: 'shot' } }],
        ])
        const nearbyEnemy = { ...enemy, position: { x: 68, y: 100 } }
        await wrapper.setProps({ target: nearbyEnemy, characters: [player, nearbyEnemy] })
        expect(wrapper.emitted('shotPreviewChange')?.at(-1)).toEqual([undefined])
        wrapper.vm.resetGesture()
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')?.at(-1)).toEqual([
            {
                type: 'auto_action',
                action: { kind: 'ability', abilityId: 'shot', targetId: enemy.id, once: true },
            },
        ])
        await wrapper.setProps({ blocked: true, target: undefined })
        expect(wrapper.emitted('shotPreviewChange')?.at(-1)).toEqual([undefined])
    } finally {
        wrapper.unmount()
    }
})
