import type { AdventureSnapshot } from './adventure'
import type { CartographySnapshot } from './cartography'
import type { ChestContainerSnapshot } from './chests'
import type { WorldObjectBounds } from './environment'
import type { WorldGraveSnapshot } from './graves'
import type {
    CharacterSnapshot,
    Vector2,
    WorldChestSnapshot,
    WorldItemSnapshot,
} from './index'
import type { MagicEffectSnapshot, PortalEndpointSnapshot } from './magic'
import type { StopCorrectionReceipt } from './movement'
import type { PartySnapshot } from './party'
import type { AutomationSnapshot } from './scenarios'
import type { SocialSnapshot } from './social'
import type { ViewportBounds } from './viewport'
import type { WorldLocation } from './world'

export interface HeardFootstepSnapshot {
    id: number
    position: Vector2
    expiresAt: number
}

/** Audio-only authorized sources; clients must not render or select these actors. */
export type FootstepSourceSnapshot = Pick<
    CharacterSnapshot,
    'id' | 'alive' | 'position' | 'velocity' | 'archetype' | 'movement'
>

export interface DungeonRevealCell {
    index: number
    floorGid: number
    wallGid: number
    surfaceGid: number
    solid: boolean
}

export interface DungeonRevealSnapshot {
    id: string
    cells: DungeonRevealCell[]
}

/** Local audio eligibility on the selected door's floor. */
export interface DungeonDoorCrySnapshot {
    trigger?: { doorId: string; approach: WorldObjectBounds }
}

export interface ProfessionActionSnapshot {
    kind: 'building' | 'sowing' | 'chopping' | 'mining' | 'cartography'
    startedAt: number
    completesAt: number
}

export interface WorldSnapshot {
    plots?: Array<import('./construction').PlotSnapshot>
    construction?: import('./construction').ConstructionSnapshot
    /** Resolved simulation interval in milliseconds; zero disables motion continuation. */
    stepMs?: number
    /** Owner-only result. The same snapshot contains the resolved character position. */
    stopCorrection?: StopCorrectionReceipt
    /** Latest tracked action processed on this socket, including actions rejected by game rules. */
    actionReceiptId?: string
    /** Expanded server interest bounds. Missing spatial entries outside these are omitted, not removed. */
    viewBounds?: ViewportBounds
    footstepSources?: FootstepSourceSnapshot[]
    serverEpoch?: string
    social?: SocialSnapshot
    automation?: AutomationSnapshot
    graves?: WorldGraveSnapshot[]
    magicEffects?: MagicEffectSnapshot[]
    heardFootsteps?: HeardFootstepSnapshot[]
    portals?: PortalEndpointSnapshot[]
    /** Permanent openings on this floor, in the order they were revealed. */
    dungeonReveals?: DungeonRevealSnapshot[]
    /** The local player hears a dungeon draft. No source coordinates. */
    dungeonDraft?: boolean
    /** Relative volume in (0, 1], projected only to the local listener. */
    dungeonDraftLevel?: number
    dungeonRubble?: true
    dungeonDoorCry?: DungeonDoorCrySnapshot
    chest?: ChestContainerSnapshot | null
    party?: PartySnapshot
    location?: WorldLocation
    adventure?: AdventureSnapshot
    /** The local character's current timed field work. */
    professionAction?: ProfessionActionSnapshot
    cartography?: CartographySnapshot
    chests: WorldChestSnapshot[]
    characters: CharacterSnapshot[]
    items: WorldItemSnapshot[]
    /** Wall-clock reference for item expiration, including time spent paused. */
    realTime?: number
    serverTime: number
    tick: number
}

export interface MapSummary {
    asset: { url: string; revision: string }
    height: number
    id: string
    solidLayerNames: string[]
    tileHeight: number
    tileWidth: number
    width: number
    worldHeight: number
    worldWidth: number
}
