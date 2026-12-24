import type { Vector2 } from '@my-game-ratata/contracts'

import type { GameCharacter } from './character'
import { insideTravelEdges } from './characterSpacing'
import { findActorPath } from './doorNavigation'
import { distance } from './math'
import type { NavigationService } from './navigation'
import { wildlifeBehavior as rules } from './wildlifeBehavior'

/** Search terrain, never the positions of unseen prey. */
export class WildlifeRoaming {
    private nextPlan = 0
    private searching = false
    public constructor(private seed: number) {}

    public advance(
        actor: GameCharacter,
        navigation: NavigationService,
        now: number,
        searching: boolean
    ): void {
        if (searching !== this.searching) {
            this.searching = searching
            this.nextPlan = now
            actor.clearPath()
        }
        if (now < this.nextPlan || actor.hasPath()) {
            return
        }
        const { tileWidth } = navigation.grid
        const radius = tileWidth * this.radius(actor)
        const home = actor.spawnPosition
        const path =
            distance(home, actor.position) > radius
                ? findActorPath(navigation, actor, home)
                : this.roam(actor, navigation, radius)
        actor.setPath(path)
        this.nextPlan = now + (searching ? rules.searchMs : rules.wanderMs)
    }

    private radius(actor: GameCharacter) {
        if (actor.archetype === 'hare') {
            return rules.harePatrolTiles
        }
        return this.searching ? rules.huntTiles : rules.wolfPatrolTiles
    }

    private roam(
        actor: GameCharacter,
        navigation: NavigationService,
        radius: number
    ): Vector2[] {
        const home = actor.spawnPosition
        // Hungry wolves check successive clearings around home, with bounded local paths.
        if (this.searching && actor.archetype === 'wolf') {
            for (let attempt = 0; attempt < 6; attempt++) {
                const angle = this.random() * Math.PI * 2
                const range = (0.25 + 0.75 * this.random()) * radius
                const point = navigation.tileToWorld(
                    navigation.worldToTile({
                        x: home.x + Math.cos(angle) * range,
                        y: home.y + Math.sin(angle) * range,
                    })
                )
                if (
                    !insideTravelEdges(point, navigation) ||
                    navigation.surfaceAt(point) !== 'grass' ||
                    navigation.isSolidTile(navigation.worldToTile(point))
                ) {
                    continue
                }
                const path = findActorPath(
                    navigation,
                    actor,
                    point,
                    actor.position,
                    (tile) =>
                        distance(navigation.tileToWorld(tile), home) <= radius
                )
                if (path.length > 0) {
                    return path
                }
            }
        }
        const neighbors = navigation
            .walkableNeighbors(navigation.worldToTile(actor.position))
            .map((tile) => navigation.tileToWorld(tile))
            .filter(
                (point) =>
                    insideTravelEdges(point, navigation) &&
                    distance(home, point) <= radius
            )
        const grass = neighbors.filter(
            (point) => navigation.surfaceAt(point) === 'grass'
        )
        const choices = grass.length > 0 ? grass : neighbors
        const point = choices[Math.floor(this.random() * choices.length)]
        return point === undefined ? [] : [point]
    }

    private random(): number {
        this.seed = (Math.imul(this.seed, 1_664_525) + 1_013_904_223) >>> 0
        return this.seed / 4_294_967_296
    }
}
