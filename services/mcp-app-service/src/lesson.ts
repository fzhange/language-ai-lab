import { z } from 'zod'

export const COMPARISON_URI = 'ui://english-mentor/comparison.html'
const text = (max: number) => z.string().trim().min(1).max(max)

export const lessonSchema = z.object({
  title: text(160).describe('Short lesson title, in the learner’s language.'),
  insight: text(1200).describe('A complete explanation of the underlying distinction for every expression being compared. Start with meaning and derive the differences; explain WHY, including translation ambiguity when relevant. Context clues and usage rules follow the reasoning and must include their limits. Do not reduce the explanation to a keyword checklist or move essential reasoning into hidden examples. No target length within the 1200-character limit. Use connected Markdown paragraphs, bold key contrasts, inline code, and lists only for parallel points.'),
  examples: z.array(z.object({
    label: text(120),
    sentence: text(500).describe('One natural English sentence in a real context. Cover every compared expression and its relevant readings across the examples before secondary uses. Put alternative wordings in the explanation; prefer minimal pairs that reveal differences in meaning.'),
    meaning: text(500).describe('What this sentence communicates in the stated context. Preserve qualifications; do not turn a contextual implication into a guaranteed meaning.'),
    explanation: text(1200).describe('Apply the insight to this context: explain why the wording expresses this meaning and what a grammatically natural alternative would communicate. Qualify readings that depend on context, including negation and scope. Label unnatural substitutions rather than assigning them a definite meaning. Use Markdown paragraphs, bold key points, and inline code for expressions.'),
  })).min(2).max(4),
  exercise: z.object({
    prompt: text(700).describe('A new real-life situation to check understanding and transfer. Separate the situation from the question with a blank line; Markdown emphasis is supported.'),
    options: z.array(z.object({
      text: text(500),
      explanation: text(900).describe('Explain what this choice would communicate and why it fits or does not fit the situation. Account for other defensible readings rather than labeling acceptable English wrong. Use Markdown paragraphs as needed.'),
    })).min(2).max(4),
    correctIndex: z.number().int().min(0).max(3).describe('Zero-based index of the best option.'),
  }),
  followUp: text(300).describe('A useful question the learner can ask the mentor after exploring.'),
}).superRefine((lesson, ctx) => {
  if (lesson.exercise.correctIndex >= lesson.exercise.options.length) {
    ctx.addIssue({ code: 'custom', path: ['exercise', 'correctIndex'], message: 'Must identify an existing option.' })
  }
})

export type Lesson = z.infer<typeof lessonSchema>

export function comparisonResult(lesson: Lesson) {
  const validated = lessonSchema.parse(lesson)
  return {
    content: [{ type: 'text' as const, text: `Interactive lesson: ${validated.title}\n${validated.insight}` }],
    structuredContent: validated,
  }
}
