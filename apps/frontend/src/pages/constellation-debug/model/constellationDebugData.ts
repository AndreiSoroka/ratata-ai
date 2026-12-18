import {
    type ConstellationId,
    type ConstellationNodeSnapshot,
    type ConstellationSnapshot,
    DISCLOSED_AUTHORED_TEXT_KEY,
    type HeroClass,
    type LocalizedMessage,
} from '@my-game-ratata/contracts'

import { tLocalized } from '@/shared/lib/i18n'

import {
    constellationEnglishText,
    constellationPaths,
    type EffectRow,
    fullConstellationCatalog,
    generateConstellationLayout,
    observedConstellationCardEffectRows,
    resolveConstellationCardEffectRows,
} from '../api/constellationRules'

interface ConstellationDebugOptions {
    heroClass: HeroClass
    seed: string
}

const startingPaths: Record<HeroClass, ConstellationId> = {
    vanguard: 'blade',
    arcanist: 'magic',
    cleric: 'prayer',
    ranger: 'arrow',
}

function disclosedDebugText(text: string): LocalizedMessage {
    return { key: DISCLOSED_AUTHORED_TEXT_KEY, params: { text } }
}

export function debugStarName(id: string, fallback = id): string {
    const english = constellationEnglishText[id]?.[0]
    return tLocalized(english === undefined ? undefined : disclosedDebugText(english), fallback)
}

export function debugStarDescription(id: string, fallback: string): string {
    const english = constellationEnglishText[id]?.[1]
    return tLocalized(english === undefined ? undefined : disclosedDebugText(english), fallback)
}

function debugEffectPreview(rows: readonly EffectRow[] = []) {
    return {
        effects: rows.map(([russian]) => russian),
        effectMessages: rows.map(([russian, english]) =>
            russian === english ? null : disclosedDebugText(english)
        ),
    }
}

export function debugCardForBuild(
    node: ConstellationNodeSnapshot,
    learned: ReadonlySet<string>,
    characterKnowledge: boolean
): ConstellationNodeSnapshot {
    const rows = characterKnowledge
        ? observedConstellationCardEffectRows(node.id, learned)
        : resolveConstellationCardEffectRows(node.id, learned)
    return { ...node, ...debugEffectPreview(rows) }
}

/** Standalone debug preview: no character identity, learned state, socket or gameplay randomness. */
export function buildConstellationDebugSnapshot({
    heroClass,
    seed,
}: ConstellationDebugOptions): ConstellationSnapshot {
    const realized = generateConstellationLayout(
        fullConstellationCatalog,
        seed,
        startingPaths[heroClass]
    )
    const nodes: ConstellationNodeSnapshot[] = fullConstellationCatalog.map((node) => {
        const position = realized.positions[node.id]
        if (position === undefined) {
            throw new Error(`Debug sky is missing a constellation node: ${node.id}`)
        }
        const english = constellationEnglishText[node.id]
        return {
            id: node.id,
            constellationId: node.constellationId,
            ...position,
            kind: node.kind,
            unlocked: true,
            ...(node.stealthProfile ? { stealthProfile: node.stealthProfile } : {}),
            name: node.name,
            description: node.description,
            ...(english === undefined
                ? {}
                : {
                      nameMessage: disclosedDebugText(english[0]),
                      descriptionMessage: disclosedDebugText(english[1]),
                  }),
            effectType: node.effectType,
            ...((node.results?.length ?? 0) + (node.effects?.length ?? 0) === 0
                ? {}
                : { effects: [...(node.results ?? []), ...(node.effects ?? [])] }),
            parents: [...node.parents],
        }
    })
    return {
        version: 1,
        layout: structuredClone(realized.layout),
        paths: constellationPaths.map((path) => ({ ...path, unlocked: true })),
        nodes,
        edges: nodes.flatMap((node) =>
            node.parents.map((from) => {
                const via = realized.edgeWaypoints[`${from}>${node.id}`]
                return {
                    from,
                    to: node.id,
                    ...(via === undefined ? {} : { via: via.map((point) => ({ ...point })) }),
                    ...(realized.crossLinks.includes(`${from}>${node.id}`)
                        ? { crossLink: true }
                        : {}),
                }
            })
        ),
    }
}
