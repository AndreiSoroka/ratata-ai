import {
    type AdventureSnapshot,
    type CharacterSnapshot,
    prayerAbilityIds,
    type WorldSnapshot,
} from '@my-game-ratata/contracts'

export function bowEquipmentFixture() {
    return {
        equipment: { weapon: { itemId: 'simple_bow', instanceId: 'bow' } },
        ammunition: { itemId: 'wooden_arrow', quantity: 10 },
    } as const
}

export function characterFixture(
    id: string,
    overrides: Partial<CharacterSnapshot> = {}
): CharacterSnapshot {
    return {
        id,
        nickname: id,
        alive: true,
        connected: true,
        archetype: 'human',
        creatureType: 'humanoid',
        visualId: 'player',
        controllerKind: 'network_player',
        faction: 'peaceful',
        health: { kind: 'percent', percent: 100 },
        facing: 'down',
        tags: [],
        path: [],
        attackZones: [],
        position: { x: 0, y: 0 },
        velocity: { x: 0, y: 0 },
        inventory: [],
        equipment: {},
        reputation: {},
        resources: {
            energy: { kind: 'percent', percent: 100, hasCapacity: true },
            mana: { kind: 'percent', percent: 100, hasCapacity: true },
        },
        resourceChecks: readyResources(),
        stats: {
            moveSpeed: 110,
            minDamage: 1,
            maxDamage: 4,
            attackCooldownMs: 600,
            critChance: 0,
            dodgeChance: 0,
        },
        animation: { action: 'idle', startedAt: 0 },
        cooldowns: { attackMsLeft: 0, respawnMsLeft: 0, stunMsLeft: 0 },
        movement: { mode: 'sneaking', dashing: false, dashCooldownMsLeft: 0 },
        theft: {
            cooldownMsLeft: 0,
            wantedMsLeft: 0,
            blacklisted: false,
            lastResult: null,
            accusations: [],
        },
        ...overrides,
    }
}

function readyResources(): NonNullable<CharacterSnapshot['resourceChecks']> {
    return {
        abilities: {
            wide_swing: 'ready',
            circular_swing: 'ready',
            lunge: 'ready',
            pommel_strike: 'ready',
            defensive_stance: 'ready',
            ash_raise: 'ready',
            ash_order: 'ready',
            ash_tame: 'ready',
            ash_exhaustion: 'ready',
            ash_gift: 'ready',
            ash_sacrifice: 'ready',
            ash_heart: 'ready',
            spark: 'ready',
            barrier: 'ready',
            shot: 'ready',
            sniper_shot: 'ready',
            skeleton_strike: 'ready',
            fireball: 'ready',
            greater_fireball: 'ready',
            chains: 'ready',
            blink: 'ready',
            dispel_magic: 'ready',
            city_portal: 'ready',
        },
        prayers: Object.fromEntries(
            prayerAbilityIds.map((id) => [
                id,
                {
                    restore: 'ready',
                    revive: 'ready',
                    harm: 'ready',
                    devotion: 'ready',
                    purify_grave: 'ready',
                },
            ])
        ) as NonNullable<CharacterSnapshot['resourceChecks']>['prayers'],
        dash: 'ready',
        sow: 'ready',
        steal: 'ready',
    }
}

export function worldFixture(characters: CharacterSnapshot[], serverTime = 100_000): WorldSnapshot {
    return { characters, serverTime, tick: 1, items: [], chests: [] }
}

export function adventureFixture(gold = 0): AdventureSnapshot {
    return {
        dialogue: null,
        gold,
        notice: null,
        farmPlots: [],
        resourceNodes: [],
        recipes: [],
        trophies: 0,
        wardRestored: false,
        materials: {
            grain: 0,
            herbs: 0,
            wood: 0,
            fiber: 0,
            scrap: 0,
            iron_ore: 0,
            stone: 0,
            brushwood: 0,
            sapling: 0,
        },
        quest: {
            id: 'quest',
            title: '',
            description: '',
            goal: 3,
            kills: 0,
            status: 'available',
            rewardGold: 40,
        },
        shop: [],
    }
}
