import { db, publicUser, getWallet } from './db.js';
import { connectionView } from './deriv-oauth.js';

export function sessionPayload(user) {
  if (!user) return { user: null, wallet: null, deriv: null };
  const wallet = getWallet(user.id);
  const derivRow = db.prepare('SELECT * FROM deriv_connections WHERE user_id = ?').get(user.id) || null;
  return {
    user: publicUser(user),
    wallet,
    deriv: connectionView(derivRow),
  };
}
