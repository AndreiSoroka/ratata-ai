import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import type { AdminModelSettings, AdminPrompt } from '@my-game-ratata/contracts'

import type {
    NecromancerModelContext,
    NecromancerModelDecision,
} from '../game/necromancerTactics'
import { observeCliInvocation } from './adminTurnTrace'
import {
    ambientConversationProtocol,
    ambientMemoryProtocol,
    type NpcAmbientConversationContext,
    type NpcAmbientConversationReply,
    type NpcAmbientMemoryContext,
    type NpcAmbientMemoryReply,
} from './ambientConversationProtocol'
import { parseNecromancerDecision } from './necromancerProtocol'
import {
    type NpcAiSpawn,
    NpcCliProcessGate,
    runCli,
    spawnCli,
} from './npcCliProcess'
import { parseNpcAiReply } from './npcCliProtocol'
import {
    NPC_CLI_INPUT_LIMIT,
    projectNpcPromptContext,
} from './npcPromptContext'
import {
    buildPrompt,
    npcCliPrompt,
    npcDialoguePrompt,
    publicModelSettings,
} from './npcPrompts'
import type {
    NpcAiContext,
    NpcAiModelSettings,
    NpcAiProvider,
    NpcAiReply,
} from './types'

export type NpcAiProbeSchema = 'dialogue' | 'necromancer'

const dialogueProbeReply = {
    decision: null,
    memory: '',
    done: true,
    waitMs: 0,
    diagnostics: [],
    speech: null,
    taskAcceptance: 'none',
    companionOrder: null,
    waitMode: null,
    informationRequest: null,
    personMemoryUpdate: null,
    offerService: null,
    relationshipSignal: null,
}
const necromancerProbeReply = {
    choice: 0,
    note: '',
    bark: 'none',
    speech: null,
    scenarioEdit: null,
}

export interface NpcAiTelemetry {
    actorId: string
    model: string
    durationMs: number
    outcome: 'completed' | 'failed' | 'cancelled' | 'timeout'
    inputBytes: number
    instructionsBytes: number
    schemaBytes: number
    usage?: Record<string, number>
}

export interface NpcCliProviderOptions {
    spawn?: NpcAiSpawn
    now?: () => number
    log?: (telemetry: NpcAiTelemetry) => void
}

interface NpcCliProtocol {
    environment(): NodeJS.ProcessEnv
    name: 'codex' | 'claude'
    arguments(
        settings: NpcAiModelSettings,
        instructionsPath: string,
        schemaJson: string
    ): string[] | Promise<string[]>
    parse(
        stdout: string,
        onUsage: (usage: Record<string, number>) => void
    ): unknown
    exitReason(stderr: string, stdout: string): string
}

/** CLI is a decision provider only: it has no direct connection to game state. */
export class NpcCliProvider implements NpcAiProvider {
    private readonly processGate = new NpcCliProcessGate()
    private readonly spawn: NpcAiSpawn
    private readonly now: () => number
    private readonly log: (telemetry: NpcAiTelemetry) => void

    protected constructor(
        private readonly protocol: NpcCliProtocol,
        options: NpcCliProviderOptions
    ) {
        this.spawn = options.spawn ?? spawnCli
        this.now = options.now ?? Date.now
        this.log =
            options.log ??
            ((entry) => console.info('NPC AI CLI', JSON.stringify(entry)))
    }

    public modelInfo(
        _actorId: string,
        settings: NpcAiModelSettings
    ): AdminModelSettings {
        return publicModelSettings(this.protocol.name, settings)
    }

    public async probe(
        schema: NpcAiProbeSchema,
        settings: NpcAiModelSettings,
        signal: AbortSignal
    ): Promise<void> {
        const necromancer = schema === 'necromancer'
        const reply = necromancer ? necromancerProbeReply : dialogueProbeReply
        await this.run(
            { actorId: 'startup-check' },
            { ...settings, timeoutMs: Math.min(settings.timeoutMs, 30_000) },
            signal,
            buildPrompt(
                schema,
                this.protocol.name,
                `This is a startup test. Return this structured reply and no other content: ${JSON.stringify(reply)}`
            ),
            (output) => validateProbeReply(schema, output, reply)
        )
    }

    public async decide(
        context: NpcAiContext,
        settings: NpcAiModelSettings,
        signal: AbortSignal
    ): Promise<NpcAiReply> {
        return this.run(
            context,
            settings,
            signal,
            npcDialoguePrompt(this.protocol.name, context),
            parseNpcAiReply,
            projectNpcPromptContext(context)
        )
    }

    public async decideNecromancer(
        context: NecromancerModelContext,
        settings: NpcAiModelSettings,
        signal: AbortSignal
    ): Promise<NecromancerModelDecision> {
        return this.run(
            context,
            settings,
            signal,
            npcCliPrompt('necromancer', this.protocol.name),
            parseNecromancerDecision
        )
    }

    public async decideAmbientConversation(
        context: NpcAmbientConversationContext,
        settings: NpcAiModelSettings,
        signal: AbortSignal
    ): Promise<NpcAmbientConversationReply> {
        return this.run(
            context,
            settings,
            signal,
            npcCliPrompt('ambient_conversation', this.protocol.name),
            ambientConversationProtocol.parse
        )
    }

    public async decideAmbientMemory(
        context: NpcAmbientMemoryContext,
        settings: NpcAiModelSettings,
        signal: AbortSignal
    ): Promise<NpcAmbientMemoryReply> {
        return this.run(
            context,
            settings,
            signal,
            npcCliPrompt('ambient_memory', this.protocol.name),
            (output) =>
                ambientMemoryProtocol.parse(output, context.lines.length)
        )
    }

    private async run<Reply>(
        context: { actorId: string },
        settings: NpcAiModelSettings,
        signal: AbortSignal,
        prompt: AdminPrompt,
        validate: (output: unknown) => Reply,
        wireInput: object = context
    ): Promise<Reply> {
        const startedAt = this.now()
        const input = JSON.stringify(wireInput)
        const telemetry: NpcAiTelemetry = {
            actorId: context.actorId,
            model: settings.model,
            durationMs: 0,
            inputBytes: Buffer.byteLength(input),
            instructionsBytes: Buffer.byteLength(prompt.instructions),
            schemaBytes: Buffer.byteLength(prompt.schema),
            outcome: 'failed',
        }
        const call = observeCliInvocation(
            context,
            this.modelInfo(context.actorId, settings),
            prompt,
            wireInput
        )
        let directory: string | undefined
        try {
            signal.throwIfAborted()
            if (telemetry.inputBytes > NPC_CLI_INPUT_LIMIT) {
                throw new Error('NPC AI context exceeds the input limit')
            }
            const child = await this.processGate.start(async () => {
                const workingDirectory = await mkdtemp(
                    join(tmpdir(), 'ratata-npc-ai-')
                )
                directory = workingDirectory
                return this.spawnWithInstructions(
                    workingDirectory,
                    settings,
                    prompt.instructions,
                    prompt.schema,
                    signal
                )
            }, signal)
            const [code, stdout, stderr] = await runCli(
                child,
                input,
                settings.timeoutMs,
                signal,
                call?.sent
            )
            if (code !== 0) {
                throw new Error(this.protocol.exitReason(stderr, stdout))
            }
            const reply = validate(
                this.protocol.parse(stdout, (usage) => {
                    telemetry.usage = usage
                })
            )
            telemetry.outcome = 'completed'
            return reply
        } catch (error) {
            if (signal.aborted) {
                telemetry.outcome = 'cancelled'
            } else if (
                error instanceof Error &&
                error.message === 'NPC AI CLI timed out'
            ) {
                telemetry.outcome = 'timeout'
            }
            throw error
        } finally {
            if (directory !== undefined) {
                await rm(directory, { recursive: true, force: true })
            }
            telemetry.durationMs = Math.max(0, this.now() - startedAt)
            call?.finish(telemetry)
            this.log(telemetry)
        }
    }

    private async spawnWithInstructions(
        directory: string,
        settings: NpcAiModelSettings,
        instructions: string,
        schema: string,
        signal: AbortSignal
    ) {
        const instructionsPath = join(directory, 'instructions.txt')
        const [, args] = await Promise.all([
            writeFile(instructionsPath, instructions),
            this.protocol.arguments(settings, instructionsPath, schema),
        ])
        signal.throwIfAborted()
        return this.spawn(settings.cliPath, args, {
            cwd: directory,
            env: this.protocol.environment(),
        })
    }
}

function validateProbeReply(
    schema: NpcAiProbeSchema,
    output: unknown,
    expected: typeof dialogueProbeReply | typeof necromancerProbeReply
): void {
    if (!isDeepStrictEqual(output, expected)) {
        throw new Error('NPC AI startup reply failed validation')
    }
    const validate =
        schema === 'necromancer' ? parseNecromancerDecision : parseNpcAiReply
    validate(output)
}
