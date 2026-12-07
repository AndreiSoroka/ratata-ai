import { fileURLToPath } from 'node:url'

import { NpcAiProviderControl } from './ai/providerControl'
import { fileSelectionStore } from './ai/providerSettings'
import { startBackend } from './startBackend'

const npcAi = new NpcAiProviderControl({
    env: Bun.env,
    findExecutable: Bun.which,
    store: fileSelectionStore(
        Bun.env['GAME_AI_SELECTION_FILE'] ??
            fileURLToPath(
                new URL('.cache/ratata-npc-ai/selection.json', repositoryRoot())
            )
    ),
    log: (message) => console.warn(message),
})

await startBackend((signal) => npcAi.verify(signal), Bun.env, 'standard', npcAi)

/** Sources live in apps/backend/src; the build is dist/backend/index.js. */
function repositoryRoot(): URL {
    const built = import.meta.url.includes('/dist/backend/')
    return new URL(built ? '../../' : '../../../', import.meta.url)
}
