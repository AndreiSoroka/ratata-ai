import type { CharacterSnapshot, Vector2 } from '@my-game-ratata/contracts'
import { Color, type Engine, Font, Label, type PostUpdateEvent, vec } from 'excalibur'

import { tGame } from '@/shared/lib/i18n'

import { characterOverhead } from './characterPresentationGeometry'
import { EFFECT_BUDGET } from './effectBudget'

type StatusTitle =
    | 'game.canvas.stun'
    | 'game.canvas.feedingHerb'
    | 'game.canvas.feedingCorpse'
    | 'game.canvas.feedingApple'

interface StatusView {
    label: Label
    until: number
    position: Vector2
    title: StatusTitle
    offset: number
}
export class StatusViews {
    private now = 0
    private readonly views = new Map<string, StatusView>()
    private readonly font = new Font({
        size: 8,
        bold: true,
        color: Color.fromHex('#f5ca70'),
        family: 'system-ui',
        shadow: { color: Color.Black, offset: vec(1, 1), blur: 0 },
    })
    public constructor(
        private readonly engine: Engine,
        private readonly characterPosition: (id: string) => Vector2 | undefined = () => undefined
    ) {
        engine.on('postupdate', this.update)
    }
    public sync(characters: CharacterSnapshot[]): void {
        const active = new Set<string>()
        for (const character of characters) {
            const status = visibleStatus(character)
            if (!status) continue
            const { title, msLeft, offset } = status
            active.add(character.id)
            let view = this.views.get(character.id)
            if (!view && this.views.size < EFFECT_BUDGET.status) {
                const label = new Label({ font: this.font, text: '' })
                label.graphics.anchor = vec(0.5, 1)
                view = { label, until: 0, position: character.position, title, offset }
                this.views.set(character.id, view)
                this.engine.add(label)
            }
            if (view) {
                view.until = this.now + msLeft
                view.position = character.position
                view.title = title
                view.offset = offset
                view.label.text = statusText(title, msLeft)
            }
        }
        for (const [id, view] of this.views)
            if (!active.has(id)) {
                view.label.kill()
                this.views.delete(id)
            }
        this.reposition()
    }
    public reposition(): void {
        for (const [id, view] of this.views) {
            const position = this.characterPosition(id) ?? view.position
            view.label.pos = vec(position.x, position.y - view.offset)
            view.label.z = position.y + 31
        }
    }
    public clear(): void {
        for (const view of this.views.values()) view.label.kill()
        this.views.clear()
    }
    public dispose(): void {
        this.clear()
        this.engine.off('postupdate', this.update)
    }
    private readonly update = (event: PostUpdateEvent<Engine>): void => {
        this.now += Math.max(0, event.elapsed)
        for (const [id, view] of this.views) {
            const left = Math.max(0, view.until - this.now)
            if (left === 0) {
                view.label.kill()
                this.views.delete(id)
            } else view.label.text = statusText(view.title, left)
        }
    }
}

function visibleStatus(character: CharacterSnapshot):
    | {
          title: StatusTitle
          msLeft: number
          offset: number
      }
    | undefined {
    if (!character.alive) return undefined
    const stun = character.cooldowns.stunMsLeft
    if (stun > 0) return { title: 'game.canvas.stun', msLeft: stun, offset: 53 }
    const meal = character.feeding
    if (!meal || meal.msLeft <= 0) return undefined
    return {
        title:
            meal.kind === 'corpse'
                ? 'game.canvas.feedingCorpse'
                : meal.kind === 'apple'
                  ? 'game.canvas.feedingApple'
                  : 'game.canvas.feedingHerb',
        msLeft: meal.msLeft,
        offset: characterOverhead(character.visualId).label + 8,
    }
}

function statusText(title: StatusTitle, msLeft: number): string {
    return `${tGame(title)} ${(msLeft / 1000).toFixed(1)}`
}
