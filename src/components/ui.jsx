import React, { useEffect, useId, useMemo, useRef } from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Inbox, Loader2, X } from 'lucide-react';

export function Spinner({ size = 16, className = '' }) {
  return <Loader2 size={size} className={`spin ${className}`} aria-hidden="true" />;
}

export function Brand({ sub = 'Home of Automation', compact = false }) {
  return (
    <span className="brand">
      <span className="brand-mark" aria-hidden="true">DF</span>
      {!compact && (
        <span className="brand-copy">
          <p className="brand-name">DigitFlow Pro</p>
          <p className="brand-sub">{sub}</p>
        </span>
      )}
    </span>
  );
}

export function Panel({ title, subtitle, icon: Icon, actions, children, className = '', bodyClassName = 'panel-body', glow = false }) {
  return (
    <section className={`panel ${glow ? 'glow' : ''} ${className}`}>
      {(title || actions) && (
        <header className="panel-head">
          <div>
            {title && (
              <h2 className="panel-title">
                {Icon && <Icon size={15} aria-hidden="true" />}
                {title}
              </h2>
            )}
            {subtitle && <p className="panel-sub">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 flex-wrap">{actions}</div>}
        </header>
      )}
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function StatTile({ label, value, sub, tone = '', icon: Icon }) {
  return (
    <div className="stat-tile">
      <div className="kicker">
        {Icon && <Icon size={12} aria-hidden="true" />}
        {label}
      </div>
      <strong className={`${tone} ${String(value).length > 11 ? 'sm' : ''}`}>{value}</strong>
      {sub && <small>{sub}</small>}
    </div>
  );
}

export function Field({ label, hint, children, htmlFor }) {
  return (
    <label className="field" htmlFor={htmlFor}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

export function Segmented({ options, value, onChange, ariaLabel = 'Options' }) {
  return (
    <div className="seg" role="group" aria-label={ariaLabel}>
      {options.map((option) => {
        const key = option.value ?? option;
        const label = option.label ?? option;
        return (
          <button
            key={key}
            type="button"
            className={value === key ? 'active' : ''}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function StatusBadge({ status }) {
  const cls = status === 'won' ? 'badge-live' : status === 'lost' ? 'badge-fall' : status === 'sold' ? 'badge-info' : 'badge-primary';
  return <span className={`badge ${cls}`}>{status || 'open'}</span>;
}

export function FeedBadge({ mode }) {
  if (mode === 'live') return <span className="badge badge-live"><i className="dot" /> Live feed</span>;
  if (mode === 'sim') return <span className="badge badge-sim"><i className="dot" /> Simulated</span>;
  return <span className="badge badge-info"><Spinner size={10} /> Connecting</span>;
}

export function PriceChart({ ticks = [], mode = 'line', accent = '#00c5ec', height = 280, candles = false }) {
  const uid = useId().replace(/:/g, '');
  const data = useMemo(() => ticks.slice(-90), [ticks]);
  const candleData = useMemo(() => (candles ? ticks.slice(-100) : []), [ticks, candles]);
  const gradientId = `chart-fill-${uid}`;

  const line = useMemo(() => {
    if (!data.length) return null;
    const values = data.map((t) => Number(t.quote));
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const w = 760;
    const h = 260;
    const pad = 10;
    const points = data.map((t, i) => {
      const x = pad + (i / Math.max(1, data.length - 1)) * (w - pad * 2);
      const y = h - pad - ((Number(t.quote) - min) / range) * (h - pad * 2);
      return [x, y];
    });
    const d = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
    const area = `${d} L${points.at(-1)[0].toFixed(2)},${h - pad} L${points[0][0].toFixed(2)},${h - pad} Z`;
    return { d, area, w, h, min, max, points };
  }, [data]);

  const candleRects = useMemo(() => {
    if (!candles || !candleData.length) return [];
    const groups = [];
    const size = Math.max(2, Math.ceil(candleData.length / 45));
    for (let i = 0; i < candleData.length; i += size) {
      const group = candleData.slice(i, i + size);
      if (!group.length) continue;
      const values = group.map((g) => Number(g.quote));
      groups.push({ open: values[0], close: values.at(-1), high: Math.max(...values), low: Math.min(...values) });
    }
    const min = Math.min(...groups.map((g) => g.low));
    const max = Math.max(...groups.map((g) => g.high));
    const range = max - min || 1;
    const w = 760;
    const h = 260;
    const pad = 10;
    const slot = (w - pad * 2) / groups.length;
    const candleW = Math.max(2, slot * 0.58);
    return groups.map((g, i) => {
      const x = pad + i * slot + (slot - candleW) / 2;
      const y = (v) => h - pad - ((v - min) / range) * (h - pad * 2);
      const up = g.close >= g.open;
      return {
        x, candleW, up,
        bodyY: Math.min(y(g.open), y(g.close)),
        bodyH: Math.max(1.5, Math.abs(y(g.open) - y(g.close))),
        wickY: y(g.high),
        wickH: Math.max(1, y(g.low) - y(g.high)),
      };
    });
  }, [candleData, candles]);

  if (!data.length) {
    return <div className="chart-empty"><Inbox size={18} /><span>Waiting for ticks…</span></div>;
  }

  return (
    <div className="chart-svg-wrap" style={{ height }}>
      <svg viewBox="0 0 760 260" preserveAspectRatio="none" role="img" aria-label="Live price chart">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accent} stopOpacity="0.26" />
            <stop offset="100%" stopColor={accent} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.2, 0.4, 0.6, 0.8].map((p) => (
          <line key={p} x1="0" y1={260 * p} x2="760" y2={260 * p} stroke="rgba(145,160,181,.09)" strokeWidth="1" />
        ))}
        {mode === 'line' || !candles ? (
          <>
            <path d={line.area} fill={`url(#${gradientId})`} />
            <path d={line.d} fill="none" stroke={accent} strokeWidth="1.8" vectorEffect="non-scaling-stroke" />
            <circle cx={line.points.at(-1)[0]} cy={line.points.at(-1)[1]} r="3.5" fill={accent} />
          </>
        ) : candleRects.map((c, i) => (
          <g key={i}>
            <line x1={c.x + c.candleW / 2} y1={c.wickY} x2={c.x + c.candleW / 2} y2={c.wickY + c.wickH} stroke={c.up ? '#00c786' : '#f94047'} strokeWidth="1" opacity="0.7" />
            <rect x={c.x} y={c.bodyY} width={c.candleW} height={c.bodyH} rx="0.5" fill={c.up ? '#00c786' : '#f94047'} opacity="0.85" />
          </g>
        ))}
      </svg>
      {mode === 'line' && (
        <div className="chart-axis">
          <span>{line.min.toFixed(2)}</span>
          <span>{line.max.toFixed(2)}</span>
        </div>
      )}
    </div>
  );
}

export function DigitBars({ stats, compact = false }) {
  const pct = stats?.digitPct || Array(10).fill(0.1);
  const max = Math.max(...pct);
  return (
    <div className={`digit-row ${compact ? 'compact' : ''}`}>
      {pct.map((value, digit) => {
        const hot = value === max && value > 0.1;
        const last = stats?.lastDigit === digit;
        return (
          <div className="digit-cell" key={digit} title={`${digit} appears ${(value * 100).toFixed(1)}% of the sample`}>
            <span className={`digit-pct ${last ? 'info' : ''}`}>{(value * 100).toFixed(0)}%</span>
            <div className="digit-bar-track">
              <div
                className={`digit-bar ${hot ? 'hot' : ''} ${last ? 'last' : ''}`}
                style={{ height: `${Math.max(3, value * 100 * 2.6)}%` }}
              />
            </div>
            <span className={`digit-index ${last ? 'last' : hot ? 'hot' : ''}`}>{digit}</span>
          </div>
        );
      })}
    </div>
  );
}

export function Sparkline({ values = [], color = '#00c786', height = 34 }) {
  if (!values.length) return <div className="sparkline" style={{ height }} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const points = values.map((v, i) => {
    const x = (i / Math.max(1, values.length - 1)) * 100;
    const y = 30 - ((v - min) / range) * 26;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
  return (
    <svg className="sparkline" viewBox="0 0 100 32" preserveAspectRatio="none" style={{ height }} aria-hidden="true">
      <polyline points={points} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Modal({ open, onClose, title, subtitle, icon: Icon, children, footer, maxWidth = 480 }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth }}>
        <div className="modal-head">
          <div>
            <h2>{Icon && <Icon size={16} />}{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog"><X size={15} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function EmptyState({ icon: Icon = Inbox, title = 'Nothing here yet', children }) {
  return (
    <div className="empty-state">
      <Icon size={24} />
      <strong>{title}</strong>
      {children && <div className="mt-1">{children}</div>}
    </div>
  );
}

export function Pnl({ value, children, className = '' }) {
  const n = Number(value || 0);
  const Icon = n >= 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`${n >= 0 ? 'rise' : 'fall'} ${className}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '.2rem' }}>
      <Icon size={13} aria-hidden="true" />
      {children ?? `${n >= 0 ? '+' : ''}$${Math.abs(n).toFixed(2)}`}
    </span>
  );
}

export function RiskNote({ children, tone = 'warning' }) {
  return (
    <div className={`risk-note ${tone}`}>
      <AlertTriangle size={14} aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export function Toggle({ checked, onChange, label, id }) {
  return (
    <label className="toggle-row" htmlFor={id}>
      <span className="toggle">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <i aria-hidden="true" />
      </span>
      {label && <span>{label}</span>}
    </label>
  );
}

export function useClickOutside(ref, handler) {
  const saved = useRef(handler);
  useEffect(() => { saved.current = handler; }, [handler]);
  useEffect(() => {
    const listener = (event) => {
      if (!ref.current || ref.current.contains(event.target)) return;
      saved.current?.(event);
    };
    document.addEventListener('mousedown', listener);
    document.addEventListener('touchstart', listener);
    return () => {
      document.removeEventListener('mousedown', listener);
      document.removeEventListener('touchstart', listener);
    };
  }, [ref]);
}
