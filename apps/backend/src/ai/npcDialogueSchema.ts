import decisionSchema from './decision-schema.json'

export const npcFullDecisionSchema = JSON.stringify(decisionSchema)

const speakingDecisions = decisionSchema.properties.decision.anyOf.flatMap(
    (branch): unknown[] => {
        if (branch.type === 'null') {
            return [branch]
        }
        const types = branch.properties?.type.enum
        if (types?.includes('speak') === true) {
            return [branch]
        }
        return types?.includes('wait') === true
            ? [
                  {
                      ...branch,
                      properties: {
                          ...branch.properties,
                          type: { ...branch.properties?.type, enum: ['wait'] },
                      },
                  },
              ]
            : []
    }
)

export const npcSpeechDecisionSchema = JSON.stringify({
    ...decisionSchema,
    properties: {
        ...decisionSchema.properties,
        decision: { anyOf: speakingDecisions },
    },
})
