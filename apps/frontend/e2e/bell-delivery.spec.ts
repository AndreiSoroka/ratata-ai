import process from 'node:process'

import { expect, test } from '@playwright/test'

import { exerciseDebugShops } from './debug-world-merchant'
import { joinSocial } from './social-helpers'

// Use the browser provider on the compact shop map. The --debug backend stays offline.
if (process.env['E2E_BELL_DELIVERY'] === '1') {
    test('buys six hearts, hands in a guild hunt and the Bell order, then reopens trade', async ({
        page,
    }) => {
        test.setTimeout(180_000)
        await joinSocial(page, 'bell-shopper')
        await exerciseDebugShops(page, 'fixture')
        expect(
            await page.evaluate(
                () => window.__ratataTest!.getState().snapshot?.adventure?.cityState?.bellState
            )
        ).toBe('active')
    })
}
