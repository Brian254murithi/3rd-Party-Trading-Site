import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { Brand } from '../components/ui';

export default function NotFoundPage() {
  return (
    <div className="route-loader not-found">
      <Brand sub="Page not found" />
      <div className="not-found-icon"><Compass size={28} /></div>
      <h1>404 — no desk at this address</h1>
      <p className="muted">The page may have moved, or the link may be incomplete.</p>
      <div className="flex items-center gap-2 mt-3">
        <Link className="btn btn-primary" to="/">Back home</Link>
        <Link className="btn btn-outline" to="/app"><ArrowLeft size={14} /> Open terminal</Link>
      </div>
    </div>
  );
}
