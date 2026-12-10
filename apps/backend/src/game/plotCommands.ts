import { type PlotCommand, readPlotBlueprint } from '@my-game-ratata/contracts'

import type { ParseResult } from './messages'

type Input = Record<string, unknown>
function identifier(value: unknown): value is string {
    return typeof value === 'string' && value.length > 0 && value.length <= 100
}
function coordinate(value: unknown): value is number {
    return (
        typeof value === 'number' &&
        Number.isSafeInteger(value) &&
        Math.abs(value) <= 100000
    )
}
function placement(
    data: Input,
    requestId: string,
    type: 'plot_preview' | 'plot_place'
): PlotCommand | undefined {
    const { locationId, x, y, targetId } = data
    const blueprint = readPlotBlueprint(data['blueprint'])
    if (
        blueprint === undefined ||
        !identifier(locationId) ||
        !coordinate(x) ||
        !coordinate(y)
    ) {
        return undefined
    }
    if (targetId !== undefined && !identifier(targetId)) {
        return undefined
    }
    return {
        type,
        locationId,
        x,
        y,
        blueprint,
        requestId,
        ...(targetId === undefined ? {} : { targetId }),
    }
}
function command(data: Input): PlotCommand | undefined {
    const { type, requestId } = data
    if (!identifier(requestId)) {
        return undefined
    }
    if (type === 'plot_preview' || type === 'plot_place') {
        return placement(data, requestId, type)
    }
    if (type === 'plot_answer') {
        const { proposalId, accept } = data
        return identifier(proposalId) && typeof accept === 'boolean'
            ? { type, requestId, proposalId, accept }
            : undefined
    }
    return siteCommand(data, requestId)
}
function siteCommand(data: Input, requestId: string): PlotCommand | undefined {
    const { type, plotId, revision } = data
    if (!identifier(plotId) || !coordinate(revision) || revision < 1) {
        return undefined
    }
    const site = { requestId, plotId, revision }
    if (type === 'plot_revise') {
        const blueprint = readPlotBlueprint(data['blueprint'])
        return blueprint !== undefined
            ? { ...site, type, blueprint }
            : undefined
    }
    switch (type) {
        case 'plot_supply':
        case 'plot_cancel':
        case 'plot_work':
        case 'plot_stop':
        case 'plot_refund':
            return { ...site, type }
        default:
            return undefined
    }
}
export function parsePlotBoundary(data: Input): ParseResult | undefined {
    const type = data['type']
    if (typeof type !== 'string' || !type.startsWith('plot_')) {
        return undefined
    }
    const message = command(data)
    return message !== undefined
        ? { message }
        : { error: 'Invalid plot command' }
}
