import { appendFile, mkdir, rename, stat } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const defaultPath = fileURLToPath(
    new URL(
        import.meta.url.includes('/dist/backend/')
            ? '../../apps/backend/logs/network.jsonl'
            : '../../logs/network.jsonl',
        import.meta.url
    )
)

export class NetworkLog {
    private tail = Promise.resolve()
    private pending = 0
    private warned = false
    public dropped = 0

    public constructor(
        private readonly path = defaultPath,
        private readonly maxBytes = 10 * 1024 * 1024,
        private readonly maxPending = 128
    ) {}

    public write(record: object): void {
        if (this.pending >= this.maxPending) {
            this.dropped++
            return
        }
        const line = JSON.stringify(record) + '\n'
        this.pending++
        this.tail = this.tail.then(async () => {
            try {
                await this.append(line)
                this.warned = false
            } catch {
                this.dropped++
                if (!this.warned) {
                    console.warn('Network diagnostics write failed')
                }
                this.warned = true
            } finally {
                this.pending--
            }
        })
    }

    public flush(): Promise<void> {
        return this.tail
    }

    private async append(line: string): Promise<void> {
        const bytes = Buffer.byteLength(line)
        if (bytes > this.maxBytes) {
            this.dropped++
            return
        }
        await mkdir(dirname(this.path), { recursive: true })
        const current = await stat(this.path).catch(ignoreMissing)
        if (current !== undefined && current.size + bytes > this.maxBytes) {
            for (let i = 4; i > 0; i--) {
                const from =
                    i === 1 ? this.path : this.path + '.' + String(i - 1)
                await rename(from, this.path + '.' + String(i)).catch(
                    ignoreMissing
                )
            }
        }
        await appendFile(this.path, line, 'utf8')
    }
}

function ignoreMissing(error: NodeJS.ErrnoException): void {
    if (error.code !== 'ENOENT') {
        throw error
    }
}
