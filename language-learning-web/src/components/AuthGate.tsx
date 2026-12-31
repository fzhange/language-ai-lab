/** 登录门：Supabase 已配置时要求邮箱登录（邮箱验证码优先，保留密码登录/注册）；未配置时放行知识库阅读。 */

import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { GraduationCap, Sparkles } from 'lucide-react'

import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'
import { Input } from './ui/input'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'

const RESEND_SECONDS = 60
const CODE_PATTERN = /^\d{6,10}$/

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, supabaseReady } = useAuth()
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'code' | 'password'>('code')
  const [passwordMode, setPasswordMode] = useState<'signIn' | 'signUp'>('signIn')
  const [codeSent, setCodeSent] = useState(false)
  const [cooldown, setCooldown] = useState(0)
  const [message, setMessage] = useState('')
  const [messageIsError, setMessageIsError] = useState(false)
  const [sendingCode, setSendingCode] = useState(false)
  const [verifyingCode, setVerifyingCode] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  if (!supabaseReady) return <>{children}</>
  if (loading) {
    return <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">加载中…</div>
  }
  if (user) return <>{children}</>

  function showMessage(text: string, isError = true) {
    setMessage(text)
    setMessageIsError(isError)
  }

  function changeMode(next: 'code' | 'password') {
    setMode(next)
    setCodeSent(false)
    setCode('')
    setCooldown(0)
    showMessage('', false)
  }

  function changeEmail(value: string) {
    setEmail(value)
    if (codeSent) {
      setCodeSent(false)
      setCode('')
      setCooldown(0)
    }
    if (message) showMessage('', false)
  }

  async function sendCode() {
    if (!supabase || sendingCode) return
    const trimmedEmail = email.trim()
    if (!trimmedEmail) {
      showMessage('请输入邮箱')
      return
    }
    setSendingCode(true)
    try {
      const { error } = await supabase.auth.signInWithOtp({ email: trimmedEmail, options: { shouldCreateUser: true } })
      if (error) throw new Error(error.message)
      setCodeSent(true)
      setCooldown(RESEND_SECONDS)
      showMessage('验证码已发送，请查收邮箱（10 分钟内有效）。', false)
    } catch (cause) {
      showMessage(cause instanceof Error ? cause.message : '发送验证码失败，请重试。')
    } finally {
      setSendingCode(false)
    }
  }

  const onCodeSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase || verifyingCode || sendingCode) return
    if (!codeSent) {
      await sendCode()
      return
    }
    const trimmedEmail = email.trim()
    const trimmedCode = code.trim()
    if (!CODE_PATTERN.test(trimmedCode)) {
      showMessage('请输入邮箱中的数字验证码')
      return
    }
    setVerifyingCode(true)
    try {
      const { error } = await supabase.auth.verifyOtp({ email: trimmedEmail, token: trimmedCode, type: 'email' })
      if (error) throw new Error(error.message)
    } catch (cause) {
      showMessage(cause instanceof Error ? cause.message : '验证失败，请重试。')
    } finally {
      setVerifyingCode(false)
    }
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!supabase) return
    setSubmitting(true)
    showMessage('', false)
    const { error } =
      passwordMode === 'signIn'
        ? await supabase.auth.signInWithPassword({ email, password })
        : await supabase.auth.signUp({ email, password })
    setSubmitting(false)
    if (error) showMessage(error.message)
    else if (passwordMode === 'signUp') showMessage('注册成功，请查收验证邮件后登录。', false)
  }

  const codeSubmitting = sendingCode || verifyingCode

  return (
    <div className="flex min-h-dvh items-center justify-center bg-background px-4 py-6 sm:py-10">
      <Card className="w-full max-w-sm gap-4 py-8 shadow-lg shadow-primary/5">
        <CardHeader className="gap-3 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground"><GraduationCap className="size-6" /></span>
          <CardTitle className="text-2xl tracking-tight">Language Lab</CardTitle>
          <CardDescription>与浏览器插件共用同一账号，继续你的学习旅程。</CardDescription>
        </CardHeader>
        <CardContent>
          {mode === 'code' ? (
            <form onSubmit={onCodeSubmit} className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="login-email" className="text-base font-medium">邮箱</label>
                <Input id="login-email" type="email" required autoComplete="email" placeholder="name@example.com" value={email} onChange={(e) => changeEmail(e.target.value)} disabled={codeSubmitting} />
              </div>
              {codeSent && (
                <div className="space-y-2">
                  <label htmlFor="login-code" className="text-base font-medium">验证码</label>
                  <Input id="login-code" inputMode="numeric" autoComplete="one-time-code" maxLength={10} placeholder="邮箱中的数字验证码" value={code} onChange={(e) => setCode(e.target.value)} disabled={verifyingCode} autoFocus />
                </div>
              )}
              <Button type="submit" disabled={codeSubmitting} className="w-full"><Sparkles />{verifyingCode ? '验证中…' : sendingCode ? '发送中…' : codeSent ? '验证并登录' : '发送验证码'}</Button>
              {codeSent && (
                <Button variant="link" type="button" disabled={codeSubmitting || cooldown > 0} onClick={() => void sendCode()} className="w-full text-sm">
                  {cooldown > 0 ? `${cooldown} 秒后可重新发送` : '重新发送验证码'}
                </Button>
              )}
              <Button variant="link" type="button" onClick={() => changeMode('password')} disabled={codeSubmitting} className="w-full text-sm">使用密码登录或注册</Button>
              {message && <p role="status" className={`text-center text-sm [overflow-wrap:anywhere] ${messageIsError ? 'text-destructive' : 'text-muted-foreground'}`}>{message}</p>}
            </form>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="space-y-2">
                <label htmlFor="login-email" className="text-base font-medium">邮箱</label>
                <Input id="login-email" type="email" required autoComplete="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </div>
              <div className="space-y-2">
                <label htmlFor="login-password" className="text-base font-medium">密码</label>
                <Input id="login-password" type="password" required autoComplete={passwordMode === 'signIn' ? 'current-password' : 'new-password'} placeholder="输入密码" value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <Button type="submit" disabled={submitting} className="w-full"><Sparkles />{submitting ? '请稍候…' : passwordMode === 'signIn' ? '登录' : '注册'}</Button>
              <Button variant="link" type="button" onClick={() => { setPasswordMode(passwordMode === 'signIn' ? 'signUp' : 'signIn'); showMessage('', false) }} className="w-full text-sm">
                {passwordMode === 'signIn' ? '没有账号？去注册' : '已有账号？去登录'}
              </Button>
              <Button variant="link" type="button" onClick={() => changeMode('code')} className="w-full text-sm">使用邮箱验证码登录</Button>
              {message && <p role="status" className={`text-center text-sm [overflow-wrap:anywhere] ${messageIsError ? 'text-destructive' : 'text-muted-foreground'}`}>{message}</p>}
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
