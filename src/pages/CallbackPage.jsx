import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, KeyRound, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Brand, RiskNote, Spinner } from '../components/ui';

function safeDescription(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 300);
}

export default function CallbackPage() {
  const auth = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const code = params.get('code');
  const state = params.get('state');
  const providerError = params.get('error');
  const providerDescription = params.get('error_description');
  const isOAuthCallback = Boolean(code && state);
  const hasCallbackPayload = Boolean(code || state || providerError);
  const [status, setStatus] = useState(hasCallbackPayload ? 'working' : 'idle');
  const [message, setMessage] = useState('');
  const ran = useRef(false);

  useEffect(() => {
    if (ran.current) return;
    if (!hasCallbackPayload) return;
    ran.current = true;

    // Remove the single-use authorization code and state from the visible URL and history.
    window.history.replaceState({}, '', '/callback');

    if (providerError) {
      setStatus('error');
      setMessage(
        providerError === 'access_denied'
          ? 'Deriv authorization was cancelled. You can start again when you are ready.'
          : safeDescription(providerDescription) || `Deriv returned an authorization error (${safeDescription(providerError)}).`,
      );
      return;
    }

    if (code && !state) {
      setStatus('error');
      setMessage('The Deriv callback is missing its OAuth state value. Start the connection again.');
      return;
    }
    if (state && !code) {
      setStatus('error');
      setMessage('The Deriv callback is missing its authorization code. Start the connection again.');
      return;
    }

    if (isOAuthCallback) {
      auth.completeDerivOAuth(code, state)
        .then((payload) => {
          setStatus('success');
          toast.success(`Authorized ${payload.deriv?.loginid || 'Deriv account'}.`, 'Deriv connected');
          window.setTimeout(() => navigate('/app', { replace: true }), 850);
        })
        .catch((err) => {
          setStatus('error');
          setMessage(err.message || 'Could not complete the Deriv OAuth exchange.');
        });
      return;
    }
  }, [auth, code, hasCallbackPayload, isOAuthCallback, navigate, providerDescription, providerError, state, toast]);

  const retry = () => {
    if (auth.derivOAuth?.configured) {
      auth.startDerivOAuth();
      return;
    }
    navigate('/start-login');
  };

  return (
    <div className="auth-page callback-page">
      <main className="auth-form-side">
        <div className="auth-card">
          <Link to="/" className="auth-back"><ArrowLeft size={14} /> Back to overview</Link>
          <div className="flex items-center gap-3 mb-3"><Brand sub="Authorization callback" /></div>

          {status === 'idle' && (
            <>
              <h2><ShieldAlert size={20} /> No callback in progress</h2>
              <p className="sub">
                This page completes Deriv&apos;s OAuth redirect. Open it from the Deriv connection
                button rather than navigating here directly.
              </p>
              {auth.derivOAuth?.configured ? (
                <button type="button" className="btn btn-primary btn-block mt-3" onClick={auth.startDerivOAuth}>
                  <ShieldCheck size={15} /> Continue with Deriv
                </button>
              ) : (
                <RiskNote>
                  Deriv OAuth is not configured on this server. Open the advanced connection options
                  to use a read-only API-token recovery path.
                </RiskNote>
              )}
              <div className="flex flex-col gap-2 mt-3">
                <Link className="btn btn-outline" to="/start-login"><KeyRound size={15} /> Open connection options</Link>
                <Link className="btn btn-ghost" to="/login">Sign in with email</Link>
              </div>
            </>
          )}

          {status !== 'idle' && (
            <>
              <h2>
                {status === 'success' ? <CheckCircle2 size={20} /> : status === 'error' ? <AlertTriangle size={20} /> : <Spinner size={20} />}
                {status === 'success' ? 'Account authorized' : status === 'error' ? 'Authorization failed' : 'Completing Deriv authorization'}
              </h2>
              <p className="sub">
                {status === 'working' && 'Exchanging the one-time code on the server and loading your authorized Deriv accounts…'}
                {status === 'success' && 'Redirecting to your paper terminal.'}
                {status === 'error' && message}
              </p>
              {status === 'error' && (
                <div className="flex flex-col gap-2 mt-3">
                  <button type="button" className="btn btn-primary" onClick={retry}>
                    <ShieldCheck size={15} /> {auth.derivOAuth?.configured ? 'Retry Deriv authorization' : 'Open connection options'}
                  </button>
                  <Link className="btn btn-outline" to="/login">Sign in with email</Link>
                </div>
              )}
              {status === 'error' && (
                <RiskNote tone="info">
                  Authorization codes are single-use and are never logged. If the error repeats, check
                  the server&apos;s OAuth configuration and the redirect URI registered with Deriv.
                </RiskNote>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
