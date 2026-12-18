import type { HealthSnapshot } from '@my-game-ratata/contracts'

export interface TargetStatusData {
    key: string
    name: string
    source: 'manual' | 'attack'
    health?: HealthSnapshot
    rescue?: { seconds?: number; hint?: string }
}
