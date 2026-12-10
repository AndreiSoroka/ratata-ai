import type {
    AdventureResourceNode,
    CharacterAutoAction,
    CharacterControlSnapshot,
    CharacterSnapshot,
    ItemId,
    ProfessionActionSnapshot,
    Vector2,
    WorldSnapshot,
} from '@my-game-ratata/contracts'
import {
    Actor,
    type Canvas,
    type Engine,
    type GraphicsGroup,
    type ImageSource,
    vec,
} from 'excalibur'

import { hotbarGlyphs } from '@/entities/quick-actions'

import { characterOverhead } from './characterPresentationGeometry'
import { WorkBadgeGraphics, type WorkBadgeIcon, workProgress } from './workBadgeGraphics'

const gatherGlyph = hotbarGlyphs.pommel_strike
const controlGlyphs: Partial<Record<CharacterControlSnapshot['mode'], string>> = {
    attack: '⚔',
    follow: '➤',
    route: hotbarGlyphs.lunge,
}

function actionIcon(
    player: CharacterSnapshot,
    nodes: readonly AdventureResourceNode[]
): WorkBadgeIcon | undefined {
    const control = player.control
    if (!control) return undefined
    const glyph = controlGlyphs[control.mode]
    if (glyph) return { glyph }
    const action = control.action
    switch (action?.kind) {
        case 'attack':
            return action.once ? undefined : { glyph: '⚔' }
        case 'ability':
            return { glyph: hotbarGlyphs[action.abilityId] }
        case 'prayer':
            return { glyph: hotbarGlyphs[action.abilityId ?? 'pray'] }
        case 'plant_tree':
            return { itemId: 'sapling' }
        case 'gather':
            return gatheringIcon(action, nodes)
        default:
            return undefined
    }
}

function gatheringIcon(
    action: Extract<CharacterAutoAction, { kind: 'gather' }>,
    nodes: readonly AdventureResourceNode[]
): WorkBadgeIcon {
    const kind = nodes.find(({ id }) => id === action.nodeId)?.kind
    if (kind === 'wood' || (action.operation !== undefined && action.operation !== 'harvest'))
        return { itemId: 'axe' }
    if (kind === 'stone' || kind === 'iron_ore') return { itemId: 'pickaxe' }
    if (kind === 'brushwood') return { itemId: 'brushwood' }
    return { glyph: gatherGlyph }
}

/** One scene-owned indicator, bound only to the locally controlled character. */
export class AutoActionView {
    private readonly graphics: WorkBadgeGraphics
    private actor: Actor | undefined
    private player: CharacterSnapshot | undefined
    private graphic: Canvas | GraphicsGroup | undefined

    public constructor(
        private readonly engine: Engine,
        itemImages: ReadonlyMap<ItemId, ImageSource>,
        private readonly characterPosition: (id: string) => Vector2 | undefined
    ) {
        this.graphics = new WorkBadgeGraphics(itemImages)
    }

    public sync(
        player: CharacterSnapshot | undefined,
        nodes: readonly AdventureResourceNode[],
        { professionAction, serverTime }: Pick<WorldSnapshot, 'professionAction' | 'serverTime'> = {
            serverTime: 0,
        }
    ): void {
        if (!player?.connected || !player.alive || player.tags.includes('offline')) {
            this.clear()
            return
        }
        const work = currentWork(professionAction, serverTime)
        const icon = work ? { itemId: workIcons[work.kind] } : actionIcon(player, nodes)
        if (!icon) {
            this.clear()
            return
        }
        if (!this.actor) {
            this.actor = new Actor({ anchor: vec(0.5, 1) })
            this.engine.add(this.actor)
        }
        this.player = player
        const progress = work && workProgress(work.startedAt, work.completesAt, serverTime)
        const graphic = this.graphics.get(icon, progress)
        if (graphic !== this.graphic) {
            this.actor.graphics.use(graphic)
            this.graphic = graphic
        }
        this.actor.graphics.isVisible = true
        this.reposition()
    }

    public reposition(): void {
        if (!this.actor || !this.player) return
        const position = this.characterPosition(this.player.id) ?? this.player.position
        this.actor.pos = vec(position.x, position.y - characterOverhead(this.player.visualId).top)
        this.actor.z = position.y + 33
    }

    public clear(): void {
        this.player = undefined
        if (this.actor) this.actor.graphics.isVisible = false
    }

    public dispose(): void {
        this.clear()
        this.actor?.kill()
        this.actor = undefined
        this.graphic = undefined
    }
}

function currentWork(
    work: ProfessionActionSnapshot | undefined,
    serverTime: number
): ProfessionActionSnapshot | undefined {
    return work && serverTime < work.completesAt ? work : undefined
}

const workIcons: Record<ProfessionActionSnapshot['kind'], ItemId> = {
    sowing: 'grain',
    chopping: 'axe',
    mining: 'pickaxe',
    cartography: 'quill',
    building: 'wood',
}
