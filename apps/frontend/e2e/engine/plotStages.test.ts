import { writeFile } from 'node:fs/promises'

import { expect, test } from '@playwright/test'

import type {} from './harness'

test('installs only the built tiles and hides finished furniture under the roof', async ({
    page,
}, info) => {
    await page.goto('/e2e/engine/')
    await page.getByRole('button', { name: 'Enable engine audio' }).click()
    const result = await page.evaluate(() => window.engineHarness.plotStages())
    expect(result).toMatchObject({ webgl2: true, lost: false, lostEvents: 0, preserve: false })
    const { frames } = result
    for (const { name, imageUrl } of frames) {
        const path = info.outputPath(name + '.png')
        await writeFile(path, Buffer.from(imageUrl.split(',')[1]!, 'base64'))
        await info.attach(name, { path, contentType: 'image/png' })
    }
    const [marked, base, floor, walls, covered, furnished, inside] = frames
    expect(base!.wall).not.toBe(marked!.wall)
    expect(base!.bench).toBe(marked!.bench)
    expect(floor!.bench).not.toBe(base!.bench)
    expect(floor!.wall).toBe(base!.wall)
    expect(walls!.wall).not.toBe(floor!.wall)
    expect(walls!.covered).toBeUndefined()
    expect(covered!.covered).toBe(true)
    expect(covered!.bench).not.toBe(walls!.bench)
    expect(furnished!.bench).toBe(covered!.bench)
    expect(inside!.covered).toBe(false)
    expect(inside!.bench).not.toBe(walls!.bench)
    expect(inside!.partition).not.toBe(walls!.partition)
    expect(inside!.wall).toBe(walls!.wall)
})
