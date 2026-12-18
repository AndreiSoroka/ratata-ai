import { type CharacterSnapshot, MOVEMENT_RULES, type Vector2 } from '@my-game-ratata/contracts'

/** One jump per stride. Observe the drawn feet, never a packet's future destination. */
export class SlimeJump {
    private x = 0
    private y = 0
    private distance = 0
    private ready = false
    private revision: number | undefined

    public phase(snapshot: CharacterSnapshot, position: Vector2): number {
        const step = Math.hypot(position.x - this.x, position.y - this.y)
        this.x = position.x
        this.y = position.y
        const revision = snapshot.movement?.positionDiscontinuity
        const stride = MOVEMENT_RULES.stepDistance
        const continuous = this.ready && this.revision === revision && step < stride
        this.revision = revision
        this.ready = snapshot.alive && !snapshot.movement?.dashing
        this.distance =
            continuous && this.ready && snapshot.animation.action === 'walk'
                ? (this.distance + step) % stride
                : 0
        return this.distance / stride
    }
}
