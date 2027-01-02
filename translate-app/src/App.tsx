import { useCallback, useEffect, useRef, useState } from 'react'
import { BookOpen, Check, Clipboard, Copy, LoaderCircle, Send, Settings2, Sparkles, Square, Volume2, X } from 'lucide-react'
import { Bot } from 'botkin'
import * as Tooltip from '@radix-ui/react-tooltip'
import { detectLanguage } from './language'
import IconButton from './IconButton'
import MentorTurn from './MentorTurn'
import type { ConversationMessage, Language, Settings, TranslationRequest, WakePayload } from './types'

const MAX_LENGTH = 10000
const names = { en: 'English', zh: 'Chinese' }

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')
}

function formatFollowUpQuestion(question: string): string {
  const lines = question.replace(/\r\n?/g, '\n').split('\n')
  const quote = lines.map((line, index) => {
    const text = line.trim().replace(/[\\`*_{}\[\]<>()#+.!|>~-]/g, '\\$&')
    return text ? `> **${text}**${index < lines.length - 1 ? '  ' : ''}` : '>'
  }).join('\n')
  return `## Follow-up question\n\n${quote}`
}

export default function App() {
  const desktop = window.desktop
  const [text, setText] = useState('')
  const source = detectLanguage(text)
  const target: Language = source === 'en' ? 'zh' : 'en'
  const [result, setResult] = useState('')
  const [translation, setTranslation] = useState('')
  const [translationComplete, setTranslationComplete] = useState(false)
  const [translationCopied, setTranslationCopied] = useState(false)
  const [history, setHistory] = useState<ConversationMessage[]>([])
  const [question, setQuestion] = useState('')
  const [pendingQuestion, setPendingQuestion] = useState('')
  const [focus, setFocus] = useState('')
  const [stopped, setStopped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [speechStarting, setSpeechStarting] = useState(false)
  const [speechError, setSpeechError] = useState('')
  const [settings, setSettings] = useState<Settings>()
  const [draftUrl, setDraftUrl] = useState('')
  const [draftMenuBar, setDraftMenuBar] = useState(true)
  const [settingsError, setSettingsError] = useState('')
  const [saving, setSaving] = useState(false)
  const [accessibilityGranted, setAccessibilityGranted] = useState(false)
  const [connection, setConnection] = useState<'checking' | 'online' | 'offline'>('checking')
  const textArea = useRef<HTMLTextAreaElement>(null)
  const followUpArea = useRef<HTMLTextAreaElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const running = useRef(false)
  const activeText = useRef('')
  const requestId = useRef(0)
  const speechId = useRef(0)
  const checkingId = useRef(0)
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const translationCopyTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const answerScroll = useRef<HTMLDivElement>(null)
  const followAnswer = useRef(true)
  const count = [...text].length
  const latestAnswer = result || history.at(-1)?.content || ''

  const check = useCallback(async () => {
    if (!desktop) { setConnection('offline'); return }
    const id = ++checkingId.current
    setConnection('checking')
    try {
      const healthy = await desktop.checkConnection()
      if (id === checkingId.current) setConnection(healthy ? 'online' : 'offline')
    } catch { if (id === checkingId.current) setConnection('offline') }
  }, [desktop])

  useEffect(() => {
    let active = true
    if (!desktop) {
      setConnection('offline')
      return
    }
    desktop.getSettings().then((value) => { if (active) setSettings(value) }).catch((error) => {
      if (active) setError(messageOf(error))
    })
    void check()
    desktop.getAccessibilityPermission().then((value) => { if (active) setAccessibilityGranted(value) }).catch(() => {})
    return () => { active = false; clearTimeout(copyTimer.current); clearTimeout(translationCopyTimer.current) }
  }, [desktop, check])

  useEffect(() => {
    if (!desktop) return
    return desktop.onMentorText((payload) => {
      if (running.current && payload.requestId === String(requestId.current)) setResult(payload.text)
    })
  }, [desktop])

  useEffect(() => {
    if (!desktop) return
    return desktop.onTranslationText((payload) => {
      if (payload.requestId !== String(requestId.current)) return
      setTranslation(payload.text)
      setTranslationComplete(payload.complete)
    })
  }, [desktop])

  useEffect(() => {
    if (!desktop) return
    const unsubscribe = desktop.onSpeechState((payload) => {
      if (payload.requestId !== String(speechId.current)) return
      setSpeaking(payload.speaking)
      setSpeechStarting(false)
      if (payload.error) setSpeechError(payload.error)
    })
    return () => { unsubscribe(); void desktop.stopReading().catch(() => {}) }
  }, [desktop])

  useEffect(() => {
    ++speechId.current
    setSpeaking(false)
    setSpeechStarting(false)
    setSpeechError('')
    void desktop?.stopReading().catch(() => {})
  }, [desktop, text])

  async function readAloud() {
    if (!desktop) return
    if (speaking || speechStarting) {
      ++speechId.current
      setSpeaking(false)
      setSpeechStarting(false)
      try { await desktop.stopReading() } catch (error) { setSpeechError(messageOf(error)) }
      return
    }
    const id = ++speechId.current
    setSpeechError('')
    setSpeechStarting(true)
    try {
      await desktop.readAloud(text, String(id))
    } catch (error) {
      if (id === speechId.current) { setSpeechStarting(false); setSpeaking(false); setSpeechError(messageOf(error)) }
    }
  }

  useEffect(() => {
    if (busy && followAnswer.current && answerScroll.current) {
      answerScroll.current.scrollTop = answerScroll.current.scrollHeight
    }
  }, [result, history, pendingQuestion, busy])

  const runTranslation = useCallback(async (request: TranslationRequest, id: number) => {
    if (!desktop) return
    running.current = true
    activeText.current = request.text
    setBusy(true)
    setError('')
    setResult('')
    setCopied(false)
    setStopped(false)
    setPendingQuestion(request.follow_up ?? '')
    if (!request.follow_up) {
      setTranslation('')
      setTranslationComplete(false)
      setTranslationCopied(false)
    }
    followAnswer.current = true
    try {
      const translation = await desktop.translate({ ...request,
        ...(!request.follow_up && request.source_language === 'en' ? { include_translation: true } : {}),
      }, String(id))
      if (id === requestId.current) {
        setHistory((previous) => request.follow_up
          ? [...previous, { role: 'user', content: request.follow_up! }, { role: 'assistant', content: translation }]
          : [{ role: 'assistant', content: translation }])
        setResult('')
        setPendingQuestion('')
        setConnection('online')
        if (!request.follow_up) {
          followAnswer.current = false
          if (answerScroll.current) answerScroll.current.scrollTop = 0
        }
      }
    } catch (error) {
      if (id === requestId.current) {
        setError(messageOf(error))
        if (request.follow_up) setQuestion(request.follow_up)
      }
    } finally {
      if (id === requestId.current) { running.current = false; setBusy(false) }
    }
  }, [desktop])

  const translate = useCallback(async () => {
    if (!text.trim() || count > MAX_LENGTH) return
    if (running.current) {
      // The source stays editable while translating; only an edited text replaces the running request.
      if (text === activeText.current) return
      const stale = ++requestId.current
      running.current = false
      try {
        await desktop?.cancel()
      } catch (error) {
        if (stale === requestId.current) { setError(messageOf(error)); setBusy(false) }
        return
      }
      if (stale !== requestId.current) return
    }
    setHistory([])
    setQuestion('')
    await runTranslation({ text, focus, source_language: source, target_language: target }, ++requestId.current)
  }, [runTranslation, desktop, text, focus, count, source, target])

  const askFollowUp = useCallback(async () => {
    if (running.current || !history.length || !question.trim() || [...question].length > 2000) return
    const followUp = question.trim()
    setQuestion('')
    await runTranslation({ text, focus, source_language: source, target_language: target,
      follow_up: followUp, history }, ++requestId.current)
  }, [runTranslation, text, focus, source, target, question, history])

  useEffect(() => {
    if (!desktop) return
    return desktop.onWake((payload: WakePayload = {}) => {
      textArea.current?.focus()
      void check()
      desktop.getAccessibilityPermission().then(setAccessibilityGranted).catch(() => {})
      if (payload.error) { setError(payload.error); return }
      if (!payload.text?.trim()) return
      dialog.current?.close()
      const selected = payload.text
      const detected = detectLanguage(selected)
      const id = ++requestId.current
      setText(selected)
      setTranslation('')
      setTranslationComplete(false)
      setTranslationCopied(false)
      setHistory([])
      setQuestion('')
      setPendingQuestion('')
      setFocus('')
      setResult('')
      setCopied(false)
      setStopped(false)
      setError('')
      running.current = true
      setBusy(true)
      // Cancel and drain the prior HTTP request before submitting the new selection.
      void (async () => {
        try {
          await desktop.cancel()
          if (id !== requestId.current) return
          if ([...selected].length > MAX_LENGTH) {
            running.current = false
            setBusy(false)
            return
          }
          await runTranslation({ text: selected, source_language: detected, target_language: detected === 'en' ? 'zh' : 'en' }, id)
        } catch (error) {
          if (id === requestId.current) { setError(messageOf(error)); running.current = false; setBusy(false) }
        }
      })()
    })
  }, [desktop, check, runTranslation])

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (dialog.current?.open || event.defaultPrevented || event.isComposing || event.keyCode === 229) return
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key === 'Enter') {
        event.preventDefault()
        if (!event.repeat) void (event.target === followUpArea.current ? askFollowUp() : translate())
      }
      if (event.key === 'Escape') void desktop?.hide()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [desktop, translate, askFollowUp])

  function reset(nextText = '') {
    ++requestId.current
    setText(nextText)
    setTranslation('')
    setTranslationComplete(false)
    setTranslationCopied(false)
    setHistory([])
    setQuestion('')
    setPendingQuestion('')
    setFocus('')
    setResult('')
    setError('')
    setCopied(false)
    setStopped(false)
  }

  async function stop() {
    if (!desktop) return
    // Invalidate the response immediately; a late completion must not repaint it.
    const id = ++requestId.current
    try { await desktop.cancel() } catch (error) { if (id === requestId.current) setError(messageOf(error)) }
    finally { if (id === requestId.current) { running.current = false; setBusy(false); setStopped(true); setQuestion(pendingQuestion) } }
  }

  async function clearSource() {
    if (running.current) {
      const id = ++requestId.current
      running.current = false
      try { await desktop?.cancel() } catch (error) { if (id === requestId.current) setError(messageOf(error)) }
      finally { if (id === requestId.current) setBusy(false) }
    }
    reset(); textArea.current?.focus()
  }

  async function paste() {
    try {
      const value = await desktop!.readClipboard()
      if (running.current) { setText(value); textArea.current?.focus() }
      else { reset(value); textArea.current?.focus() }
    }
    catch (error) { setError(messageOf(error)) }
  }

  async function copy() {
    if (!desktop || busy || !latestAnswer) return
    const sections = [
      `## Source\n\n${activeText.current || text}`,
      ...(focus.trim() ? [`## Focus word or phrase\n\n${focus}`] : []),
      ...(translation ? [`## ${translationComplete ? 'Translation' : 'Partial translation'}\n\n${translation}`] : []),
      ...history.map((message) => message.role === 'user'
        ? formatFollowUpQuestion(message.content)
        : `## Explanation\n\n${message.content}`),
      ...(pendingQuestion ? [formatFollowUpQuestion(pendingQuestion)] : []),
      ...(result ? [`## Partial explanation\n\n${result}`] : []),
    ]
    try {
      await desktop.writeClipboard(sections.join('\n\n---\n\n'))
      setCopied(true)
      clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopied(false), 2000)
    } catch (error) { setError(messageOf(error)) }
  }

  async function copyTranslation() {
    if (!desktop || !translationComplete) return
    try {
      await desktop.writeClipboard(translation)
      setTranslationCopied(true)
      clearTimeout(translationCopyTimer.current)
      translationCopyTimer.current = setTimeout(() => setTranslationCopied(false), 2000)
    } catch (error) { setError(messageOf(error)) }
  }

  async function copyTurn(answer: string) {
    if (!desktop) return false
    try {
      await desktop.writeClipboard(answer)
      return true
    } catch (error) {
      setError(messageOf(error))
      return false
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!desktop) return
    setSaving(true)
    setSettingsError('')
    try {
      setSettings(await desktop.saveSettings({ serviceUrl: draftUrl.trim(), showInMenuBar: draftMenuBar }))
      dialog.current?.close()
      await check()
    } catch (error) { setSettingsError(messageOf(error)) }
    finally { setSaving(false) }
  }

  return (
    <Tooltip.Provider delayDuration={300}><main className="app">
      <header className="titlebar">
        <div className="brand"><div className="brand-avatar"><Bot name="Pip" size={56} state={busy ? 'thinking' : 'idle'} follow={false} className="pip-bot" label="" /></div><div><h1>Translate</h1><span className="brand-caption">Understand, don't memorize.</span></div></div>
        <div className="titlebar-tools">
          <button className="connection" disabled={!desktop || connection === 'checking'} onClick={() => void check()} aria-label="Check service connection" title={settings?.serviceUrl}>
            <span className={`status-dot ${connection}`} />
            <span>{desktop ? connection === 'online' ? 'Service connected' : connection === 'checking' ? 'Connecting...' : 'Service offline' : 'Desktop connection unavailable'}</span>
          </button>
          <IconButton className="icon-button" label="Settings" disabled={!settings || busy} onClick={() => {
            setDraftUrl(settings!.serviceUrl); setDraftMenuBar(settings!.showInMenuBar); setSettingsError(''); dialog.current?.showModal()
            desktop?.getAccessibilityPermission().then(setAccessibilityGranted).catch(() => {})
          }}><Settings2 size={18} /></IconButton>
        </div>
      </header>

      <section className="workspace" aria-label="Translation workspace">
        <div className="sr-only" aria-live="polite"><span aria-label="Source language">{names[source]}</span><span aria-label="Target language">{names[target]}</span></div>
        <div className="panes">
          <section className="pane source-pane" aria-label="Source text">
            <div className="pane-header">
              <span className="source-label"><BookOpen size={15} />Source</span>
              <div className="pane-tools">
                {source === 'en' && <IconButton className={`icon-button ${speaking ? 'reading' : ''}`} label={speaking || speechStarting ? 'Stop reading' : 'Read English aloud'} disabled={!desktop || !/\p{Script=Latin}/u.test(text) || count > MAX_LENGTH} onClick={() => void readAloud()}>
                  {speaking || speechStarting ? <Square size={15} /> : <Volume2 size={17} />}
                </IconButton>}
                <IconButton className="icon-button" label="Paste text" disabled={!desktop} onClick={() => void paste()}><Clipboard size={16} /></IconButton>
                <IconButton className="icon-button" label="Clear text" disabled={!text} onClick={() => void clearSource()}><X size={17} /></IconButton>
              </div>
            </div>
            <textarea ref={textArea} aria-label="Text to translate" placeholder="Enter a word, phrase, or sentence..." value={text} spellCheck={false} autoFocus onChange={(event) => {
              const value = event.target.value
              if (busy) { setText(value); return }
              reset(value)
            }} onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
              if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
                event.preventDefault()
                if (!event.repeat) void translate()
              }
            }} />
            <div className={`character-count ${count > MAX_LENGTH ? 'over-limit' : ''}`} aria-live="polite">{count.toLocaleString()} / 10,000</div>
            {speechError && <div className="speech-error" role="alert">{speechError}</div>}
            <div className="focus-field"><label htmlFor="focus-word">Focus word or phrase <span>Optional</span></label>
              <input id="focus-word" value={focus} disabled={busy} maxLength={200} placeholder="capture" onChange={(event) => {
                ++requestId.current
                setTranslation(''); setTranslationComplete(false); setTranslationCopied(false)
                setFocus(event.target.value); setResult(''); setHistory([]); setQuestion(''); setPendingQuestion(''); setError('')
              }} /></div>
            <div className="source-actions">
              {busy ? <button className="translate-button stop-button" onClick={() => void stop()}><Square size={14} />Stop</button> :
                <button className="translate-button" aria-label="Explain" disabled={!desktop || !text.trim() || count > MAX_LENGTH} onClick={() => void translate()}><Sparkles size={16} /><span>Explain</span><kbd aria-hidden="true">↵</kbd></button>}
              <span className="editor-hint">Shift + Enter for a new line</span>
            </div>
          </section>

          <section className="pane result-pane" aria-label="Mentor explanation">
            <div className="pane-header"><span className="mentor-label"><span className="mentor-avatar"><Bot name="Pip" size={50} state={error ? 'error' : busy ? result ? 'speaking' : 'thinking' : 'idle'} follow={false} className="pip-bot" label="" /></span>Language mentor</span>
              <IconButton className="icon-button conversation-copy" label={copied ? 'Conversation copied' : 'Copy conversation'} disabled={!latestAnswer || busy || !desktop} onClick={() => void copy()}>{copied ? <Check size={16} /> : <Copy size={16} />}<span>{copied ? 'Copied' : 'Copy all'}</span></IconButton>
            </div>
            <div ref={answerScroll} className={`translation-output ${!latestAnswer ? 'empty' : ''}`} aria-busy={busy} onScroll={() => {
              const el = answerScroll.current!
              followAnswer.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70
            }}>
              {!busy && !latestAnswer && !translation && <div className="mentor-welcome">
                <div className="mentor-welcome-bot"><span className="welcome-sparkle" aria-hidden="true"><Sparkles size={20} /></span><Bot name="Pip" size={176} follow={false} className="pip-bot" label="" /></div>
                <h2>A little curiosity.<br />A clearer meaning.</h2>
                <p>Bring a word or a sentence.<br />Pip will help you make sense of it.</p>
              </div>}
              {source === 'en' && (busy || translation || latestAnswer) && <section className="direct-translation" aria-label="Chinese translation">
                <div className="direct-translation-header"><h2><Sparkles size={14} />Translation</h2>
                  <IconButton className="icon-button" label={translationCopied ? 'Translation copied' : 'Copy Chinese translation'} disabled={!desktop || !translationComplete || !translation} onClick={() => void copyTranslation()}>
                    {translationCopied ? <Check size={16} /> : <Copy size={16} />}
                  </IconButton>
                </div>
                {translation
                  ? <div className="direct-translation-text" lang="zh-CN" aria-busy={!translationComplete && busy}>{translation}{!translationComplete && busy && <span className="stream-caret" aria-hidden="true" />}</div>
                  : busy
                    ? <div className="skeleton-lines" role="status" aria-label="Translating"><span className="skeleton-line" style={{ width: '82%' }} /><span className="skeleton-line" style={{ width: '54%' }} /></div>
                    : <div className="direct-translation-text empty">Translation unavailable</div>}
                {!translationComplete && translation && !busy && <span className="translation-status">Partial translation</span>}
              </section>}
              {history.map((message, index) => message.role === 'user'
                ? <div key={index} className="learner-question">{message.content}</div>
                : <MentorTurn key={index} text={message.content} number={Math.floor(index / 2) + 1} disabled={!desktop} onCopy={copyTurn} />)}
              {pendingQuestion && <div className="learner-question">{pendingQuestion}</div>}
              {result
                ? <MentorTurn key={`pending-${requestId.current}`} text={result} number={Math.ceil(history.length / 2) + 1} disabled={!desktop || busy} streaming={busy} partial={!busy} onCopy={copyTurn} />
                : busy
                  ? <div className="mentor-skeleton" role="status" aria-label="Writing explanation">
                      <Bot name="Pip" state="thinking" size={56} follow={false} className="pip-bot" label="" />
                      <span className="skeleton-line skeleton-heading" style={{ width: '38%' }} />
                      <span className="skeleton-line" style={{ width: '94%' }} />
                      <span className="skeleton-line" style={{ width: '88%' }} />
                      <span className="skeleton-line" style={{ width: '62%' }} />
                    </div>
                  : null}
            </div>
            <div className="output-meta" role="status">{busy ? <><LoaderCircle size={12} className="spin" />Explaining...</> : copied ? 'Copied to clipboard' : stopped ? 'Stopped · Partial explanation' : latestAnswer ? 'Language mentor' : ''}</div>
            {history.length > 0 && <form className="follow-up-composer" onSubmit={(event) => { event.preventDefault(); void askFollowUp() }}>
              <textarea ref={followUpArea} aria-label="Follow-up question" placeholder="Ask a follow-up..." rows={2} value={question} readOnly={busy} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
                if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
                  event.preventDefault()
                  if (!event.repeat) void askFollowUp()
                }
              }} />
              <IconButton className="icon-button send-question" label="Send follow-up" type="submit" disabled={!desktop || busy || !question.trim() || [...question].length > 2000}><Send size={17} /></IconButton>
            </form>}
            {[...question].length > 2000 && <div className="follow-up-limit" role="alert">Follow-up questions are limited to 2,000 characters.</div>}
          </section>
        </div>

        {error && <div className="error-banner" role="alert"><span>{error}</span><IconButton className="icon-button" label="Dismiss error" onClick={() => setError('')}><X size={16} /></IconButton></div>}
        {count > MAX_LENGTH && <div className="limit-error" role="alert">Text is limited to 10,000 characters.</div>}
        {settings && !settings.shortcutRegistered && <div className="shortcut-warning" role="alert">Command+B is unavailable. Another app may be using this shortcut.</div>}

      </section>

      <dialog ref={dialog} aria-labelledby="settings-title" className="settings-dialog">
        <form onSubmit={(event) => void save(event)}>
          <div className="dialog-header"><h2 id="settings-title">Settings</h2><IconButton className="icon-button" label="Close settings" onClick={() => dialog.current?.close()}><X size={18} /></IconButton></div>
          <label htmlFor="service-url">Agent service URL</label>
          <input id="service-url" type="url" autoComplete="off" required value={draftUrl} onChange={(event) => setDraftUrl(event.target.value)} />
          <div className="setting-row"><span>Global shortcut</span><span className="shortcut-keys"><kbd>Command</kbd><span>+</span><kbd>B</kbd></span></div>
          <div className="setting-row"><span>Menu bar</span><label className="menu-bar-toggle"><input type="checkbox" checked={draftMenuBar} onChange={(event) => setDraftMenuBar(event.target.checked)} />Show in menu bar</label></div>
          <div className="setting-row"><span>Accessibility</span>{accessibilityGranted ? <span className="permission-granted"><Check size={14} />Allowed</span> :
            <button className="secondary-button" type="button" onClick={() => {
              desktop?.requestAccessibilityPermission().then(setAccessibilityGranted).catch((error) => setSettingsError(messageOf(error)))
            }}>Allow Access</button>}</div>
          {settingsError && <p className="settings-error" role="alert">{settingsError}</p>}
          <div className="dialog-actions"><button type="button" className="secondary-button" onClick={() => dialog.current?.close()}>Cancel</button><button className="translate-button" type="submit" disabled={saving}>{saving ? <LoaderCircle className="spin" size={16} /> : <Check size={16} />}Save</button></div>
        </form>
      </dialog>
    </main></Tooltip.Provider>
  )
}
