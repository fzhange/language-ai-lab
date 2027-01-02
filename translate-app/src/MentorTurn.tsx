import { useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Bot } from 'botkin'
import IconButton from './IconButton'
import MentorAnswer from './MentorAnswer'

export default function MentorTurn({ text, number, disabled, streaming = false, partial = false, onCopy }: {
  text: string
  number: number
  disabled: boolean
  streaming?: boolean
  partial?: boolean
  onCopy: (text: string) => Promise<boolean>
}) {
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    setCopied(false)
    return () => clearTimeout(copyTimer.current)
  }, [text])

  async function copy() {
    if (disabled || !text || !await onCopy(text)) return
    setCopied(true)
    clearTimeout(copyTimer.current)
    copyTimer.current = setTimeout(() => setCopied(false), 2000)
  }

  return <article className="mentor-turn" aria-label={`Explanation ${number}`}>
    <div className="mentor-turn-header">
      <Bot name="Pip" size={32} state={streaming ? 'speaking' : 'idle'} follow={false} className="pip-bot" label="" />
      <span>{partial ? 'Partial explanation' : number === 1 ? 'Explanation' : `Follow-up ${number - 1}`}</span>
      <IconButton className="icon-button turn-copy" label={copied ? `Explanation ${number} copied` : `Copy explanation ${number}`} disabled={disabled} onClick={() => void copy()}>
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </IconButton>
    </div>
    <MentorAnswer text={text} />
    {streaming && <span className="stream-caret" aria-hidden="true" />}
  </article>
}
