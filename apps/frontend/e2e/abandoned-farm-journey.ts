import {
    ABANDONED_FARM_LOCATION_ID,
    ABANDONED_FARM_PLOTS,
    FARM_ACTION_COOLDOWN_MS,
    FARM_RESTORE_ENERGY,
} from '@my-game-ratata/contracts'
import { expect, type Page } from '@playwright/test'

export async function clearWesternPlot(page: Page) {
    const journey = await page.evaluate(() =>
        window.__ratataTest!.travel('west', { timeoutMs: 30_000 })
    )
    expect(journey.status, journey.reason).toBe('arrived')
    expect(journey.locationId).toBe(ABANDONED_FARM_LOCATION_ID)
    const plot = ABANDONED_FARM_PLOTS[0]!
    const approach = await page.evaluate(
        (position) => window.__ratataTest!.navigate(position, { timeoutMs: 25_000, tolerance: 32 }),
        plot.position
    )
    expect(approach.status, approach.reason).toBe('arrived')
    await page.waitForFunction(
        () => window.__ratataTest!.getState().player?.resourceChecks?.farmRestore === 'ready',
        undefined,
        { timeout: 20_000 }
    )
    const restored = await page.evaluate(async (plotId) => {
        const api = window.__ratataTest!
        const adventure = api.getState().snapshot!.adventure!
        const original = adventure.farmPlots.find((candidate) => candidate.id === plotId)
        const actions = api
            .observe()
            .targets.find((target) => target.key === `farm:${plotId}`)?.actions
        const result = await api.act(
            { type: 'farm_action', plotId, action: 'restore' },
            { until: { type: 'notice', after: adventure.noticeId ?? -1 } }
        )
        const snapshot = api.getState().snapshot!
        return {
            original,
            actions,
            result,
            plot: snapshot.adventure!.farmPlots.find((bed) => bed.id === plotId),
            restoredAt: snapshot.serverTime,
        }
    }, plot.id)
    expect(restored.original?.phase).toBe('overgrown')
    expect(restored.actions).toHaveLength(1)
    expect(restored.actions?.[0]).toMatchObject({
        label: `Расчистить грядку · ${FARM_RESTORE_ENERGY} EN`,
        disabled: false,
    })
    expect(restored.result.status, restored.result.reason).toBe('condition_met')
    expect(restored.plot?.phase).toBe('bare')
    await page.waitForFunction(
        (deadline) => window.__ratataTest!.getState().snapshot!.serverTime >= deadline,
        restored.restoredAt + FARM_ACTION_COOLDOWN_MS
    )
    return plot
}
