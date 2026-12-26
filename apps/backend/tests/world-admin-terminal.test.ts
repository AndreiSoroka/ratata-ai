import { PassThrough } from 'node:stream'

import { afterEach, expect, it, vi } from 'vitest'

import { openAdminTerminal } from '../src/worldAdminTerminal'

afterEach(() => {
    vi.unstubAllGlobals()
})

function windowsTerminal(interactive: boolean) {
    const stdin = Object.assign(new PassThrough(), { isTTY: interactive })
    const stdout = { isTTY: interactive, write: vi.fn() }
    vi.stubGlobal('process', { ...process, platform: 'win32', stdin, stdout })
    return { stdin, stdout }
}

it('starts on Windows without a Unix socket or codes in background logs', async () => {
    const { stdout } = windowsTerminal(false)
    const issueCode = vi.fn(() => 'TEST')
    const close = await openAdminTerminal(issueCode)
    close()
    expect(issueCode).not.toHaveBeenCalled()
    expect(stdout.write).not.toHaveBeenCalled()
})

it('issues codes in the Windows terminal only while it is open', async () => {
    const { stdin, stdout } = windowsTerminal(true)
    const issueCode = vi.fn(() => 'TEST')
    const close = await openAdminTerminal(issueCode)
    try {
        expect(issueCode).toHaveBeenCalledOnce()
        stdin.write('other\r\nadmin-code\r\n')
        expect(issueCode).toHaveBeenCalledTimes(2)
        expect(stdout.write).toHaveBeenLastCalledWith(
            'Admin code (2 min): TEST\n'
        )
    } finally {
        close()
    }
    stdin.write('admin-code\r\n')
    expect(issueCode).toHaveBeenCalledTimes(2)
})
