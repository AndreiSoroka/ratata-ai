import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const defaultHost = '0.0.0.0'
const loopbackHost = '127.0.0.1'
const defaultBackendPort = '3000'
const defaultFrontendPort = '4173'

interface Service {
    name: string
    command: string[]
    cwd: string
    env: NodeJS.ProcessEnv
    stdin: 'inherit' | 'ignore'
}

try {
    process.exitCode = await launch()
} catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
}

async function launch(): Promise<number> {
    const [, , command, ...args] = process.argv
    const start = command === 'start'
    const watchBackend = command === 'dev:backend'
    const runBackend = start || watchBackend
    const runFrontend = start || command === 'dev:frontend'
    const runAdmin = start || command === 'dev:admin'
    if (!runBackend && !runFrontend && !runAdmin)
        throw new Error('Unknown launch command')

    const { values } = parseArgs({
        args,
        options: {
            help: { type: 'boolean' },
            host: { type: 'string' },
            'local-only': { type: 'boolean' },
            'backend-port': { type: 'string' },
            'frontend-port': { type: 'string' },
            'admin-port': { type: 'string' },
            debug: { type: 'boolean' },
        },
    })
    if (values.help) {
        console.info(
            [
                `Usage: bun run ${command} [options]`,
                ...(command === 'dev:admin'
                    ? [
                          '  GAME_AI_SETTINGS_HOST controls sharing (default 127.0.0.1)',
                          '  GAME_AI_SETTINGS_PORT selects the API (default 3002)',
                      ]
                    : [
                          `  --host HOST           Game host (default ${defaultHost})`,
                          `  --backend-port PORT   Game server port (default ${defaultBackendPort})`,
                      ]),
                `  --local-only          Listen only on ${loopbackHost} (cannot be used with --host)`,
                '  --admin-port PORT     Admin UI port (default 4174)',
                ...(runFrontend
                    ? [
                          `  --frontend-port PORT  Frontend port (default ${defaultFrontendPort})`,
                      ]
                    : []),
                ...(runBackend
                    ? ['  --debug               Launch the proving grounds']
                    : []),
                '  --help                Show this help',
            ].join('\n')
        )
        return 0
    }
    if (command === 'dev:admin' && values.host !== undefined) {
        throw new Error('Set GAME_AI_SETTINGS_HOST to configure admin sharing')
    }
    if (values['local-only'] && values.host !== undefined) {
        throw new Error('--local-only cannot be used with --host')
    }
    if (!runFrontend && values['frontend-port'] !== undefined) {
        throw new Error('--frontend-port requires starting the frontend')
    }
    if (!runBackend && values.debug) {
        throw new Error('--debug requires starting the backend')
    }

    const host = values['local-only']
        ? loopbackHost
        : (values.host ?? process.env['GAME_SERVER_HOST'] ?? defaultHost)
    if (host.length === 0 || /\s/.test(host))
        throw new Error('--host requires a hostname or IP')

    const backendPort = readPort(
        values['backend-port'] ?? process.env['PORT'] ?? defaultBackendPort,
        '--backend-port'
    )
    const frontendPort = readPort(
        values['frontend-port'] ?? defaultFrontendPort,
        '--frontend-port'
    )
    if (start && backendPort === frontendPort) {
        throw new Error('--backend-port and --frontend-port must be different')
    }

    const adminPort = readPort(
        values['admin-port'] ?? process.env['GAME_ADMIN_UI_PORT'] ?? '4174',
        '--admin-port'
    )
    const apiPort = readPort(
        process.env['GAME_AI_SETTINGS_PORT'] ?? '3002',
        'GAME_AI_SETTINGS_PORT'
    )
    if (
        [
            backendPort,
            frontendPort,
            apiPort,
            Number(process.env['GAME_LOCAL_ADMIN_PORT'] ?? '3001'),
        ].includes(adminPort)
    ) {
        throw new Error('Admin UI needs a separate port')
    }
    const adminHost = values['local-only']
        ? loopbackHost
        : (process.env['GAME_AI_SETTINGS_HOST'] ?? loopbackHost)
    const linkHost =
        adminHost === '::1' || adminHost === '::'
            ? '[::1]'
            : adminHost === 'localhost'
              ? adminHost
              : loopbackHost
    const services: Service[] = []
    if (runBackend) {
        services.push({
            name: 'Backend',
            command: [
                process.execPath,
                ...(watchBackend ? ['--watch'] : []),
                values.debug ? 'src/index.debug.ts' : 'src/index.ts',
            ],
            cwd: fileURLToPath(new URL('../apps/backend/', import.meta.url)),
            env: {
                ...process.env,
                GAME_SERVER_HOST: host,
                PORT: String(backendPort),
                GAME_ADMIN_UI_PORT: String(adminPort),
                ...(values['local-only']
                    ? { GAME_AI_SETTINGS_HOST: loopbackHost }
                    : {}),
            },
            stdin: 'inherit',
        })
    }
    if (runFrontend) {
        const frontend = new URL('../apps/frontend/', import.meta.url)
        const resolve = createRequire(new URL('package.json', frontend)).resolve
        const vite = join(dirname(resolve('vite/package.json')), 'bin/vite.js')
        services.push({
            name: 'Frontend',
            command: [
                'node',
                vite,
                '--host',
                host,
                '--port',
                String(frontendPort),
                '--strictPort',
            ],
            cwd: fileURLToPath(frontend),
            env: {
                ...process.env,
                VITE_BACKEND_PORT: String(backendPort),
                VITE_NPC_AI_SETTINGS_URL:
                    process.env['VITE_NPC_AI_SETTINGS_URL'] ??
                    `http://${linkHost}:${String(adminPort)}/`,
            },
            // In a combined launch the backend owns the admin-code prompt.
            stdin: start ? 'ignore' : 'inherit',
        })
    }
    if (runAdmin) {
        const directory = new URL('../apps/admin/', import.meta.url)
        const resolve = createRequire(
            new URL('package.json', directory)
        ).resolve
        const vite = join(dirname(resolve('vite/package.json')), 'bin/vite.js')
        const cwd = fileURLToPath(directory)
        const env = { ...process.env, VITE_AI_SETTINGS_PORT: String(apiPort) }
        const shared = ![loopbackHost, 'localhost', '::1'].includes(adminHost)
        // Never expose the admin dev server to LAN clients.
        if (shared) {
            const build = Bun.spawn(['node', vite, 'build'], {
                cwd,
                env,
                stdout: 'inherit',
                stderr: 'inherit',
            })
            if ((await build.exited) !== 0) return 1
        }
        services.push({
            name: 'Admin',
            command: [
                'node',
                vite,
                ...(shared ? ['preview'] : []),
                '--host',
                adminHost,
                '--port',
                String(adminPort),
                '--strictPort',
            ],
            cwd,
            env,
            stdin: start ? 'ignore' : 'inherit',
        })
    }
    return await runServices(services)
}

function readPort(value: string, option: string): number {
    const port = Number(value)
    if (!/^\d+$/.test(value) || port < 1 || port > 65_535) {
        throw new Error(`${option} must be an integer between 1 and 65535`)
    }
    return port
}

async function runServices(services: Service[]): Promise<number> {
    const children: Bun.Subprocess[] = []
    const interrupted = Promise.withResolvers<number>()
    const onInterrupt = () => interrupted.resolve(130)
    const onTerminate = () => interrupted.resolve(143)
    process.on('SIGINT', onInterrupt)
    process.on('SIGTERM', onTerminate)

    try {
        const exits = services.map(({ name, command, cwd, env, stdin }) => {
            const child = Bun.spawn(command, {
                cwd,
                env,
                stdin,
                stdout: 'inherit',
                stderr: 'inherit',
            })
            children.push(child)
            return child.exited.then((code) => ({ name, code }))
        })
        const result = await Promise.race([interrupted.promise, ...exits])
        if (typeof result === 'number') return result
        if (services.length === 1 && result.code === 0) return 0

        console.error(`${result.name} exited with code ${String(result.code)}`)
        return result.code || 1
    } finally {
        const signalChildren = (signal: 'SIGTERM' | 'SIGKILL') => {
            for (const child of children) {
                if (child.exitCode === null && child.signalCode === null)
                    child.kill(signal)
            }
        }
        signalChildren('SIGTERM')
        const timeout = setTimeout(() => signalChildren('SIGKILL'), 5000)
        await Promise.allSettled(children.map((child) => child.exited))
        clearTimeout(timeout)
        process.off('SIGINT', onInterrupt)
        process.off('SIGTERM', onTerminate)
    }
}
