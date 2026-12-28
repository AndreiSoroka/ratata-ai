import type { ClientMessage, HeroClass } from '@my-game-ratata/contracts'
import { expect, type Page } from '@playwright/test'

import { joinSocial } from './social-helpers'

export async function joinMobile(page: Page, name: string, heroClass?: HeroClass) {
    const sent: ClientMessage[] = []
    page.on('websocket', (socket) => {
        if (new URL(socket.url()).pathname !== '/ws') return
        socket.on('framesent', ({ payload }) => {
            if (typeof payload !== 'string') return
            const command = JSON.parse(payload) as ClientMessage
            if (command.type !== 'join') sent.push(command)
        })
    })
    await joinSocial(page, name, heroClass)
    // The test-only panel occupies the same corner as the stick.
    await page.addStyleTag({ content: '.test-panel { display: none !important }' })
    await expect(page.locator('.touch-stick')).toBeVisible()
    return sent
}

export async function actWhileSteering(
    page: Page,
    sent: ClientMessage[],
    x: number,
    act: (touch: Awaited<ReturnType<typeof stickGesture>>) => Promise<unknown>
) {
    const touch = await stickGesture(page)
    await touch.start()
    await touch.drag(x, 0)
    await page.waitForFunction(
        (direction) => window.__ratataTest!.getState().player!.velocity.x * direction > 0,
        x
    )
    const before = sent.length
    await act(touch)
    await expect.poll(() => axes(sent.slice(before)).at(-1), { intervals: [20] }).toEqual([x, 0])
    await page.waitForFunction(
        (direction) => {
            const player = window.__ratataTest!.getState().player!
            return player.control?.mode === 'none' && player.velocity.x * direction > 0
        },
        x,
        { timeout: 5000 }
    )
    await touch.end()
    await expectStopped(page)
    const inputs = [
        'attack',
        'use_ability',
        'cancel_magic',
        'auto_action',
        'move_input',
        'move_to',
        'cancel_control',
        'release_input',
    ]
    return sent.slice(before).filter(({ type }) => inputs.includes(type))
}

export function axes(sent: ClientMessage[]) {
    return sent
        .filter((command) => command.type === 'move_input')
        .map(({ axis }) => [axis.x, axis.y])
}

export async function expectStopped(page: Page) {
    const tick = await page.evaluate(() => window.__ratataTest!.getState().snapshot!.tick)
    await page.waitForFunction((after) => {
        const { player, snapshot } = window.__ratataTest!.getState()
        return (
            snapshot!.tick > after + 2 &&
            player!.velocity.x === 0 &&
            player!.velocity.y === 0 &&
            player!.path.length === 0
        )
    }, tick)
}

export async function stickGesture(page: Page) {
    const client = await page.context().newCDPSession(page)
    async function center(selector: string, id: number) {
        const box = await page.locator(selector).boundingBox()
        if (!box) throw new Error(`Missing ${selector}`)
        return { id, x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const origin = await center('.touch-stick', 1)
    let thumb = origin
    const dispatch = (
        type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
        ...touchPoints: (typeof origin)[]
    ) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
    return {
        start() {
            thumb = origin
            return dispatch('touchStart', thumb)
        },
        async startWithButton(selector: string) {
            const button = await center(selector, 2)
            await dispatch('touchStart', button)
            thumb = origin
            await dispatch('touchStart', button, thumb)
            await dispatch('touchEnd', button)
        },
        drag(x: number, y: number) {
            thumb = { id: origin.id, x: origin.x + 36 * x, y: origin.y + 36 * y }
            return dispatch('touchMove', thumb)
        },
        press: async (selector: string) => dispatch('touchStart', thumb, await center(selector, 2)),
        async tap(selector: string) {
            const button = await center(selector, 2)
            await dispatch('touchStart', thumb, button)
            await dispatch('touchEnd', button)
        },
        end: () => dispatch('touchEnd'),
        cancel: () => dispatch('touchCancel'),
    }
}
