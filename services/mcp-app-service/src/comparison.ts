import { App } from '@modelcontextprotocol/ext-apps'
import { lessonSchema, type Lesson } from './lesson.js'
import { renderProse } from './prose.js'

const app = new App({ name: 'English comparison', version: '0.1.0' }, {})
const root = document.getElementById('lesson')!
let lesson: Lesson
let selected = -1
let answer = -1

function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const element = document.createElement(tag)
  element.textContent = text
  element.className = className
  return element
}
function prose(text: string, className = '') {
  const element = node('div', '', `prose ${className}`)
  element.append(renderProse(text, document))
  return element
}
async function context() {
  await app.updateModelContext({ structuredContent: {
    lesson: lesson.title,
    exploredExample: selected < 0 ? null : lesson.examples[selected],
    exercise: { prompt: lesson.exercise.prompt, chosenOption: answer < 0 ? null : lesson.exercise.options[answer].text, correct: answer < 0 ? null : answer === lesson.exercise.correctIndex },
  } })
}
function render() {
  const header = node('div', '', 'lesson-header')
  header.append(node('span', 'EXPLORE & UNDERSTAND', 'eyebrow'), node('h2', lesson.title), prose(lesson.insight, 'insight'))
  const examples = node('div', '', 'examples')
  lesson.examples.forEach((example, index) => {
    const button = node('button', '', `example ${selected === index ? 'selected' : ''}`)
    button.type = 'button'
    button.setAttribute('aria-pressed', String(selected === index))
    button.append(node('span', `${String(index + 1).padStart(2, '0')} · ${example.label}`, 'example-label'), node('span', example.sentence, 'sentence'), node('span', example.meaning, 'meaning'))
    button.addEventListener('click', () => { selected = index; render(); void context().catch(showError) })
    examples.append(button)
  })
  const explanation = prose(selected < 0 ? '点击例句，看看语境怎样改变表达的含义。' : lesson.examples[selected].explanation, 'explanation')
  const exercise = node('section', '', 'exercise')
  exercise.append(node('h3', '试着用一用', 'eyebrow'), prose(lesson.exercise.prompt, 'exercise-prompt'))
  lesson.exercise.options.forEach((option, index) => {
    const button = node('button', `${String.fromCharCode(65 + index)}. ${option.text}`, `option ${answer === index ? 'chosen' : ''}`)
    button.type = 'button'
    button.setAttribute('aria-pressed', String(answer === index))
    button.addEventListener('click', () => { answer = index; render(); void context().catch(showError) })
    exercise.append(button)
  })
  if (answer >= 0) {
    const correct = answer === lesson.exercise.correctIndex
    const feedback = node('div', '', `feedback ${correct ? 'correct' : ''}`)
    feedback.setAttribute('role', 'status')
    feedback.append(node('strong', correct ? '理解得很好。' : '再想想表达的重点。'), prose(lesson.exercise.options[answer].explanation))
    exercise.append(feedback)
  }
  const followUp = node('button', `继续问导师：${lesson.followUp}`, 'follow-up')
  followUp.type = 'button'
  followUp.addEventListener('click', async () => {
    followUp.disabled = true
    try {
      await context()
      const result = await app.sendMessage({ role: 'user', content: [{ type: 'text', text: lesson.followUp }] })
      if (result.isError) throw new Error('导师正在回答，请稍后再试。')
    } catch (error) { showError(error) } finally { followUp.disabled = false }
  })
  root.replaceChildren(header, examples, explanation, exercise, followUp)
}
function showError(error: unknown) {
  const message = node('p', error instanceof Error ? error.message : '暂时无法连接导师。', 'error')
  message.setAttribute('role', 'alert')
  root.querySelector('.error')?.remove()
  root.append(message)
}
app.ontoolresult = result => {
  const parsed = lessonSchema.safeParse(result.structuredContent)
  if (!parsed.success) { showError(new Error('学习卡片数据不完整，请重新提问。')); return }
  lesson = parsed.data
  selected = -1
  answer = -1
  render()
}
void app.connect().catch(showError)
