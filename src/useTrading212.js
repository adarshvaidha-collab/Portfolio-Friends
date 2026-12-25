import { useState, useEffect, useCallback, useRef } from "react";

const POLL_MS = 60000;
const PAGE_GAP_MS = 3100;           // Trading 212 allows 20 history requests a minute
const MAX_PAGES = 200;              // 10,000 orders per account
const FULL_SYNC_MS = 7 * 864e5;     // re-read everything weekly to catch old orders that filled late

const wait = ms => new Promise(r => setTimeout(r, ms));
const readCache = key => {
  try { const c = JSON.parse(localStorage.getItem(key)); return c && Array.isArray(c.trades) ? c : null; }
  catch { return null; }
};
const EMPTY = { status: "loading", accounts: [], stale: false, at: null };

// status: loading | linked | not_configured | not_owner | error
export default function useTrading212(token, userId) {
  const [state, setState] = useState(EMPTY);
  const [orders, setOrders] = useState({});    // { ISA: [trade], Invest: [trade] }
  const [sync, setSync] = useState({ loading: false, count: 0, errors: [] });
  const tokenRef = useRef(token);
  tokenRef.current = token;

  const call = useCallback(async (query = "") => {
    const r = await fetch("/api/trading212" + query, {
      headers: { Authorization: "Bearer " + tokenRef.current },
      signal: AbortSignal.timeout(25000),
    });
    const body = await r.json().catch(() => ({}));
    return { ok: r.ok, code: r.status, body };
  }, []);

  const refresh = useCallback(async () => {
    const forUser = userId;
    try {
      const { ok, body } = await call();
      if (!ok || !body.status) throw new Error();
      setState(s => s.user !== forUser ? s : { user: forUser, status: body.status, accounts: body.accounts || [], at: new Date(), stale: false });
    } catch {
      // Keep the last good figures, but say they're out of date
      setState(s => s.user !== forUser ? s : s.accounts.length ? { ...s, stale: true } : { ...EMPTY, user: forUser, status: "error" });
    }
  }, [call, userId]);

  useEffect(() => {
    setState({ ...EMPTY, user: userId });
    setOrders({});
    setSync({ loading: false, count: 0, errors: [] });
    if (!userId) return;
    refresh();
    const id = setInterval(refresh, POLL_MS);
    return () => clearInterval(id);
  }, [userId, refresh]);

  // Read order history once linked, and again whenever share counts change (i.e. after a trade)
  const signature = state.status === "linked"
    ? state.accounts.filter(a => !a.error).map(a => a.acct + ":" + a.positions.map(p => p.ticker + p.shares).sort().join()).join("|") : "";
  useEffect(() => {
    if (!signature || !userId) return;
    let stop = false;
    const accts = signature.split("|").map(s => s.split(":")[0]);
    const counts = {}, errors = [];

    const syncAccount = async acct => {
      const key = "t212-orders:" + userId + ":" + acct;
      const cached = readCache(key);
      if (cached) setOrders(o => ({ ...o, [acct]: cached.trades }));
      const full = !cached || Date.now() - cached.fullAt > FULL_SYNC_MS;
      const known = new Set(full ? [] : cached.trades.map(t => t.id));
      const found = [];
      let cursor = "", retries = 0;
      for (let page = 0; page < MAX_PAGES;) {
        const { ok, code, body } = await call("?history=" + acct + (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""));
        if (stop) return;
        if (code === 429 && retries++ < 5) { await wait(15000); if (stop) return; continue; }
        if (!ok) throw new Error(body.error || "Trading 212 didn't reply");
        found.push(...body.trades);
        counts[acct] = found.length;
        setSync(s => ({ ...s, count: Object.values(counts).reduce((a, b) => a + b, 0) }));
        cursor = body.cursor;
        page++;
        // Newest first, so a page of trades we already have means the rest is known too
        if (!cursor || (body.trades.length && body.trades.every(t => known.has(t.id)))) { cursor = ""; break; }
        await wait(PAGE_GAP_MS);
        if (stop) return;
      }
      if (cursor) throw new Error("there are more orders than this app can load");
      const byId = new Map([...(full ? [] : cached.trades), ...found].map(t => [t.id, t]));
      const trades = [...byId.values()];
      setOrders(o => ({ ...o, [acct]: trades }));
      try { localStorage.setItem(key, JSON.stringify({ fullAt: full ? Date.now() : cached.fullAt, trades })); } catch { /* storage full: re-read next time */ }
    };

    setSync({ loading: true, count: 0, errors: [] });
    Promise.all(accts.map(a => syncAccount(a).catch(e => errors.push({ acct: a, message: e.name === "TimeoutError" ? "Trading 212 took too long to reply" : e.message }))))
      .then(() => { if (!stop) setSync(s => ({ ...s, loading: false, errors })); });
    return () => { stop = true; };
  }, [signature, userId, call]);

  return { ...state, orders, sync, refresh };
}
