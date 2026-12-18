import type { HeardSocialReaction } from './societyDialogue'

export type SpeechWarningTrigger = 'insult' | 'threat'

export function speechWarningTrigger(
    reaction: HeardSocialReaction | undefined
): SpeechWarningTrigger | undefined {
    return reaction?.action === 'warn' &&
        (reaction.trigger === 'insult' || reaction.trigger === 'threat')
        ? reaction.trigger
        : undefined
}
