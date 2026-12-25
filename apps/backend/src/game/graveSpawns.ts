import {
    type ConstellationId,
    FINAL_DEATH_SKELETON_DELAY_MS,
    GRAVE_MAX_HP,
    GRAVE_MAX_LIVING,
    GRAVE_PURIFY_STEPS,
    GRAVE_RESTORE_MS,
    GRAVE_SPAWN_INTERVAL_MS,
    graveBounds,
    type GraveSourceDefinition,
} from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { hasPendingCorpseReturn } from './corpseReturns'
import { rememberFamineSource } from './deathCause'
import { GraveGuardians } from './graveGuardians'
import {
    finalGravePosition,
    type GraveGround,
    safeSkeletonSpawn,
} from './gravePlacement'
import type { GraveCombatTarget, GraveDamageResult } from './graveRules'
import {
    createGraveSource,
    type GraveSource,
    restoreSource,
    snapshotSource,
} from './graveSourceState'
import type { NavigationService } from './navigation'
import { createSkeleton, type SpawnedCharacter } from './spawns'
import { StarvationGraves } from './starvationGraves'
import { rememberInheritedPath } from './undeadSurvivalState'

interface SpawnContext extends GraveGround {
    add: (spawn: SpawnedCharacter, inheritedMasteryLevel: number) => void
    remove: (id: string) => void
}

/** Sources own birth cadence; their ordinary shared characters own combat and death. */
export class GraveSpawns {
    private readonly sources = new Map<string, GraveSource>()
    private readonly guardians = new GraveGuardians()
    private readonly starvationGraves = new StarvationGraves(this.sources)
    public readonly scheduleStarvation = this.starvationGraves.schedule

    public snapshot(locationId: string): GraveCombatTarget[] {
        return [...this.sources.values()]
            .filter((source) => source.definition.locationId === locationId)
            .map(snapshotSource)
    }

    public get(id: string): GraveCombatTarget | undefined {
        const source = this.sources.get(id)
        return source === undefined ? undefined : snapshotSource(source)
    }

    public damage(id: string, amount: number, now: number): GraveDamageResult {
        const source = this.sources.get(id)
        if (
            source?.phase !== 'active' ||
            !Number.isFinite(amount) ||
            !Number.isFinite(now) ||
            amount <= 0
        ) {
            return { accepted: false, hpDamage: 0, ruined: false }
        }
        const units = Math.min(
            source.hpUnits,
            Math.round(Math.min(GRAVE_MAX_HP, amount) * 100)
        )
        if (units <= 0) {
            return { accepted: false, hpDamage: 0, ruined: false }
        }
        source.hpUnits -= units
        if (source.hpUnits === 0) {
            source.phase = 'ruined'
            source.restoresAt = now + GRAVE_RESTORE_MS
        }
        return {
            accepted: true,
            hpDamage: units / 100,
            ruined: source.phase === 'ruined',
        }
    }

    public contributePurification(id: string, receiptId: string, now: number) {
        const source = this.sources.get(id)
        if (
            source === undefined ||
            source.phase === 'purified' ||
            !Number.isFinite(now) ||
            receiptId.length === 0 ||
            source.purificationReceipts.has(receiptId)
        ) {
            return {
                accepted: false,
                purified: false,
                completed: source?.purificationReceipts.size ?? 0,
            }
        }
        source.purificationReceipts.add(receiptId)
        const completed = source.purificationReceipts.size
        const purified = completed >= GRAVE_PURIFY_STEPS && this.purify(id, now)
        return { accepted: true, purified, completed }
    }

    public purify(id: string, now: number): boolean {
        const source = this.sources.get(id)
        if (
            source === undefined ||
            source.phase === 'purified' ||
            !Number.isFinite(now)
        ) {
            return false
        }
        source.phase = 'purified'
        source.hpUnits = 0
        source.restoresAt = null
        this.guardians.release(id)
        // Keep the receipt and descendants: existing actors keep their ordinary life cycle.
        return true
    }

    public register(
        definition: GraveSourceDefinition,
        initialChildren: readonly string[],
        now: number,
        firstDelay = GRAVE_SPAWN_INTERVAL_MS,
        firstMasteryLevel = 0,
        reserveRevival = false
    ): void {
        if (this.sources.has(definition.id)) {
            return
        }
        this.sources.set(
            definition.id,
            createGraveSource(
                definition,
                initialChildren,
                now,
                firstDelay,
                firstMasteryLevel,
                reserveRevival
            )
        )
    }

    public schedule(
        character: GameCharacter,
        now: number,
        navigation: NavigationService,
        inheritedMasteryLevel = 0,
        firstMasteryPath?: ConstellationId
    ): void {
        if (!character.tags.has('state.retired') || character.alive) {
            return
        }
        if (
            this.scheduleStarvation(
                character,
                now,
                inheritedMasteryLevel,
                firstMasteryPath
            )
        ) {
            return
        }
        const id = `final:${character.id}`
        if (
            (character.controllerKind !== 'network_player' &&
                character.faction !== 'peaceful') ||
            !character.mortal ||
            this.sources.has(id)
        ) {
            return
        }
        const position = finalGravePosition(character.position, navigation)
        if (position === undefined) {
            return
        }
        navigation.terrain.replace(id, graveBounds(position))
        this.register(
            {
                id,
                locationId: character.locationId,
                position,
                buriedName: character.nickname,
            },
            [],
            now,
            FINAL_DEATH_SKELETON_DELAY_MS,
            inheritedMasteryLevel
        )
        const source = this.sources.get(id)
        if (source !== undefined && firstMasteryPath !== undefined) {
            source.firstMasteryPath = firstMasteryPath
        }
    }

    public update(now: number, context: SpawnContext): void {
        this.starvationGraves.place(now, context)
        for (const source of this.sources.values()) {
            const living = this.livingChildren(source, context, now)
            restoreSource(source, now)
            if (source.phase !== 'purified') {
                this.guardians.sync(
                    source.definition,
                    source.children,
                    context.characters
                )
            }
            if (source.phase !== 'active') {
                continue
            }
            if (now < source.nextSpawnAt || now < source.retryAt) {
                continue
            }
            if (living >= GRAVE_MAX_LIVING) {
                source.nextSpawnAt = now + GRAVE_SPAWN_INTERVAL_MS
                continue
            }
            const entry = source.definition
            const navigation = context.navigation(entry.locationId)
            const position = safeSkeletonSpawn(
                entry,
                navigation,
                context,
                source.cityStarvation
            )
            if (position === undefined) {
                source.retryAt = now + 1_000
                continue
            }
            const birth = source.nextBirth++
            const spawn = createSkeleton(
                navigation,
                `_grave_${entry.id}_${String(birth)}`,
                navigation.worldToTile(position),
                'none',
                source.reserveRevival
            )
            // The factory receives the actual location grid and a checked tile.
            spawn.character.locationId = entry.locationId
            if (source.cityStarvation) {
                rememberFamineSource(
                    spawn.character,
                    entry.id,
                    entry.locationId
                )
            }
            source.children.add(spawn.character.id)
            source.nextSpawnAt = now + GRAVE_SPAWN_INTERVAL_MS
            if (birth === 1 && source.firstMasteryPath !== undefined) {
                rememberInheritedPath(spawn.character, source.firstMasteryPath)
            }
            context.add(spawn, birth === 1 ? source.firstMasteryLevel : 0)
            this.guardians.sync(
                source.definition,
                source.children,
                context.characters
            )
        }
    }

    public assignGuardians(
        characters: ReadonlyMap<string, GameCharacter>
    ): void {
        for (const source of this.sources.values()) {
            if (source.phase !== 'purified') {
                this.guardians.sync(
                    source.definition,
                    source.children,
                    characters
                )
            }
        }
    }

    private livingChildren(
        source: GraveSource,
        context: SpawnContext,
        now: number
    ): number {
        let living = 0
        for (const id of source.children) {
            const child = context.characters.get(id)
            if (
                child?.alive === true ||
                (child !== undefined &&
                    (hasPendingCorpseReturn(child) ||
                        (source.reserveRevival && now < child.reviveUntil)))
            ) {
                living++
            } else if (
                child === undefined ||
                (child.respawnAt > 0 && now >= child.respawnAt)
            ) {
                context.remove(id)
                source.children.delete(id)
            }
        }
        return living
    }
}
