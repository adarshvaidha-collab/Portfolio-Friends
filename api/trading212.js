// Read-only link to the owner's Trading 212 accounts.
// Keys live in Vercel environment variables and are never sent to the browser.
// Only the signed-in user whose email matches T212_OWNER_EMAIL gets data back.

const T212 = "https://live.trading212.com/api/v0/equity";
// Public project values, the same ones the web app ships with
const SUPABASE_URL = "https://ckaprfsaaivcreswgppr.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNrYXByZnNhYWl2Y3Jlc3dncHByIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk5NzA2MzMsImV4cCI6MjA5NTU0NjYzM30._qrFkoM6-CQBOH9KgFSa7NxuPncRtISKC09-iNWKD44";
const CACHE_MS = 10000; // Trading 212 allows one account summary request every 5 seconds

let cache = null;

async function getUser(req) {
  const auth = req.headers.authorization || "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(SUPABASE_URL + "/auth/v1/user", {
    headers: { Authorization: auth, apikey: SUPABASE_KEY },
    signal: AbortSignal.timeout(8000),
  });
  return r.ok ? r.json() : null;
}

// "ONDS_US_EQ" -> ONDS; "SSLNl_EQ" -> SSLN on the London Stock Exchange
function parseTicker(id = "") {
  const m = id.match(/^(.+?)(?:_([A-Z]{2}))?_EQ$/);
  if (!m) return { ticker: id };
  if (m[2]) return { ticker: m[1], us: m[2] === "US" };
  const ticker = m[1].replace(/[a-z]$/, "");
  return { ticker, tv: m[1].endsWith("l") ? "LSE:" + ticker : undefined };
}

const basicAuth = ({ key, secret }) => ({ Authorization: "Basic " + Buffer.from(key + ":" + secret).toString("base64") });

async function loadAccount({ acct, key, secret }) {
  const headers = basicAuth({ key, secret });
  const get = async path => {
    const r = await fetch(T212 + path, { headers, signal: AbortSignal.timeout(10000) });
    if (r.status === 401) throw new Error("Trading 212 rejected the API key");
    if (r.status === 403) throw new Error("the API key is missing the Account data or Portfolio permission");
    if (r.status === 429) throw new Error("Trading 212 is limiting requests, try again in a minute");
    if (!r.ok) throw new Error("Trading 212 returned error " + r.status);
    return r.json();
  };
  try {
    const [summary, positions] = await Promise.all([get("/account/summary"), get("/positions")]);
    if (summary.currency !== "GBP") throw new Error("the account isn't in pounds");
    const cash = summary.cash || {};
    return {
      acct,
      cash: (cash.availableToTrade || 0) + (cash.inPies || 0) + (cash.reservedForOrders || 0),
      positions: positions.map(p => ({
        ...parseTicker(p.instrument?.ticker),
        name: p.instrument?.name || "",
        acct,
        shares: p.quantity,
        liveValueGBP: p.walletImpact.currentValue,
        costBasisGBP: p.walletImpact.totalCost,
      })),
    };
  } catch (e) {
    return { acct, cash: 0, positions: [], error: e.name === "TimeoutError" ? "Trading 212 took too long to reply" : e.message };
  }
}

// One page of filled orders, newest first, as trades in the app's own shape
async function loadHistory(account, cursor) {
  const query = new URLSearchParams({ limit: "50", ...(cursor ? { cursor } : {}) });
  const r = await fetch(T212 + "/history/orders?" + query, { headers: basicAuth(account), signal: AbortSignal.timeout(15000) });
  if (r.status === 401) return { code: 502, error: "Trading 212 rejected the API key" };
  if (r.status === 403) return { code: 403, error: "the API key is missing the Orders history permission" };
  if (r.status === 429) return { code: 429, error: "Trading 212 is limiting requests" };
  if (!r.ok) return { code: 502, error: "Trading 212 returned error " + r.status };
  const data = await r.json();
  const next = data.nextPagePath || "";
  return {
    code: 200,
    cursor: new URLSearchParams(next.slice(next.indexOf("?") + 1)).get("cursor") || "",
    trades: (data.items || []).map(i => toTrade(i, account.acct)).filter(Boolean),
  };
}

function toTrade({ order, fill }, acct) {
  // Splits, spin-offs and other corporate actions aren't trades
  if (!order || !fill || (fill.type && fill.type !== "TRADE") || !fill.quantity) return null;
  const shares = Math.abs(fill.quantity);
  const total = Math.abs(fill.walletImpact?.netValue || 0);
  const act = order.side || (fill.quantity < 0 ? "SELL" : "BUY");
  const traded = order.instrument?.currency;
  let price = fill.price, currency = traded;
  if (traded === "GBX") { price = fill.price / 100; currency = "GBP"; }
  else if (traded !== "GBP" && traded !== "USD") { price = total / shares; currency = "GBP"; }
  return {
    id: "t212-" + (fill.id ?? order.id), source: "t212", acct, act, shares, price, currency, total,
    ticker: parseTicker(order.instrument?.ticker || order.ticker).ticker,
    pnl: act === "SELL" ? fill.walletImpact?.realisedProfitLoss ?? null : null,
    date: (fill.filledAt || order.createdAt || "").slice(0, 10),
    at: fill.filledAt || order.createdAt || "",
    notes: "Trading 212",
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  let user;
  try { user = await getUser(req); }
  catch { return res.status(502).json({ error: "Couldn't check your sign-in" }); }
  if (!user) return res.status(401).json({ error: "Sign in first" });

  const env = process.env;
  const accounts = [
    { acct: "ISA", key: env.T212_ISA_KEY, secret: env.T212_ISA_SECRET },
    { acct: "Invest", key: env.T212_INVEST_KEY, secret: env.T212_INVEST_SECRET },
  ].filter(a => a.key && a.secret);
  const owner = (env.T212_OWNER_EMAIL || "").trim().toLowerCase();
  if (!owner || !accounts.length) return res.status(200).json({ status: "not_configured" });
  if (!user.email_confirmed_at || (user.email || "").toLowerCase() !== owner) return res.status(200).json({ status: "not_owner" });

  const { history, cursor } = req.query || {};
  if (history) {
    const account = accounts.find(a => a.acct === history);
    if (!account) return res.status(404).json({ error: "That account isn't linked" });
    try {
      const { code, ...body } = await loadHistory(account, typeof cursor === "string" ? cursor : "");
      return res.status(code).json(body);
    } catch (e) {
      return res.status(502).json({ error: e.name === "TimeoutError" ? "Trading 212 took too long to reply" : "Couldn't read Trading 212's reply" });
    }
  }

  if (!cache || Date.now() - cache.at > CACHE_MS) {
    cache = { at: Date.now(), data: Promise.all(accounts.map(loadAccount)) };
  }
  return res.status(200).json({ status: "linked", accounts: await cache.data });
}
