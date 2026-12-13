import { brandLogo } from './lib/logo'
import React, { useState, useEffect } from 'react'
import { supabase } from './lib/supabase'
import GuestApp from './components/GuestApp'
import CustomerPreview from './components/CustomerPreview'
import AdminApp from './components/AdminApp'
import SignupApp from './components/SignupApp'
import PendingApprovalApp from './components/PendingApprovalApp'
import RejectedApp from './components/RejectedApp'
import PausedApp from './components/PausedApp'
import WaitlistApp from './components/WaitlistApp'
import LandingPage from './components/LandingPage'
import PublicMenu from './components/PublicMenu'
import GiftPage from './components/GiftPage'
import SampleMenus from './components/SampleMenus'
import PasswordForm from './components/PasswordForm'
import { isAdminEmail } from './lib/admins'

// Read the reset link's details now, before Supabase signs the user in and tidies up the URL
const linkParams = new URLSearchParams(window.location.hash.slice(1))
const OPENED_RESET_LINK = linkParams.get('type') === 'recovery'
const RESET_LINK_FAILED = linkParams.has('error') && !OPENED_RESET_LINK

function App() {
  const [user, setUser] = useState(null)
  const [approvalStatus, setApprovalStatus] = useState(null)
  const [screen, setScreen] = useState(() => new URLSearchParams(window.location.search).get('join') ? 'signup' : 'landing')
  const [loading, setLoading] = useState(true)
  const [recovering, setRecovering] = useState(OPENED_RESET_LINK)
  const [resetLinkFailed, setResetLinkFailed] = useState(RESET_LINK_FAILED)
  // An admin who is also a customer (Rob) can switch to the ordering side and back
  const [adminView, setAdminView] = useState('admin') // 'admin' | 'customer'
  // An admin in the customer app as one customer: { customer, mode: 'view' | 'order' }, or null
  const [previewCustomer, setPreviewCustomer] = useState(null)

  useEffect(() => {
    if (RESET_LINK_FAILED) window.history.replaceState(null, '', window.location.pathname)

    const checkAuth = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      
      if (session?.user) {
        setUser(session.user)
        const { data } = await supabase
          .from('users')
          .select('approval_status')
          .eq('id', session.user.id)
          .single()
        
        setApprovalStatus(data?.approval_status || 'pending')
      }
      setLoading(false)
    }

    checkAuth()

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      if (session?.user) {
        setUser(session.user)
        // Fetch approval status when user logs in
        const { data } = await supabase
          .from('users')
          .select('approval_status')
          .eq('id', session.user.id)
          .single()
        setApprovalStatus(data?.approval_status || 'pending')
        setScreen('app')
      } else {
        setUser(null)
        // /?join=1 (from the shared menu page) lands straight on the request-to-join form
        setScreen(new URLSearchParams(window.location.search).get('join') ? 'signup' : 'landing')
        setApprovalStatus(null)
      }
    })

    return () => subscription?.unsubscribe()
  }, [])

  const handleLogout = async () => {
    await supabase.auth.signOut()
    setUser(null)
    setApprovalStatus(null)
    setScreen('landing')
  }

  const loadingScreen = <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>Loading...</div>

  // dinnerwithcharles.com/menu: this week's menu for anyone with the link, signed in or not
  if (window.location.pathname.replace(/\/+$/, '') === '/menu') return <PublicMenu />
  // dinnerwithcharles.com/gift: the holiday gift page the ads land on, no sign-in needed
  if (window.location.pathname.replace(/\/+$/, '') === '/gift') return <GiftPage />
  // dinnerwithcharles.com/sample-menus (and the older /menus): a few past weeks, for anyone
  if (['/sample-menus', '/menus'].includes(window.location.pathname.replace(/\/+$/, ''))) return <SampleMenus />

  if (loading) {
    return loadingScreen
  }

  // Opened a password reset link: choose a new password before anything else
  if (recovering && user) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--a-cream)', padding: '40px 20px' }}>
        <div style={{ maxWidth: '440px', margin: '0 auto' }}>
          <img src={brandLogo()} alt="Dinner with Charles" style={{ display: "block", maxWidth: "220px", height: "auto", margin: "0 auto 40px" }} />
          <PasswordForm
            title="Choose a new password"
            intro="You'll use it the next time you sign in."
            submitLabel="Save Password"
            onDone={() => {
              window.history.replaceState(null, '', window.location.pathname)
              setRecovering(false)
            }}
          />
        </div>
      </div>
    )
  }

  // Admins get the dashboard. One with an approved customer profile can also order.
  if (isAdminEmail(user?.email)) {
    const canOrder = approvalStatus === 'approved'
    if (previewCustomer) return <CustomerPreview customer={previewCustomer.customer} mode={previewCustomer.mode} onExit={() => setPreviewCustomer(null)} />
    if (canOrder && adminView === 'customer') {
      return <GuestApp user={user} onLogout={handleLogout} onAdmin={() => setAdminView('admin')} />
    }
    return <AdminApp onLogout={handleLogout} onOrder={canOrder ? () => setAdminView('customer') : null} onPreview={setPreviewCustomer} />
  }

  // Logged in but not admin
  if (user) {
    // Signed in, but we haven't heard yet whether they're approved. Wait, rather than
    // flashing the "under review" screen at someone who is approved.
    if (approvalStatus === null) {
      return loadingScreen
    }
    if (approvalStatus === 'approved') {
      return <GuestApp user={user} onLogout={handleLogout} />
    } else if (approvalStatus === 'paused') {
      return <PausedApp user={user} onLogout={handleLogout} />
    } else if (approvalStatus === 'waitlisted') {
      return <WaitlistApp user={user} onLogout={handleLogout} />
    } else if (approvalStatus === 'rejected') {
      return <RejectedApp user={user} onLogout={handleLogout} onResubmitted={() => setApprovalStatus('pending')} />
    } else {
      return <PendingApprovalApp user={user} onLogout={handleLogout} />
    }
  }

  // Not logged in
  if (screen === 'signup') {
    return <SignupApp onBack={() => setScreen('landing')} />
  }

  // Landing page
  return (
    <>
      <LandingPage onSignIn={() => setScreen('login')} onJoin={() => setScreen('signup')} />
      {(screen === 'login' || resetLinkFailed) && (
        <LoginForm
          onSuccess={() => setScreen('app')}
          onBack={() => { setResetLinkFailed(false); setScreen('landing') }}
          expiredLink={resetLinkFailed}
        />
      )}
    </>
  )
}

function LoginForm({ onSuccess, onBack, expiredLink = false }) {
  const [mode, setMode] = useState(expiredLink ? 'forgot' : 'signin') // 'signin' | 'forgot'
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(expiredLink ? 'That reset link has expired or was already used. Enter your email to get a new one.' : '')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const handleForgot = async (e) => {
    e.preventDefault()
    setError('')
    setSending(true)
    // The link brings them back here, where App shows "Choose a new password"
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    setSending(false)
    if (resetError) {
      setError(resetError.message)
    } else {
      // Same message whether or not the email has an account
      setNotice("If there's an account for that email, a reset link is on its way. Check your inbox and spam folder.")
      setSent(true)
    }
  }

  const handleLogin = async (e) => {
    e.preventDefault()
    setError('')

    const { data, error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password
    })

    if (signInError) {
      setError(signInError.message)
    } else if (data.user) {
      // Best effort: a count of sign-ins for the admin. Never blocks the login.
      supabase.from('user_logins').insert({ user_id: data.user.id, email: data.user.email }).then(() => {}, () => {})
      onSuccess()
    }
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
      <div style={{ background: 'var(--a-surface)', padding: '40px', borderRadius: '12px', maxWidth: '400px', width: '90%' }}>
        <h2 style={{ color: 'var(--a-green)', marginBottom: '24px' }}>{mode === 'forgot' ? 'Reset Password' : 'Sign In'}</h2>

        {mode === 'forgot' ? (
          <form onSubmit={handleForgot}>
            {notice && <p style={{ color: 'var(--a-green)', fontSize: '14px', lineHeight: '1.6', margin: '0 0 16px 0' }}>{notice}</p>}
            {!sent && (
            <>
            <p style={{ color: 'var(--a-muted)', fontSize: '14px', lineHeight: '1.6', margin: '0 0 16px 0' }}>
              Enter the email you signed up with and we'll send you a link to choose a new password.
            </p>
            <input
              type="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={{ width: '100%', padding: '12px', marginBottom: '16px', border: '1px solid var(--a-border)', borderRadius: '6px', boxSizing: 'border-box' }}
              required
            />
            {error && <p style={{ color: 'var(--a-bad-ink)', fontSize: '14px', marginBottom: '16px' }}>{error}</p>}
            <button
              type="submit"
              disabled={sending}
              style={{ width: '100%', padding: '12px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: sending ? 'not-allowed' : 'pointer', fontSize: '16px', fontWeight: '500', marginBottom: '12px', opacity: sending ? 0.6 : 1 }}
            >
              {sending ? 'Sending...' : 'Send Reset Link'}
            </button>
            </>
            )}
            <button
              type="button"
              onClick={() => { setMode('signin'); setError(''); setNotice(''); setSent(false) }}
              style={{ width: '100%', padding: '12px', background: 'var(--a-gold)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: '500' }}
            >
              Back to Sign In
            </button>
          </form>
        ) : (
        <form onSubmit={handleLogin}>
          <input 
            type="email" 
            placeholder="Email" 
            value={email} 
            onChange={(e) => setEmail(e.target.value)} 
            style={{ width: '100%', padding: '12px', marginBottom: '16px', border: '1px solid var(--a-border)', borderRadius: '6px', boxSizing: 'border-box' }}
            required
          />
          
          <div style={{ position: 'relative', marginBottom: '16px' }}>
            <input 
              type={showPassword ? 'text' : 'password'} 
              placeholder="Password" 
              value={password} 
              onChange={(e) => setPassword(e.target.value)} 
              style={{ width: '100%', padding: '12px', border: '1px solid var(--a-border)', borderRadius: '6px', boxSizing: 'border-box' }}
              required
            />
            <button 
              type="button" 
              onClick={() => setShowPassword(!showPassword)} 
              style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--a-muted)' }}
            >
              {showPassword ? '👁️' : '👁️‍🗨️'}
            </button>
          </div>
          
          <button
            type="button"
            onClick={() => { setMode('forgot'); setError('') }}
            style={{ display: 'block', margin: '-4px 0 16px auto', background: 'none', border: 'none', padding: 0, color: 'var(--a-green)', fontSize: '13px', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit' }}
          >
            Forgot password?
          </button>

          {error && <p style={{ color: 'var(--a-bad-ink)', fontSize: '14px', marginBottom: '16px' }}>{error}</p>}
          
          <button 
            type="submit" 
            style={{ width: '100%', padding: '12px', background: 'var(--a-green)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: '500', marginBottom: '12px' }}
          >
            Sign In
          </button>
          
          <button 
            type="button" 
            onClick={onBack} 
            style={{ width: '100%', padding: '12px', background: 'var(--a-gold)', color: 'var(--a-cream)', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px', fontWeight: '500' }}
          >
            Back
          </button>
        </form>
        )}
      </div>
    </div>
  )
}

export default App
