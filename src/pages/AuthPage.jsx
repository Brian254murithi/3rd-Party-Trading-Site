import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Fingerprint, KeyRound, Lock, Mail, ShieldCheck, Sparkles, UserRound } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Brand, RiskNote, Spinner } from '../components/ui';

const TABS = [
  { id: 'login', label: 'Sign in' },
  { id: 'register', label: 'Create account' },
  { id: 'deriv', label: 'Deriv' },
];

export default function AuthPage({ initialTab = 'login' }) {
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [tab, setTab] = useState(initialTab);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [token, setToken] = useState('');
  const [appId, setAppId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const from = location.state?.from || '/app';

  useEffect(() => {
    if (!auth.loading && auth.isAuthenticated) navigate(from, { replace: true });
  }, [auth.loading, auth.isAuthenticated, from, navigate]);

  useEffect(() => {
    setError('');
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (location.pathname === '/register') setTab('register');
    if (location.pathname === '/start-login') setTab('deriv');
    if (location.pathname === '/login') setTab('login');
  }, [location.pathname]);

  const withBusy = async (fn) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const submitLogin = (event) => {
    event.preventDefault();
    withBusy(async () => {
      await auth.login(email.trim(), password);
      toast.success('Signed in. Loading your paper desk.', 'Welcome back');
      navigate(from, { replace: true });
    });
  };

  const submitRegister = (event) => {
    event.preventDefault();
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    withBusy(async () => {
      await auth.register(name.trim(), email.trim(), password);
      toast.success('Account created with a $10,000 paper wallet.', 'You are in');
      navigate('/app', { replace: true });
    });
  };

  const submitDeriv = (event) => {
    event.preventDefault();
    withBusy(async () => {
      const payload = await auth.derivLogin(token.trim(), appId.trim());
      toast.success(`Authorized ${payload.deriv?.loginid || 'Deriv account'}. Execution remains paper-only.`, 'Deriv connected');
      navigate('/app', { replace: true });
    });
  };

  const instantDemo = () => withBusy(async () => {
    await auth.demo();
    toast.success('A temporary paper desk has been created.', 'Instant demo');
    navigate('/app', { replace: true });
  });

  const fillDemo = () => {
    setTab('login');
    setEmail('demo@digitflowpro.local');
    setPassword('Demo12345!');
    setError('');
  };

  return (
    <div className="auth-page">
      <aside className="auth-visual">
        <img src="/assets/trading-scene-04.jpg" alt="Trader reviewing synthetic index charts on a dark terminal" />
        <div className="auth-visual-content">
          <Link to="/" aria-label="Back to DigitFlow Pro home"><Brand sub="Home of Automation" /></Link>
          <div className="auth-quote">
            <div className="eyebrow"><span className="dot" style={{ background: '#00c786' }} /> The desk is live</div>
            <h1>Read the market.<br />Then automate it.</h1>
            <p>
              One workspace for digit analysis, manual paper orders, bot engines and a persistent
              strategy library. Your Deriv connection is verified — your execution stays simulated.
            </p>
            <div className="auth-metrics">
              <div><strong>10</strong><span>markets</span></div>
              <div><strong>17</strong><span>tools</span></div>
              <div><strong>100%</strong><span>paper execution</span></div>
            </div>
          </div>
          <div className="auth-foot-note">
            <ShieldCheck size={14} />
            <span>Sessions are signed, HTTP-only and expire. Passwords are hashed with scrypt.</span>
          </div>
        </div>
      </aside>

      <main className="auth-form-side">
        <div className="auth-card">
          <Link to="/" className="auth-back"><ArrowLeft size={14} /> Back to overview</Link>
          <h2>{tab === 'register' ? 'Create your workspace' : tab === 'deriv' ? 'Connect Deriv' : 'Welcome back'}</h2>
          <p className="sub">
            {tab === 'register'
              ? 'Start with $10,000 in paper funds. No card required.'
              : tab === 'deriv'
                ? 'Authorize your Deriv account with OAuth 2.0. Orders remain paper-only.'
                : 'Sign in to restore your wallet, strategies and open positions.'}
          </p>

          <div className="auth-tabs" role="tablist" aria-label="Authentication method">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`auth-tab ${tab === item.id ? 'active' : ''}`}
                onClick={() => { setTab(item.id); setError(''); }}
              >
                {item.label}
              </button>
            ))}
          </div>

          {error && <div className="auth-error" role="alert">{error}</div>}

          {tab === 'login' && (
            <form className="auth-form" onSubmit={submitLogin}>
              <label className="field">
                <span className="label">Email address</span>
                <span className="input-with-icon">
                  <Mail size={14} />
                  <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </span>
              </label>
              <label className="field">
                <span className="label">Password</span>
                <span className="input-with-icon">
                  <Lock size={14} />
                  <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters" />
                </span>
              </label>
              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
                {busy ? <Spinner size={15} /> : <ArrowRight size={15} />}
                {busy ? 'Signing in…' : 'Sign in to terminal'}
              </button>
              <div className="auth-sep">or</div>
              <div className="auth-demo">
                <button type="button" className="btn btn-outline" onClick={instantDemo} disabled={busy}><Sparkles size={13} /> Instant demo</button>
                <button type="button" className="btn btn-outline" onClick={fillDemo} disabled={busy}><Fingerprint size={13} /> Use demo login</button>
              </div>
              <p className="auth-note">
                Seeded demo: <span className="mono">demo@digitflowpro.local</span> / <span className="mono">Demo12345!</span>.
                Instant demo creates a separate temporary account.
              </p>
            </form>
          )}

          {tab === 'register' && (
            <form className="auth-form" onSubmit={submitRegister}>
              <label className="field">
                <span className="label">Display name</span>
                <span className="input-with-icon">
                  <UserRound size={14} />
                  <input className="input" type="text" autoComplete="name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" />
                </span>
              </label>
              <label className="field">
                <span className="label">Email address</span>
                <span className="input-with-icon">
                  <Mail size={14} />
                  <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
                </span>
              </label>
              <label className="field">
                <span className="label">Password</span>
                <span className="input-with-icon">
                  <Lock size={14} />
                  <input className="input" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8+ characters" />
                </span>
              </label>
              <label className="field">
                <span className="label">Confirm password</span>
                <span className="input-with-icon">
                  <KeyRound size={14} />
                  <input className="input" type="password" autoComplete="new-password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat password" />
                </span>
              </label>
              <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
                {busy ? <Spinner size={15} /> : <CheckCircle2 size={15} />}
                {busy ? 'Creating account…' : 'Create paper workspace'}
              </button>
              <p className="auth-note">By creating an account you accept the risk disclosure. This build never transmits real-money orders.</p>
            </form>
          )}

          {tab === 'deriv' && (
            <div className="auth-form">
              {auth.derivOAuth?.loading && (
                <div className="token-guide">
                  <strong><Spinner size={13} /> Checking the Deriv OAuth configuration…</strong>
                </div>
              )}

              {!auth.derivOAuth?.loading && auth.derivOAuth?.configured && (
                <>
                  <div className="token-guide">
                    <strong>Official OAuth 2.0 authorization</strong>
                    <p className="mt-1">
                      Deriv handles the sign-in and consent screen. This server never receives your Deriv
                      password. The one-time authorization code is exchanged on the backend with PKCE,
                      and the access token is stored encrypted.
                    </p>
                  </div>
                  <button type="button" className="btn btn-primary btn-block btn-lg" onClick={auth.startDerivOAuth}>
                    <ShieldCheck size={15} /> Continue with Deriv
                  </button>
                  <p className="auth-note">
                    Requested scope: <span className="mono">{auth.derivOAuth.scope || 'trade'}</span>.
                    Deriv requires this scope for the read-only accounts endpoint. No live orders are sent.
                  </p>
                  <div className="auth-sep">advanced fallback</div>
                  <details className="oauth-advanced">
                    <summary>Use a Deriv API token instead</summary>
                    <form className="auth-form mt-2" onSubmit={submitDeriv}>
                      <label className="field">
                        <span className="label">Deriv API token or PAT</span>
                        <span className="input-with-icon">
                          <KeyRound size={14} />
                          <input className="input mono" type="password" autoComplete="off" required minLength={8} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste token or pat_..." />
                        </span>
                        <span className="hint">Legacy tokens use Deriv's WebSocket API. A <code>pat_...</code> token uses the REST API and also needs the App ID that issued it. The token is encrypted at rest.</span>
                      </label>
                      {token.trim().startsWith('pat_') && (
                        <label className="field">
                          <span className="label">Deriv App ID</span>
                          <input className="input mono" autoComplete="off" value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="App ID that issued this PAT" />
                          <span className="hint">Required for Personal Access Tokens unless the server has <code>DERIV_PAT_APP_ID</code> configured.</span>
                        </label>
                      )}
                      <button type="submit" className="btn btn-outline btn-block" disabled={busy}>
                        {busy ? <Spinner size={15} /> : <KeyRound size={15} />}
                        {busy ? 'Authorizing with Deriv…' : 'Authorize API token'}
                      </button>
                    </form>
                  </details>
                </>
              )}

              {!auth.derivOAuth?.loading && !auth.derivOAuth?.configured && (
                <>
                  <RiskNote>
                    Deriv OAuth is not configured on this server. Set
                    <strong> DERIV_OAUTH_CLIENT_ID</strong>,
                    <strong> DERIV_OAUTH_CLIENT_SECRET</strong> and
                    <strong> DERIV_OAUTH_REDIRECT_URI</strong> to enable the official flow.
                    An API-token recovery option remains available under advanced settings.
                  </RiskNote>
                  <details className="oauth-advanced">
                    <summary>Advanced: connect an existing API token</summary>
                    <form className="auth-form mt-2" onSubmit={submitDeriv}>
                      <label className="field">
                        <span className="label">Deriv API token or PAT</span>
                        <span className="input-with-icon">
                          <KeyRound size={14} />
                          <input className="input mono" type="password" autoComplete="off" required minLength={8} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste token or pat_..." />
                        </span>
                        <span className="hint">Recovery option only. Legacy tokens use Deriv's WebSocket API. A <code>pat_...</code> token uses the REST API and also needs the App ID that issued it. The token is encrypted at rest.</span>
                      </label>
                      {token.trim().startsWith('pat_') && (
                        <label className="field">
                          <span className="label">Deriv App ID</span>
                          <input className="input mono" autoComplete="off" value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="App ID that issued this PAT" />
                          <span className="hint">Required for Personal Access Tokens unless the server has <code>DERIV_PAT_APP_ID</code> configured.</span>
                        </label>
                      )}
                      <button type="submit" className="btn btn-outline btn-block" disabled={busy}>
                        {busy ? <Spinner size={15} /> : <KeyRound size={15} />}
                        {busy ? 'Authorizing with Deriv…' : 'Authorize API token'}
                      </button>
                    </form>
                  </details>
                </>
              )}

              <RiskNote tone="info">
                Connecting a Deriv account does not enable live trading. This deployment has
                <strong> LIVE_TRADING_ENABLED=false</strong> and keeps every order in paper mode.
              </RiskNote>
              <p className="auth-note">No Deriv account? <button type="button" className="link-btn" onClick={instantDemo}>Open an instant paper demo</button> or <Link to="/login">sign in with email</Link>.</p>
            </div>
          )}

          <p className="auth-bottom">
            {tab === 'login' ? <>New here? <button type="button" className="link-btn" onClick={() => setTab('register')}>Create an account</button></> :
              tab === 'register' ? <>Already have a desk? <button type="button" className="link-btn" onClick={() => setTab('login')}>Sign in</button></> :
                <>Prefer a password? <button type="button" className="link-btn" onClick={() => setTab('login')}>Use email sign-in</button></>}
          </p>
        </div>
      </main>
    </div>
  );
}
