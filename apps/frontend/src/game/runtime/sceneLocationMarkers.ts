import type { CharacterSnapshot, Vector2, WorldSnapshot } from '@my-game-ratata/contracts'
import type { Engine } from 'excalibur'

import { CartographySurveyViews } from './cartographySurveyViews'
import { RouteWaypointViews } from './routeWaypointViews'

export class SceneLocationMarkers {
    private readonly waypoints: RouteWaypointViews
    private readonly surveys: CartographySurveyViews

    public constructor(engine: Engine) {
        this.waypoints = new RouteWaypointViews(engine)
        this.surveys = new CartographySurveyViews(engine)
    }

    public update(
        snapshot: WorldSnapshot,
        player: CharacterSnapshot | undefined,
        visible: (position: Vector2) => boolean
    ): void {
        this.waypoints.updateSnapshot(snapshot, player, visible)
        this.surveys.sync(snapshot, player, visible)
    }

    public clearWaypoints(): void {
        this.waypoints.clear()
    }

    public clear(): void {
        this.waypoints.clear()
        this.surveys.clear()
    }

    public dispose(): void {
        this.waypoints.dispose()
        this.surveys.clear()
    }
}
