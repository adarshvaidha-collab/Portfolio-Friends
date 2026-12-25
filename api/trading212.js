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
  if (m[2]) return { ticker: m[1] };
  const ticker = m[1].replace(/[a-z]$/, "");
  return { ticker, tv: m[1].endsWith("l") ? "LSE:" + ticker : undefined };
}

async function loadAccount({ acct, key, secret }) {
  const headers = { Authorization: "Basic " + Buffer.from(key + ":" + secret).toString("base64") };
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

  if (!cache || Date.now() - cache.at > CACHE_MS) {
    cache = { at: Date.now(), data: Promise.all(accounts.map(loadAccount)) };
  }
  return res.status(200).json({ status: "linked", accounts: await cache.data });
}
