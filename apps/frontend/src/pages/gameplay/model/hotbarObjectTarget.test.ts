import {
    ABILITY_DEFINITIONS,
    abilityIds,
    forwardShot,
    isArrowAbility,
    isAttackAbility,
} from '@my-game-ratata/contracts'
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'

import { bowEquipmentFixture, characterFixture } from '../../../game/testing/characterFixture'
import { graveFixture } from '../../../game/testing/graveFixture'
import ActionHotbar from '../ui/ActionHotbar.vue'

it('allows forward basic attacks and quick shots with an object in focus', async () => {
    const player = characterFixture('self', {
        heroClass: 'ranger',
        abilities: { known: ['shot'], cooldowns: {}, casting: null, barrier: null },
    })
    const enemy = characterFixture('nearby-enemy', { faction: 'monsters' })
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy], blocked: false, focusKey: 'world:sign' },
    })
    try {
        for (const slot of [0, 1]) {
            if (slot === 1)
                await wrapper.setProps({ player: { ...player, ...bowEquipmentFixture() } })
            const button = wrapper.findAll('.hotbar-slot')[slot]!
            expect(button.attributes('aria-disabled')).toBe('false')
            expect(button.attributes('data-unavailable')).toBeUndefined()
            wrapper.vm.activate(slot)
        }
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'attack' }],
            [{ type: 'use_ability', abilityId: 'shot' }],
        ])
        expect(wrapper.emitted('shotPreviewChange')?.at(-1)).toEqual([
            forwardShot(player.position, player.facing),
        ])
    } finally {
        wrapper.unmount()
    }
})

it('lets Mother prayer triage while an object owns the combat focus', () => {
    const player = characterFixture('cleric', {
        heroClass: 'cleric',
        health: { kind: 'exact', current: 5, max: 24 },
        abilities: { known: ['pray'], cooldowns: {}, casting: null, barrier: null },
    })
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player], focusKey: 'world:sign', blocked: false },
    })
    try {
        expect(wrapper.findAll('.hotbar-slot')[1]!.attributes('aria-disabled')).toBe('false')
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'use_ability', abilityId: 'pray', targeting: { mode: 'triage' } }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('discards a pending repetition gesture when an object replaces a combat target', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
    const player = characterFixture('self', {
        heroClass: 'ranger',
        ...bowEquipmentFixture(),
        abilities: { known: ['shot'], cooldowns: {}, casting: null, barrier: null },
    })
    const enemy = characterFixture('enemy', { faction: 'monsters' })
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, enemy], target: enemy, blocked: false },
    })
    try {
        wrapper.vm.activate(1)
        await wrapper.setProps({ target: undefined, focusKey: 'world:sign' })
        wrapper.vm.activate(1)
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [
                {
                    type: 'auto_action',
                    action: { kind: 'ability', abilityId: 'shot', targetId: enemy.id, once: true },
                },
            ],
            [{ type: 'use_ability', abilityId: 'shot' }],
            [{ type: 'auto_action', action: { kind: 'ability', abilityId: 'shot' } }],
        ])
    } finally {
        wrapper.unmount()
        clock.mockRestore()
    }
})

it('fires Sniper forward or at a hostile and displays the shared attack cooldown', async () => {
    const player = characterFixture('ranger', {
        heroClass: 'ranger',
        ...bowEquipmentFixture(),
        abilities: { known: ['shot', 'sniper_shot'], cooldowns: {}, casting: null, barrier: null },
    })
    const target = characterFixture('enemy', { faction: 'monsters' })
    const friend = characterFixture('friend')
    const wrapper = mount(ActionHotbar, {
        props: { player, target: friend, characters: [player, friend, target], blocked: false },
    })
    try {
        const slots = wrapper.findAll('.hotbar-slot')
        expect(slots[2]!.attributes('aria-description')).toContain('вперёд ↓')
        wrapper.vm.activate(2)
        await wrapper.setProps({ target: undefined, grave: graveFixture() })
        expect(slots[2]!.attributes('aria-description')).toContain('вперёд ↓')
        wrapper.vm.activate(2)
        await wrapper.setProps({ target, grave: undefined })
        wrapper.vm.activate(2)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'use_ability', abilityId: 'sniper_shot' }],
            [{ type: 'use_ability', abilityId: 'sniper_shot' }],
            [
                {
                    type: 'auto_action',
                    action: {
                        kind: 'ability',
                        abilityId: 'sniper_shot',
                        targetId: target.id,
                        once: true,
                    },
                },
            ],
        ])
        await wrapper.setProps({
            player: { ...player, cooldowns: { ...player.cooldowns, attackMsLeft: 1800 } },
        })
        expect(slots[1]!.attributes('aria-description')).toContain('Восстановление: 1.8 с')
        expect(slots[2]!.attributes('aria-description')).toContain('Восстановление: 1.8 с')
    } finally {
        wrapper.unmount()
    }
})

it('keeps forward Spark available when the highlighted hostile is behind cover', () => {
    const player = characterFixture('mage', {
        abilities: { known: ['spark'], cooldowns: {}, casting: null, barrier: null },
    })
    const target = characterFixture('enemy', { faction: 'monsters' })
    const wrapper = mount(ActionHotbar, {
        props: {
            player,
            target,
            characters: [player, target],
            canReach: () => false,
            blocked: false,
        },
    })
    try {
        expect(wrapper.findAll('.hotbar-slot')[1]!.attributes('aria-description')).toContain(
            'вперёд'
        )
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([[{ type: 'use_ability', abilityId: 'spark' }]])
    } finally {
        wrapper.unmount()
    }
})

it.each(abilityIds.filter(isAttackAbility))(
    'pins an off-axis focus for both a single %s and repeat',
    async (abilityId) => {
        const clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
        const player = characterFixture('self', {
            facing: 'left',
            ...(isArrowAbility(abilityId) ? bowEquipmentFixture() : {}),
            abilities: {
                known: [abilityId],
                cooldowns: {},
                casting: null,
                barrier: null,
                parameters: {
                    pommel_strike: {
                        range: 24,
                        mana: 0,
                        energy: 23,
                        cooldownMs: 6000,
                        windupMs: 200,
                        geometry: {
                            kind: 'rectangles',
                            zones: [{ ownerId: 'self', minX: -16, maxX: 16, minY: 0, maxY: 14.4 }],
                        },
                    },
                },
            },
        })
        const target = characterFixture('enemy', {
            faction: 'monsters',
            position: abilityId === 'sniper_shot' ? { x: 161, y: 17 } : { x: 40, y: 17 },
        })
        const repeat = { kind: 'ability', abilityId, targetId: target.id } as const
        const once = { ...repeat, once: true } as const
        const wrapper = mount(ActionHotbar, {
            props: { player, target, characters: [player, target], blocked: false },
        })
        try {
            const slot = wrapper.findAll('.hotbar-slot')[1]!
            expect(slot.attributes('aria-description')).not.toContain('вперёд')
            expect(wrapper.emitted('shotPreviewChange')?.at(-1)).toEqual([undefined])
            wrapper.vm.activate(1)
            await wrapper.setProps({
                player: {
                    ...player,
                    control: {
                        mode: 'action',
                        action: once,
                        targetId: target.id,
                        waiting: 'range',
                    },
                },
            })
            expect(wrapper.get('.hotbar-waiting').text()).toBe('Подходим к цели')
            expect(slot.attributes('aria-pressed')).toBe('false')
            wrapper.vm.activate(1)
            wrapper.vm.activate(1)
            expect(wrapper.emitted('command')).toEqual([
                [{ type: 'auto_action', action: once }],
                [{ type: 'auto_action', action: repeat }],
            ])
        } finally {
            wrapper.unmount()
            clock.mockRestore()
        }
    }
)

it('still permits self barrier, real food consumption and planting while an object is selected', async () => {
    const player = characterFixture('self', {
        health: { kind: 'exact', current: 27, max: 30 },
        abilities: { known: ['barrier'], cooldowns: {}, casting: null, barrier: null },
        inventory: [
            { instanceId: 'apple', itemId: 'food' },
            { instanceId: 'tree', itemId: 'sapling' },
        ],
    })
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player], blocked: false, focusKey: 'world:sign' },
    })
    try {
        await wrapper.vm.edit(1)
        await wrapper.get('.hotbar-picker button').trigger('click')
        wrapper.vm.assignItem(2, 'food')
        wrapper.vm.assignItem(3, 'sapling')
        await wrapper.vm.$nextTick()
        for (const slot of [1, 2, 3]) {
            expect(wrapper.findAll('.hotbar-slot')[slot]!.attributes('aria-disabled')).toBe('false')
            wrapper.vm.activate(slot)
        }
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'use_ability', abilityId: 'barrier' }],
            [{ type: 'inventory_action', action: 'eat', itemInstanceId: 'apple' }],
        ])
        expect(wrapper.emitted('plant')).toHaveLength(1)
    } finally {
        wrapper.unmount()
    }
})

it('casts fire at a friendly selection or forward and never turns two casts into repetition', async () => {
    const player = characterFixture('fire-caster', {
        abilities: { known: ['fireball'], cooldowns: {}, casting: null, barrier: null },
    })
    const friend = characterFixture('friend')
    const wrapper = mount(ActionHotbar, {
        props: { player, characters: [player, friend], target: friend, blocked: false },
    })
    try {
        await wrapper.vm.edit(1)
        await wrapper.get('.hotbar-picker button').trigger('click')
        wrapper.vm.activate(1)
        wrapper.vm.activate(1)
        await wrapper.setProps({ target: undefined, grave: graveFixture({ phase: 'ruined' }) })
        expect(wrapper.findAll('.hotbar-slot')[1]!.attributes('aria-description')).toContain(
            'Вперёд'
        )
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [{ type: 'use_ability', abilityId: 'fireball', targetId: friend.id }],
            [{ type: 'use_ability', abilityId: 'fireball', targetId: friend.id }],
            [{ type: 'use_ability', abilityId: 'fireball' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it.each(['fireball', 'greater_fireball'] as const)(
    'keeps a distant %s aim in the command and tooltip until the target is hidden',
    async (abilityId) => {
        const player = characterFixture('caster', {
            abilities: { known: [abilityId], cooldowns: {}, casting: null, barrier: null },
        })
        const position = { x: 160, y: 120 }
        const target = characterFixture('enemy', { faction: 'monsters', position })
        const grave = graveFixture({ position })
        const wrapper = mount(ActionHotbar, {
            props: { player, target, characters: [player, target], blocked: false },
        })
        try {
            const tooltip = () => wrapper.findAll('.hotbar-slot')[1]!.attributes('aria-description')
            expect(tooltip()).toContain(target.nickname)
            expect(tooltip()).toContain('Снаряд не долетит до цели')
            wrapper.vm.activate(1)
            await wrapper.setProps({ canReach: () => false })
            expect(tooltip()).toContain('Вперёд')
            wrapper.vm.activate(1)
            await wrapper.setProps({ target: undefined, grave })
            expect(tooltip()).toContain('В выбранную могилу')
            expect(tooltip()).toContain('Снаряд не долетит до цели')
            wrapper.vm.activate(1)
            const cast = { type: 'use_ability', abilityId }
            expect(wrapper.emitted('command')).toEqual([
                [{ ...cast, targetId: target.id }],
                [cast],
                [{ ...cast, target: { kind: 'grave', id: grave.id } }],
            ])
        } finally {
            wrapper.unmount()
        }
    }
)

it.each(['arrow', 'spark'] as const)(
    'directs a ranged basic %s at a distant dummy or active grave',
    async (basicAttackKind) => {
        const player = characterFixture('self', { basicAttackKind })
        const position = { x: 80, y: 60 }
        const target = characterFixture('dummy', { trainingTarget: { areaId: 'yard' }, position })
        const grave = graveFixture({ position })
        const wrapper = mount(ActionHotbar, {
            props: { player, target, characters: [player, target], blocked: false },
        })
        try {
            wrapper.vm.activate(0)
            await wrapper.setProps({ target: undefined, grave })
            wrapper.vm.activate(0)
            expect(wrapper.emitted('command')).toEqual([
                [{ type: 'attack', targetId: target.id }],
                [{ type: 'attack', target: { kind: 'grave', id: grave.id } }],
            ])
        } finally {
            wrapper.unmount()
        }
    }
)

it.each(['shot', 'spark'] as const)(
    'shows the approach hint for %s just beyond the diagonal flight limit',
    async (abilityId) => {
        const player = characterFixture('hero', {
            ...(isArrowAbility(abilityId) ? bowEquipmentFixture() : {}),
            abilities: { known: [abilityId], cooldowns: {}, casting: null, barrier: null },
        })
        const range = ABILITY_DEFINITIONS[abilityId].range
        const target = characterFixture('enemy', {
            faction: 'monsters',
            position: { x: range, y: 10 },
        })
        const wrapper = mount(ActionHotbar, {
            props: { player, target, characters: [player, target], blocked: false },
        })
        try {
            const tooltip = () => wrapper.findAll('.hotbar-slot')[1]!.attributes('aria-description')
            expect(tooltip()).toContain('Подойдёт к выбранной цели')
            await wrapper.setProps({ target: { ...target, position: { x: range - 1, y: 10 } } })
            expect(tooltip()).not.toContain('Подойдёт к выбранной цели')
        } finally {
            wrapper.unmount()
        }
    }
)
