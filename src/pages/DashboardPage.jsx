import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import {
  Activity, Atom, BarChart3, Bell, Bot, BrainCircuit, Braces, CheckCheck, ChevronDown,
  CircleDot, Copy, Crosshair, Gauge, LayoutDashboard, LineChart, Layers, Plane, Radar,
  Rocket, ScanLine, Settings2, ShieldCheck, Sparkles, Timer, Users, Wallet, Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTrading } from '../context/TradingContext';
import { api } from '../lib/api';
import { timeAgo, usd } from '../lib/format';
import { Brand, FeedBadge, Spinner, useClickOutside } from '../components/ui';
import AccountModal from '../components/AccountModal';
import Overview from './tools/Overview';
import BotBuilder from './tools/BotBuilder';
import Charts from './tools/Charts';
import BulkTrader from './tools/BulkTrader';
import TradingBots from './tools/TradingBots';
import FreeBots from './tools/FreeBots';
import OverZeroBot from './tools/OverZeroBot';
import DiffersAI from './tools/DiffersAI';
import SpeedBot from './tools/SpeedBot';
import AutoSignal from './tools/AutoSignal';
import AskAI from './tools/AskAI';
import AnalysisTool from './tools/AnalysisTool';
import RiskCalculator from './tools/RiskCalculator';
import QuantumAnalyzer from './tools/QuantumAnalyzer';
import CopyTrading from './tools/CopyTrading';
import Aviator from './tools/Aviator';
import DTrader from './tools/DTrader';

const TABS = [
  { slug: null, label: 'Dashboard', icon: LayoutDashboard, color: '#8575ff', Component: Overview },
  { slug: 'builder', label: 'Bot Builder', icon: Braces, color: '#8575ff', Component: BotBuilder },
  { slug: 'charts', label: 'Charts', icon: LineChart, color: '#00c5ec', Component: Charts },
  { slug: 'bulk', label: 'Bulk Trader', icon: Layers, color: '#f1b200', Component: BulkTrader },
  { slug: 'trading-bots', label: 'Trading Bots', icon: Bot, color: '#00c786', Component: TradingBots },
  { slug: 'free-bots', label: 'Free Bots', icon: Sparkles, color: '#00c786', Component: FreeBots },
  { slug: 'over-0-bot', label: 'Over 0 Bot', icon: CircleDot, color: '#00c786', Component: OverZeroBot },
  { slug: 'differs-ai', label: 'Differs AI', icon: BrainCircuit, color: '#8575ff', Component: DiffersAI },
  { slug: 'speed-bot', label: 'SpeedBot', icon: Rocket, color: '#f1b200', Component: SpeedBot },
  { slug: 'auto-signal', label: 'Auto Signal', icon: Radar, color: '#00c5ec', Component: AutoSignal },
  { slug: 'ask-ai', label: 'Ask AI to Trade', icon: Sparkles, color: '#8575ff', Component: AskAI },
  { slug: 'analysis', label: 'Analysis Tool', icon: BarChart3, color: '#00c5ec', Component: AnalysisTool },
  { slug: 'risk', label: 'Risk Calculator', icon: Gauge, color: '#f1b200', Component: RiskCalculator },
  { slug: 'quantum', label: 'Quantum Analyzer', icon: Atom, color: '#8575ff', Component: QuantumAnalyzer },
  { slug: 'copy', label: 'Copy Trading', icon: Users, color: '#00c786', Component: CopyTrading },
  { slug: 'aviator', label: 'Aviator', icon: Plane, color: '#f94047', Component: Aviator },
  { slug: 'dtrader', label: 'DTrader', icon: Crosshair, color: '#00c5ec', Component: DTrader },
];

const TITLES = Object.fromEntries(TABS.map((tab) => [tab.slug || 'overview', tab.label]));

export default function DashboardPage() {
  const { tool } = useParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const trading = useTrading();
  const [accountOpen, setAccountOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifLoading, setNotifLoading] = useState(true);
  const notifRef = useRef(null);

  useClickOutside(notifRef, () => setNotifOpen(false));

  const activeSlug = tool || null;
  const tab = TABS.find((item) => item.slug === activeSlug) || (tool ? null : TABS[0]);

  useEffect(() => {
    const label = tab?.label || 'Workspace';
    document.title = `${label} · DigitFlow Pro`;
    return () => { document.title = 'DigitFlow Pro'; };
  }, [tab]);

  const loadNotifications = async () => {
    try {
      const data = await api.get('/notifications');
      setNotifications(data.notifications || []);
    } catch {
      /* silent: the header remains usable if notifications are unavailable */
    } finally {
      setNotifLoading(false);
    }
  };

  useEffect(() => {
    loadNotifications();
    const timer = window.setInterval(loadNotifications, 45_000);
    return () => window.clearInterval(timer);
  }, []);

  const unread = notifications.filter((item) => !item.read).length;

  const markAll = async () => {
    setNotifications((list) => list.map((item) => ({ ...item, read: true })));
    try { await api.post('/notifications/read-all'); } catch { /* optimistic only */ }
  };

  const markOne = async (notification) => {
    if (notification.read) return;
    setNotifications((list) => list.map((item) => (item.id === notification.id ? { ...item, read: true } : item)));
    try { await api.post(`/notifications/${notification.id}/read`); } catch { /* optimistic only */ }
  };

  if (!tab) return <Navigate to="/app" replace />;

  const Tool = tab.Component;

  return (
    <div className="app-shell">
      <div className="app-bg" aria-hidden="true" />

      <header className="app-header">
        <div className="app-header-left">
          <Link to="/app" className="app-mark" aria-label="DigitFlow Pro workspace home">DF</Link>
          <div className="app-brand-copy">
            <p className="name"><BrandName /></p>
            <p className="sub"><span className="live-dot" /> paper desk · {trading.currentMarket.symbol}</p>
          </div>
        </div>

        <div className="app-header-right">
          <div className="header-feed"><FeedBadge mode={trading.feedMode} /></div>
          <div className="balance-chip hide-mobile">
            <Wallet size={13} aria-hidden="true" />
            <span className="label">Balance</span>
            <strong>{usd(trading.walletBalance)}</strong>
          </div>
          <div className="balance-chip hide-mobile">
            <Activity size={13} aria-hidden="true" />
            <span className="label">Session</span>
            <strong className={trading.sessionPnl >= 0 ? 'rise' : 'fall'}>{usd(trading.sessionPnl)}</strong>
          </div>

          <div className="account-menu" ref={notifRef}>
            <button
              type="button"
              className="icon-btn notif-trigger"
              aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
              aria-expanded={notifOpen}
              onClick={() => setNotifOpen((open) => !open)}
            >
              <Bell size={15} />
              {unread > 0 && <span className="notif-count">{unread > 9 ? '9+' : unread}</span>}
            </button>
            {notifOpen && (
              <div className="dropdown notif-menu" role="dialog" aria-label="Notifications">
                <div className="notif-head">
                  <strong>Notifications</strong>
                  <button type="button" className="link-btn" onClick={markAll} disabled={!unread}>
                    <CheckCheck size={12} /> Mark all read
                  </button>
                </div>
                {notifLoading ? (
                  <div className="notif-empty"><Spinner size={14} /> Loading…</div>
                ) : !notifications.length ? (
                  <div className="notif-empty"><Bell size={16} /> No notifications yet. Settlements and account events appear here.</div>
                ) : (
                  notifications.slice(0, 24).map((notification) => (
                    <button
                      type="button"
                      key={notification.id}
                      className={`notif-item ${notification.read ? '' : 'unread'}`}
                      onClick={() => markOne(notification)}
                    >
                      {!notification.read && <span className="notif-dot" aria-hidden="true" />}
                      <span>
                        <strong>{notification.title}</strong>
                        <span>{notification.body}</span>
                        <span className="notif-time">{timeAgo(notification.created_at)}</span>
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="account-menu">
            <button type="button" className="account-trigger" onClick={() => setAccountOpen(true)} aria-label="Open account and workspace settings">
              <span className="avatar">{(auth.user?.name || 'U').slice(0, 1).toUpperCase()}</span>
              <span className="account-trigger-copy hide-mobile">
                <strong>{auth.user?.name}</strong>
                <small>{auth.isAdmin ? 'Administrator' : 'Trader'}</small>
              </span>
              <ChevronDown size={13} className="hide-mobile" />
            </button>
          </div>
        </div>
      </header>

      {trading.feedMode !== 'live' && (
        <div className="feed-banner">
          <div className="feed-banner-inner">
            <Timer size={13} />
            <span>
              {trading.feedMode === 'sim'
                ? 'The public Deriv feed is unavailable, so prices and settlements are running on a clearly-labelled local simulation.'
                : 'Connecting to the public Deriv tick feed. The desk remains usable while the socket negotiates.'}
            </span>
          </div>
        </div>
      )}

      <main className="app-main">
        <nav className="app-tabs" aria-label="Trading tools">
          {TABS.map((item) => {
            const active = item.slug === activeSlug;
            const to = item.slug ? `/app/${item.slug}` : '/app';
            return (
              <Link
                key={item.label}
                to={to}
                className={`tab-btn ${active ? 'active' : ''}`}
                aria-current={active ? 'page' : undefined}
                title={item.label}
                style={active ? { color: item.color, background: `${item.color}16` } : undefined}
              >
                <item.icon size={13} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <section className="tool-area" aria-label={tab.label}>
          <Tool onManage={() => setAccountOpen(true)} />
        </section>
      </main>

      <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} />
    </div>
  );
}

function BrandName() {
  return (
    <span className="brand-inline">
      <span>DigitFlow</span>
      <span className="brand-pro">Pro</span>
    </span>
  );
}
