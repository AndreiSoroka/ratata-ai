import { CARTOGRAPHY_STARS as stars } from '@my-game-ratata/contracts'

import type { FieldAction, FinishedSheet } from './cartographySurvey'
import type { GameCharacter } from './character'
interface CartographyPractice {
    area: Set<string>
    room: Set<string>
    copy: Set<string>
    viewpoints: Set<string>
}

const practices = new WeakMap<GameCharacter, CartographyPractice>()

export function recordDrawing(
    actor: GameCharacter,
    message: FieldAction,
    result: FinishedSheet
): void {
    const practice = practiceFor(actor)
    if (message.action === 'survey') {
        practice.viewpoints.add(message.pointId)
    }
    const discovery = result.discovery
    if (discovery?.kind === 'room') {
        recordPractice(actor, 'room', discovery.id)
    }
    if (
        discovery?.kind === 'area' &&
        (result.map.surveys[discovery.id] ?? []).filter((id) =>
            practice.viewpoints.has(id)
        ).length >= requiredViews(actor)
    ) {
        recordPractice(actor, 'area', discovery.id)
    }
}
function practiceFor(actor: GameCharacter): CartographyPractice {
    const practice = practices.get(actor) ?? {
        area: new Set(),
        room: new Set(),
        copy: new Set(),
        viewpoints: new Set(),
    }
    practices.set(actor, practice)
    return practice
}

export function recordPractice(
    actor: GameCharacter,
    kind: 'area' | 'room' | 'copy',
    id: string
): void {
    const practice = practiceFor(actor)
    practice[kind].add(id)
    const opened = actor.progression.constellations.opened
    if (practice.area.size >= 2) {
        opened.add(stars.fast)
    }
    if (practice.area.size >= 5) {
        opened.add(stars.eye)
    }
    if (practice.area.size >= 10) {
        opened.add(stars.master)
    }
    if (practice.area.size >= 3 || practice.room.size >= 6) {
        opened.add(stars.copy)
    }
    if (practice.copy.size >= 5) {
        opened.add(stars.merge)
    }
    if (practice.room.size >= 1) {
        opened.add(stars.dungeon)
    }
    if (practice.room.size >= 10) {
        opened.add(stars.sketch)
    }
    if (practice.room.size >= 25) {
        opened.add(stars.ink)
    }
}

export function knowsCartography(actor: GameCharacter, star: string): boolean {
    return actor.progression.constellations.opened.has(star)
}

export function requiredViews(actor: GameCharacter): number {
    return knowsCartography(actor, stars.eye) ? 2 : 3
}
