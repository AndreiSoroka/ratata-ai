import type { MarketRow, MarketSnapshot } from '@my-game-ratata/contracts'

import { packResourceChecks } from './npcPromptResources'
import type { NpcAiTarget } from './observationTypes'
import type { NpcAiContext } from './types'

export const NPC_CLI_INPUT_LIMIT = 64 * 1024
export const NPC_DIALOGUE_CONTEXT_TARGET = 24 * 1024
export type NpcPromptContext = ReturnType<typeof packObservationTables>

/** The CLI sees a bounded projection; the mind and the context used by validators stay intact. */
export function projectNpcPromptContext(input: NpcAiContext): NpcPromptContext {
    const context = structuredClone(input)
    const { conversation } = context
    if (conversation !== undefined) {
        const included = new Set(
            context.events.flatMap((event) =>
                event.kind === 'message'
                    ? [event.id, event.id.replace(/^say:/, 'speech:')]
                    : []
            )
        )
        conversation.recent = conversation.recent
            .filter(({ id }) => !included.has(id))
            .slice(-6)
        for (const { id } of conversation.recent) {
            included.add(id)
        }
        conversation.relevant = conversation.relevant
            .filter(({ id }) => {
                if (included.has(id)) {
                    return false
                }
                included.add(id)
                return true
            })
            .slice(0, 4)
    }
    const packed = packObservationTables(context)
    const overTarget = () =>
        Buffer.byteLength(JSON.stringify(packed)) > NPC_DIALOGUE_CONTEXT_TARGET
    if (!overTarget()) {
        return packed
    }
    const targets = packed.observation.targets
    const candidateTargets = optionalTargetKeys(context, targets)
    // Keep named and currently relevant targets; trim unrelated distractions farthest first.
    while (candidateTargets.length > 0 && overTarget()) {
        const key = candidateTargets.pop()
        const index = targets.findIndex((target) => target.key === key)
        if (index >= 0) {
            targets.splice(index, 1)
        }
    }
    trimSupplementaryContext(context, overTarget)
    return packed
}

const marketColumns = [
    'itemId',
    'label',
    'stock',
    'target',
    'capacity',
    'basePrice',
    'fixedPrice',
    'lotSize',
    'consumptionPer10Minutes',
    'buyPrice',
    'sellPrice',
    'deliveredLast10Minutes',
    'consumedLast10Minutes',
    'spoiledLast10Minutes',
] as const satisfies ReadonlyArray<keyof MarketRow>

function packObservationTables(context: NpcAiContext) {
    const { city, knownPlaces, market, targets, ...observation } =
        context.observation
    const navigationRows = targets.flatMap(packNavigationTarget)
    const navigationKeys = new Set(navigationRows.map(({ key }) => key))
    const { resourceChecks, ...self } = observation.self
    // Building routes omit the local map ID. Landmarks already use the full place key.
    const names = new Map(knownPlaces?.map(({ key, name }) => [key, name]))
    const namedRoutes = navigationRows.every(({ key, kind, id, name }) => {
        const place = `${kind}:${observation.locationId}:${id}`
        return (
            (key === `${kind}:${id}` || key === place) &&
            names.get(place) === name
        )
    })
    const keyedPlaces = knownPlaces?.every(({ key, kind, locationId }) =>
        kind === 'location'
            ? key === `location:${locationId}`
            : key.startsWith(`${kind}:${locationId}:`)
    )
    return {
        ...context,
        observation: {
            ...observation,
            self: {
                ...self,
                resourceChecks: packResourceChecks(resourceChecks),
            },
            targets: targets.filter(({ key }) => !navigationKeys.has(key)),
            ...(navigationRows.length === 0
                ? {}
                : {
                      navigationTargets: packRows(navigationRows, [
                          'key',
                          ...(namedRoutes
                              ? []
                              : (['kind', 'id', 'name'] as const)),
                          'position',
                          'entered',
                          'direction',
                          'destinationLocationId',
                          'waypoints',
                          'canGuide',
                      ]),
                  }),
            ...(knownPlaces === undefined
                ? {}
                : {
                      knownPlaces: packRows(knownPlaces, [
                          'key',
                          'name',
                          ...(keyedPlaces === true
                              ? []
                              : (['kind', 'locationId'] as const)),
                          'direction',
                      ]),
                  }),
            ...(market === undefined ? {} : { market: packMarket(market) }),
            ...(city === undefined ? {} : { city: packCity(city) }),
        },
    }
}

function packNavigationTarget(target: NpcAiTarget) {
    if (
        (target.kind !== 'building' && target.kind !== 'landmark') ||
        target.commands.some(
            (command) =>
                command.type !== 'move_to' &&
                !(command.type === 'guide' && command.targetKey === target.key)
        )
    ) {
        return []
    }
    const { key, kind, id, name, position, details, commands } = target
    return [
        {
            key,
            kind,
            id,
            name,
            position: [position.x, position.y],
            entered: details['entered'],
            direction: details['direction'],
            destinationLocationId: details['destinationLocationId'],
            waypoints: commands.flatMap((command) =>
                command.type === 'move_to'
                    ? [[command.target.x, command.target.y]]
                    : []
            ),
            canGuide: commands.some((command) => command.type === 'guide'),
        },
    ]
}

function packCity(city: NonNullable<NpcAiContext['observation']['city']>) {
    const { market, residentHomes, ...cityDetails } = city
    return {
        ...cityDetails,
        ...(market === undefined ? {} : { market: packMarket(market) }),
        ...(residentHomes === undefined
            ? {}
            : {
                  residentHomes: packRows(
                      residentHomes.map(({ position, ...home }) => ({
                          ...home,
                          position: [position.x, position.y],
                      })),
                      ['id', 'name', 'position']
                  ),
              }),
    }
}

function packMarket({ rows, ...market }: MarketSnapshot) {
    const zeros = marketColumns.filter(
        (column) =>
            column.endsWith('Last10Minutes') &&
            rows.every((row) => row[column] === 0)
    )
    return {
        ...market,
        defaults:
            zeros.length === 0
                ? undefined
                : Object.fromEntries(zeros.map((column) => [column, 0])),
        ...packRows(
            rows,
            marketColumns.filter((column) => !zeros.includes(column))
        ),
    }
}

function packRows<Row extends object>(
    rows: readonly Row[],
    columns: ReadonlyArray<keyof Row>
) {
    return {
        columns,
        rows: rows.map((row) => columns.map((column) => row[column] ?? null)),
    }
}

function trimSupplementaryContext(
    { conversation, knowledge, informationResults }: NpcAiContext,
    overTarget: () => boolean
): void {
    if (conversation !== undefined) {
        trim(conversation.relevant, overTarget)
    }
    if (knowledge !== undefined) {
        trim(knowledge.memories, overTarget)
    }
    if (conversation !== undefined) {
        trim(conversation.recent, overTarget, { oldest: true, minimum: 2 })
    }
    if (informationResults?.messages !== undefined) {
        const originalCount = informationResults.messages.length
        trim(informationResults.messages, overTarget, {
            oldest: true,
            minimum: 2,
        })
        if (informationResults.messages.length < originalCount) {
            informationResults.hasMore = true
        }
    }
    // Keep the most relevant retrieved passage whole.
    if (knowledge !== undefined) {
        trim(knowledge.entries, overTarget, { minimum: 1 })
    }
}

function trim(
    items: unknown[],
    overTarget: () => boolean,
    { minimum = 0, oldest = false }: { minimum?: number; oldest?: boolean } = {}
): void {
    while (items.length > minimum && overTarget()) {
        if (oldest) {
            items.shift()
        } else {
            items.pop()
        }
    }
}

function optionalTargetKeys(
    context: NpcAiContext,
    targets: readonly NpcAiTarget[]
): string[] {
    const references = targetReferences(context)
    const topics =
        [
            context.task?.request ?? '',
            ...(context.conversation?.recent
                .slice(-2)
                .map(({ text }) => text) ?? []),
            ...context.events.flatMap((event) =>
                event.kind === 'message' ? [event.text] : []
            ),
        ]
            .join(' ')
            .toLocaleLowerCase()
            .match(/[\p{L}\p{N}]{3,}/gu) ?? []
    return targets
        .filter(
            (target) =>
                target.kind !== 'building' &&
                target.kind !== 'landmark' &&
                !references.includes(JSON.stringify(target.id)) &&
                !references.includes(JSON.stringify(target.key)) &&
                !matchesTopic(target, topics)
        )
        .sort((a, b) => a.distance - b.distance)
        .map(({ key }) => key)
}

function matchesTopic(target: NpcAiTarget, topics: readonly string[]): boolean {
    const name = target.name.toLocaleLowerCase()
    return topics.some((part) => name.includes(part))
}

function targetReferences(context: NpcAiContext): string {
    return JSON.stringify([
        context.events,
        context.task,
        context.replyCorrection,
        context.facts,
        context.observation.dialogue,
        context.observation.social,
        context.observation.contracts,
        context.commandCapabilities?.travel,
        context.commandCapabilities?.followInitiative,
        context.temperament?.knownIncidents,
        context.socialOpportunity,
    ])
}
