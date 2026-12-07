import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight, BarChart3, Bot, BrainCircuit, CheckCircle2, Gauge, Layers3,
  LineChart, Lock, Play, Radar, ShieldCheck, Sparkles, TimerReset, Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Brand, RiskNote, Spinner } from '../components/ui';

const SCENES = [
  { image: '/assets/hero.jpg', label: 'Live Deriv market feed', word: 'Signal over noise' },
  { image: '/assets/trading-scene-02.jpg', label: 'Digit pressure engine', word: 'Read every digit' },
  { image: '/assets/trading-scene-03.jpg', label: 'Automation with guardrails', word: 'Bots that obey risk' },
  { image: '/assets/trading-scene-04.jpg', label: 'Multi-market scanner', word: 'One desk, ten markets' },
  { image: '/assets/trading-scene-05.jpg', label: 'Manual order ticket', word: 'Trade the tick' },
  { image: '/assets/trading-scene-06.jpg', label: 'Copy trading research', word: 'Follow a process' },
  { image: '/assets/trading-scene-07.jpg', label: 'Deep digit analysis', word: 'Audit the edge' },
  { image: '/assets/trading-scene-08.jpg', label: 'Aviator simulator', word: 'Exit before the crash' },
  { image: '/assets/trading-scene-09.jpg', label: 'Local strategy copilot', word: 'Ask, parse, execute' },
  { image: '/assets/trading-scene-10.jpg', label: 'Responsive workspace', word: 'Your desk, everywhere' },
];

const CANDLES = [18, 36, 27, 52, 44, 67, 58, 80, 70, 92, 83, 100, 88, 96];

function BootSequence({ onDone }) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const next = Math.min(100, Math.round((elapsed / 1550) * 100));
      setProgress(next);
      if (next >= 100) {
        window.clearInterval(timer);
        window.setTimeout(onDone, 260);
      }
    }, 55);
    return () => window.clearInterval(timer);
  }, [onDone]);

  return (
    <div className={`landing-loader ${progress >= 100 ? 'done' : ''}`} aria-hidden={progress >= 100}>
      <div className="loader-inner">
        <div className="loader-brand">
          <span className="mark">DF</span>
          <div>
            <p>DigitFlow Pro</p>
            <p>Home of Automation</p>
          </div>
        </div>
        <div className="loader-candles" aria-hidden="true">
          {CANDLES.map((height, index) => (
            <span className="loader-candle-wrap" key={index}>
              <i className="loader-wick" style={{ height: `${height + 8}%`, background: index % 4 === 3 ? 'rgba(249,64,71,.5)' : undefined }} />
              <i
                className={`loader-candle ${index % 4 === 3 ? 'fall' : ''}`}
                style={{ height: `${height}%`, animationDelay: `${index * 45}ms` }}
              />
            </span>
          ))}
          <i className="loader-scan" />
        </div>
        <div className="loader-status">
          <div>
            <small>System boot</small>
            <h2>{progress < 40 ? 'Connecting to market feed' : progress < 78 ? 'Calibrating digit pressure' : 'Arming the terminal'}</h2>
          </div>
          <span className="pct mono">{String(progress).padStart(3, '0')}%</span>
        </div>
        <div className="loader-progress"><i style={{ width: `${progress}%` }} /></div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const auth = useAuth();
  const [booting, setBooting] = useState(() => {
    try { return sessionStorage.getItem('dfp_booted') !== '1'; } catch { return true; }
  });
  const [scene, setScene] = useState(0);
  const [demoBusy, setDemoBusy] = useState(false);

  useEffect(() => {
    if (booting) return undefined;
    const timer = window.setInterval(() => setScene((value) => (value + 1) % SCENES.length), 6200);
    return () => window.clearInterval(timer);
  }, [booting]);

  const finishBoot = () => {
    try { sessionStorage.setItem('dfp_booted', '1'); } catch { /* ignore */ }
    setBooting(false);
  };

  const openTerminal = () => navigate(auth.isAuthenticated ? '/app' : '/register');

  const openDemo = async () => {
    if (demoBusy) return;
    if (auth.isAuthenticated) {
      navigate('/app');
      return;
    }
    setDemoBusy(true);
    try {
      await auth.demo();
      toast.success('Your $10,000 paper desk is ready.', 'Demo workspace');
      navigate('/app');
    } catch (err) {
      toast.error(err.message, 'Could not open demo');
    } finally {
      setDemoBusy(false);
    }
  };

  const activeScene = SCENES[scene];
  const terminalHref = auth.isAuthenticated ? '/app' : '/login';
  const stats = useMemo(() => [
    { value: '10', label: 'Live volatility markets' },
    { value: '17', label: 'Desk tools' },
    { value: '1s', label: 'Fastest tick cycle' },
  ], []);

  return (
    <>
      {booting && <BootSequence onDone={finishBoot} />}
      <div className="landing">
        <section className="landing-hero">
          {SCENES.map((item, index) => (
            <img
              key={item.image}
              src={item.image}
              alt=""
              aria-hidden="true"
              loading={index === 0 ? 'eager' : 'lazy'}
              className={`landing-scene ${index === scene ? 'active' : ''}`}
            />
          ))}
          <div className="hero-shade" />
          <div className="hero-grid" />

          <header className="site-header">
            <Link to="/" aria-label="DigitFlow Pro home"><Brand /></Link>
            <nav className="site-nav" aria-label="Main navigation">
              <a href="#platform">Platform</a>
              <a href="#flow">How it works</a>
              <a href="#risk">Risk</a>
            </nav>
            <div className="header-actions">
              {auth.isAuthenticated ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate('/app')}>Open terminal</button>
              ) : (
                <>
                  <Link className="btn btn-ghost btn-sm" to="/login">Sign in</Link>
                  <Link className="btn btn-primary btn-sm" to="/register">Create account</Link>
                </>
              )}
            </div>
          </header>

          <div className="hero-content">
            <div className="hero-copy">
              <div className="eyebrow">
                <span className="ping-wrap"><i /></span>
                {activeScene.label}
              </div>
              <h1 className="hero-title">
                Trade the tick.<br />
                <span>Automate</span> the edge.
              </h1>
              <p className="hero-lead">
                DigitFlow Pro turns live Deriv volatility movement into readable signals,
                automated strategies and controlled paper execution — all from one focused terminal.
              </p>
              <div className="hero-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={openTerminal}>
                  Launch terminal <ArrowRight size={16} />
                </button>
                <button type="button" className="btn btn-outline btn-lg" onClick={openDemo} disabled={demoBusy}>
                  {demoBusy ? <Spinner size={15} /> : <Play size={15} />}
                  {demoBusy ? 'Preparing desk…' : 'Open instant demo'}
                </button>
              </div>
              <div className="hero-stats">
                {stats.map((item) => (
                  <div className="hero-stat" key={item.label}>
                    <strong>{item.value}</strong>
                    <span>{item.label}</span>
                  </div>
                ))}
              </div>
              <div className="scene-caption" aria-live="polite">
                <span className="mono">SCENE {String(scene + 1).padStart(2, '0')}</span>
                <strong>{activeScene.word}</strong>
              </div>
            </div>
          </div>

          <div className="scene-dots" aria-label="Hero scenes">
            {SCENES.map((item, index) => (
              <button
                type="button"
                key={item.image}
                className={`scene-dot ${index === scene ? 'active' : ''}`}
                aria-label={item.label}
                aria-pressed={index === scene}
                onClick={() => setScene(index)}
              />
            ))}
          </div>
          <div className="hero-engine"><span className="dot" style={{ background: '#00c786' }} /> Public Deriv feed · paper execution</div>
        </section>

        <section className="landing-section tinted" id="flow">
          <div className="section-inner flow-layout">
            <div>
              <span className="flow-label">The signal engine</span>
              <h2 className="flow-title">From raw ticks to a decision you can audit.</h2>
              <p className="flow-copy">
                Every tool reads the same public market stream. The terminal turns recent ticks into
                digit pressure, direction bias, ranked edges and settlement data — then explains the
                order it is about to place.
              </p>
              <div className="flow-points">
                <span><CheckCircle2 size={14} /> No hidden signals</span>
                <span><CheckCircle2 size={14} /> Paper execution by default</span>
                <span><CheckCircle2 size={14} /> Every action logged</span>
              </div>
            </div>
            <div className="flow-cards">
              <article className="flow-card">
                <div className="flow-card-top"><Gauge size={20} /><span>01 / DETECT</span></div>
                <h3>Measure the sample</h3>
                <p>Last-digit frequency, rise ratio, streaks, momentum and parity pressure update with every incoming tick.</p>
              </article>
              <article className="flow-card">
                <div className="flow-card-top"><Radar size={20} /><span>02 / RANK</span></div>
                <h3>Find the strongest edge</h3>
                <p>Rise/Fall, Over/Under, Matches/Differs and Even/Odd are scored against your threshold and ranked side by side.</p>
              </article>
              <article className="flow-card">
                <div className="flow-card-top"><ShieldCheck size={20} /><span>03 / CONTROL</span></div>
                <h3>Automate with guardrails</h3>
                <p>Stake, martingale ceiling, take profit, stop loss and a one-position lock keep every bot inside its mandate.</p>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-section" id="platform">
          <div className="section-inner">
            <div className="section-center">
              <span className="flow-label">Built for the desk</span>
              <h2 className="flow-title center">Seventeen tools. One shared market truth.</h2>
              <p className="flow-copy center">
                Move from analysis to a manual ticket or an automated engine without re-learning the interface.
              </p>
            </div>
            <div className="platform-grid">
              <article className="feature-card">
                <span className="feature-icon"><LineChart size={18} /></span>
                <h3>Charts &amp; depth</h3>
                <p>Live line and candle views with digit distribution, tick tape and momentum context.</p>
              </article>
              <article className="feature-card">
                <span className="feature-icon"><Bot size={18} /></span>
                <h3>Bot suite</h3>
                <p>Momentum, parity, over/under, differs and speed engines with independent P/L and logs.</p>
              </article>
              <article className="feature-card">
                <span className="feature-icon"><BrainCircuit size={18} /></span>
                <h3>Strategy builder</h3>
                <p>Compose signal, risk and execution blocks, inspect the XML, and save it to your account.</p>
              </article>
              <article className="feature-card">
                <span className="feature-icon"><Layers3 size={18} /></span>
                <h3>Copy research</h3>
                <p>Compare public-style strategy desks, allocate paper capital and pause a copy in one click.</p>
              </article>
              <article className="feature-card">
                <span className="feature-icon"><TimerReset size={18} /></span>
                <h3>Speed &amp; Aviator</h3>
                <p>One-tick engines on the 1s indices plus a crash-multiplier simulator with manual cash-out.</p>
              </article>
              <article className="feature-card">
                <span className="feature-icon"><Wallet size={18} /></span>
                <h3>Persistent workspace</h3>
                <p>Wallet, trades, strategies, notifications and Deriv account links survive a refresh.</p>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-section tinted">
          <div className="section-inner">
            <div className="cta-row">
              <div>
                <div className="cta-kicker"><BarChart3 size={14} /> Ready when you are</div>
                <h2 className="cta-title">Bring your process. We will bring the ticks.</h2>
                <p className="flow-copy">Start with $10,000 in paper funds, connect a Deriv account for read-only verification, or build a strategy first.</p>
              </div>
              <div className="cta-actions">
                <Link className="btn btn-primary btn-lg" to={terminalHref}>Enter the terminal <ArrowRight size={15} /></Link>
                <Link className="btn btn-outline btn-lg" to="/register">Create free account</Link>
              </div>
            </div>
            <div className="trust-row">
              <span><Lock size={14} /> scrypt password hashing</span>
              <span><ShieldCheck size={14} /> HTTP-only sessions</span>
              <span><Sparkles size={14} /> AES-256-GCM token storage</span>
              <span><CheckCircle2 size={14} /> Paper mode enforced</span>
            </div>
          </div>
        </section>

        <section className="terms-section" id="risk">
          <div className="terms-inner">
            <h3>Risk disclosure &amp; terms</h3>
            <div className="terms-body">
              <p>
                DigitFlow Pro is an independent software recreation built for research and demonstration.
                It is not affiliated with, endorsed by, or operated by Deriv. Market data is requested from
                Deriv&apos;s public WebSocket API; order execution in this build is simulated.
              </p>
              <p className="terms-warning">
                <strong>Risk warning.</strong> Derivatives and synthetic indices carry a high level of risk and can
                result in the loss of all invested capital. Past performance, simulated results and model scores do not
                predict future outcomes. Nothing on this platform is financial, investment or tax advice.
              </p>
              <p>
                The default workspace is paper-only. A live execution provider is not enabled in this build, and no
                button on this site should be interpreted as an offer to execute a real-money trade. If you connect a
                Deriv API token, it is used to verify the account and is encrypted at rest; it is never returned to the
                browser.
              </p>
            </div>
          </div>
        </section>

        <footer className="site-footer footer-inner">
          <span>© {new Date().getFullYear()} DigitFlow Pro — independent recreation. Not affiliated with Deriv.</span>
          <span className="footer-links">
            <a href="#risk">Risk disclosure</a>
            <Link to="/login">Sign in</Link>
            <Link to="/start-login">Deriv authorization</Link>
          </span>
        </footer>
      </div>
    </>
  );
}
