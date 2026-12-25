import type { EquipmentSnapshot } from '@my-game-ratata/contracts'
import { flushPromises, mount } from '@vue/test-utils'
import { expect, it } from 'vitest'

import { bowEquipmentFixture, characterFixture } from '@/game/testing/characterFixture'

import ActionHotbar from './ActionHotbar.vue'
import InventoryOverlay from './InventoryOverlay.vue'

const amulet = { itemId: 'road_amulet', instanceId: 'amulet' } as const
const shield = { itemId: 'wooden_shield', instanceId: 'shield' } as const
const iron = { itemId: 'iron_arrow', instanceId: 'iron', quantity: 13 } as const
const staff = { itemId: 'oak_staff', instanceId: 'staff' } as const

async function inventory(equipment: EquipmentSnapshot) {
    const character = characterFixture('self', {
        ...bowEquipmentFixture(),
        equipment,
        inventory: [amulet, iron, staff],
    })
    const wrapper = mount(InventoryOverlay, {
        props: { character, chests: [] },
        attachTo: document.body,
    })
    await flushPromises()
    return wrapper
}

it('keeps the second hand locked for a bow and shows the chosen ammunition total', async () => {
    const wrapper = await inventory(bowEquipmentFixture().equipment)
    try {
        expect(wrapper.findAll('.equipment-slot')).toHaveLength(6)
        const weapon = wrapper.get('[data-equipment-slot="weapon"]')
        const offhand = wrapper.get('[data-equipment-slot="offhand"]')
        await weapon.trigger('click')
        await flushPromises()
        expect(document.activeElement).toBe(wrapper.get('.equipment-actions button').element)
        await offhand.trigger('click')
        expect(wrapper.get('.equipment-actions').text()).toContain('Обе руки заняты')
        expect(wrapper.find('.equipment-actions button').exists()).toBe(false)
        expect(wrapper.emitted('equipmentAction')).toBeUndefined()
        expect(wrapper.get('[data-equipment-slot="ammo"]').text()).toContain('10')
        await wrapper.get('[data-item-instance-id="iron"]').trigger('click')
        await flushPromises()
        await wrapper.get('.inventory-actions button').trigger('click')
        expect(wrapper.emitted('inventoryAction')).toEqual([
            [{ action: 'select_ammo', itemInstanceId: 'iron' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('shows which gear moves to the bag and sends the chosen hand for an amulet', async () => {
    const weapon = { itemId: 'simple_wand', instanceId: 'wand' } as const
    const wrapper = await inventory({ weapon, offhand: shield })
    try {
        await wrapper.get('[data-item-instance-id="staff"]').trigger('click')
        const actions = wrapper.get('.inventory-actions')
        expect(actions.text()).toContain('Простой жезл')
        expect(actions.text()).toContain('Деревянный щит')
        await wrapper.get('[data-item-instance-id="amulet"]').trigger('click')
        await flushPromises()
        const buttons = wrapper.findAll('.inventory-actions button')
        expect(buttons[0]!.text()).toBe('В основную руку')
        expect(buttons[1]!.text()).toBe('Во вторую руку')
        await buttons[1]!.trigger('click')
        expect(wrapper.emitted('inventoryAction')).toEqual([
            [{ action: 'equip', slot: 'offhand', itemInstanceId: 'amulet' }],
        ])
    } finally {
        wrapper.unmount()
    }
})

it('allows replacing an amulet but prevents equipping both hands with amulets', async () => {
    const wrapper = await inventory({ offhand: { itemId: 'grave_amulet', instanceId: 'grave' } })
    try {
        await wrapper.get('[data-item-instance-id="amulet"]').trigger('click')
        await flushPromises()
        const buttons = wrapper.findAll('.inventory-actions button')
        expect(buttons[0]!.attributes('disabled')).toBeDefined()
        expect(document.activeElement).toBe(buttons[1]!.element)
        await buttons[0]!.trigger('click')
        expect(wrapper.emitted('inventoryAction')).toBeUndefined()
    } finally {
        wrapper.unmount()
    }
})

it('blocks missing gear, empty arrow type and unsupported aimed shots before queuing repeat attacks', async () => {
    const player = characterFixture('ranger', {
        heroClass: 'ranger',
        inventory: [iron],
        abilities: { known: ['shot', 'sniper_shot'], cooldowns: {}, barrier: null, casting: null },
    })
    const target = characterFixture('enemy', { faction: 'monsters' })
    const wrapper = mount(ActionHotbar, {
        props: { player, target, characters: [player, target], blocked: false },
    })
    try {
        const shot = wrapper.findAll('.hotbar-slot')[1]!
        expect(shot.attributes('aria-description')).toContain('лук или рогатку')
        wrapper.vm.activate(1)
        await wrapper.setProps({
            player: {
                ...player,
                ...bowEquipmentFixture(),
                ammunition: { itemId: 'wooden_arrow', quantity: 0 },
            },
        })
        expect(shot.attributes('aria-description')).toContain('Нет стрел')
        wrapper.vm.activate(1)
        wrapper.vm.activate(1)
        await wrapper.setProps({
            player: {
                ...player,
                equipment: { weapon: { itemId: 'slingshot', instanceId: 'sling' } },
            },
        })
        wrapper.vm.activate(0)
        wrapper.vm.activate(2)
        expect(wrapper.emitted('command')).toBeUndefined()
        wrapper.vm.activate(1)
        expect(wrapper.emitted('command')).toEqual([
            [
                {
                    type: 'auto_action',
                    action: { kind: 'ability', abilityId: 'shot', targetId: 'enemy', once: true },
                },
            ],
        ])
    } finally {
        wrapper.unmount()
    }
})
