import { createHash } from 'node:crypto'

import type { GameCharacter } from '../game/character'
import type {
    NpcGender,
    NpcInterjectionPosition,
    NpcSelfReference,
    NpcSpeechHabits,
} from '../game/npcIdentityCatalog'

export interface NpcSelfIdentityContext {
    name: string
    gender: NpcGender
    selfReference: NpcSelfReference
    description: string
    responsibilities: string[]
    backstory: string
    selfReferenceGuidance: string
    speechHabits?: {
        guidance: string[]
        interjection?: {
            variants: string[]
            positions: NpcInterjectionPosition[]
            preferredPosition?: NpcInterjectionPosition
            preferredVariant?: string
        }
    }
}

export interface NpcIdentityTurn {
    actorId: string
    turnId: string
    step: number
}

const selfReferenceGuidance: Readonly<Record<NpcSelfReference, string>> = {
    feminine:
        'О себе говорю в женском роде: «она», «рада», «готова», «создана», «проснулась», «согласилась». Это правило согласования, а не готовая реплика.',
    masculine:
        'О себе говорю в мужском роде: «он», «рад», «готов», «создан», «проснулся», «согласился». Это правило согласования, а не готовая реплика.',
    neuter: 'Я — одно бесполое существо: о себе говорю в среднем роде и единственном числе. В кратком приветствии предпочитаю естественные слова без родового согласования и глаголы настоящего времени. Если согласование нужно: «радо», «готово», «создано», «проснулось», «согласилось». Нельзя «рада», «рад», «готова», «готов»; нельзя заменять средний род множественным «мы», «рады», «готовы». Имя не определяет род. Это грамматика, а не готовая реплика.',
}

export function selfReferenceInstruction(reference: NpcSelfReference): string {
    return `${selfReferenceGuidance[reference]} Этот род относится только ко мне, а не к собеседнику. Если пол человека неизвестен, обращаюсь к нему без родового согласования и не переношу на него свой род.`
}

/** A character knows its own selected past; other lives and unused variants stay private. */
export function npcIdentityContext(
    actor: Pick<GameCharacter, 'npcIdentityProfile'>,
    turn?: NpcIdentityTurn
): NpcSelfIdentityContext | undefined {
    const profile = actor.npcIdentityProfile
    return profile === undefined
        ? undefined
        : {
              name: profile.name,
              gender: profile.gender,
              selfReference: profile.selfReference,
              description: profile.description,
              responsibilities: [...profile.responsibilities],
              backstory: profile.backstory.text,
              selfReferenceGuidance: selfReferenceInstruction(
                  profile.selfReference
              ),
              ...(profile.speechHabits === undefined
                  ? {}
                  : {
                        speechHabits: speechHabitsContext(
                            profile.speechHabits,
                            turn
                        ),
                    }),
          }
}

function speechHabitsContext(
    habits: NpcSpeechHabits,
    turn?: NpcIdentityTurn
): NonNullable<NpcSelfIdentityContext['speechHabits']> {
    const interjection = habits.interjection
    const preferredPosition =
        turn === undefined || interjection === undefined
            ? undefined
            : interjectionPosition(interjection.positions, turn)
    const preferredVariant =
        turn === undefined || interjection === undefined
            ? undefined
            : interjectionVariant(interjection.variants, turn)
    return {
        guidance: [...habits.guidance],
        ...(interjection === undefined
            ? {}
            : {
                  interjection: {
                      variants: [...interjection.variants],
                      positions: [...interjection.positions],
                      ...(preferredPosition === undefined
                          ? {}
                          : { preferredPosition }),
                      ...(preferredVariant === undefined
                          ? {}
                          : { preferredVariant }),
                  },
              }),
    }
}

function interjectionPosition(
    positions: readonly NpcInterjectionPosition[],
    turn: NpcIdentityTurn
): NpcInterjectionPosition | undefined {
    const digest = createHash('sha256')
        .update(
            JSON.stringify([
                'npc-interjection-position',
                turn.actorId,
                turn.turnId,
                turn.step,
            ])
        )
        .digest()
    const choices = [...positions].sort()
    return choices[digest.readUInt32BE(0) % choices.length]
}

function interjectionVariant(
    variants: readonly string[],
    turn: NpcIdentityTurn
): string | undefined {
    const digest = createHash('sha256')
        .update(
            JSON.stringify([
                'npc-interjection-variant',
                turn.actorId,
                turn.turnId,
                turn.step,
            ])
        )
        .digest()
    const choices = [...variants].sort()
    return choices[digest.readUInt32BE(0) % choices.length]
}

export const npcIdentityInstructions = `selfIdentity gives your actual role, grammatical selfReference and one remembered history. Greet briefly; tell only relevant details of your own past when asked. Unknown names, dates or whereabouts remain unknown. Your actual history overrides inventions and remembered tales; you only know other lives through authorized facts or attributed conversations. A backstory grants no skills, authority or consent. Apply selfReferenceGuidance only to yourself. For neuter Russian, say «готово», «создано», «согласилось» or use ungendered wording; stay singular. Never apply your own gender to the listener. If speechHabits supplies an interjection cue, use its preferred variant and placement naturally in final speech. It does not change actions or add speech during a lookup.`
