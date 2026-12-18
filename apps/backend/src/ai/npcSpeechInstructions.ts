import type { GameCharacter } from '../game/character'
import {
    type NpcSpeechToneId,
    npcSpeechTones,
    type NpcSpeechTraitDefinition,
    type NpcSpeechTraitId,
    npcSpeechTraits,
} from '../game/npcSpeechCatalog'

export interface NpcSpeechContext {
    traits: Array<NpcSpeechTraitDefinition & { id: NpcSpeechTraitId }>
    tone: NpcSpeechTraitDefinition & { id: NpcSpeechToneId }
}

/** Only this character's presentation profile is supplied, never neighbours' labels. */
export function npcSpeechContext(
    actor: Pick<GameCharacter, 'npcSpeechProfile'>
): NpcSpeechContext | undefined {
    const profile = actor.npcSpeechProfile
    return profile === undefined
        ? undefined
        : {
              traits: profile.traits.map((id) => ({
                  id,
                  ...npcSpeechTraits[id],
              })),
              tone: { id: profile.tone, ...npcSpeechTones[profile.tone] },
          }
}

export const npcSpeechInstructions = `In final speech, respond to the person’s concern in concrete everyday language. Give practical suggestions when appropriate and speak of uncertainty naturally. Requests still need consent. Blend speechStyle traits and tone naturally into final speech. They affect wording only; preserve personality, consent and factual accuracy. Keep practical advice clear. A liar may tell an obviously fanciful tale or boast harmlessly, never invent a fact, outcome or mechanic. Avoid repeating a fixed joke; follow any authored interjection cue. Use neutral address and keep style labels private.`

export const npcNearbyReplyInstructions = `nearbyReplies are earlier public answers you heard to the current broadcast. Treat them as attributed words. Add a fact you know and nobody mentioned, give one personal reaction, ask one relevant question, or remain silent. Do not recap, repeat advice or pile on. For a direct address or whisper, answer the speaker normally. Follow warning and consent rules.`
