// -- DESIGN: DEEP SPACE PREMIUM --------------------------------
export const D = {
  bg:       "#080B14",
  panel:    "#0D1117",
  panel2:   "#111827",
  panel3:   "#1a2235",
  border:   "#1F2937",
  border2:  "#2D3748",
  glow:     "rgba(99,102,241,0.15)",
  text:     "#F1F5F9",
  text2:    "#CBD5E1",
  text3:    "#64748B",
  text4:    "#374151",
  indigo:   "#6366F1",
  indigoBg: "rgba(99,102,241,0.1)",
  indigoBd: "rgba(99,102,241,0.3)",
  green:    "#10B981",
  greenBg:  "rgba(16,185,129,0.1)",
  greenBd:  "rgba(16,185,129,0.25)",
  red:      "#F43F5E",
  redBg:    "rgba(244,63,94,0.1)",
  redBd:    "rgba(244,63,94,0.25)",
  amber:    "#F59E0B",
  amberBg:  "rgba(245,158,11,0.1)",
  amberBd:  "rgba(245,158,11,0.25)",
  purple:   "#8B5CF6",
  purpleBg: "rgba(139,92,246,0.1)",
  purpleBd: "rgba(139,92,246,0.25)",
  cyan:     "#06B6D4",
  cyanBg:   "rgba(6,182,212,0.1)",
  cyanBd:   "rgba(6,182,212,0.25)",
  s1: "0 1px 3px rgba(0,0,0,0.4)",
  s2: "0 4px 12px rgba(0,0,0,0.5), 0 1px 3px rgba(0,0,0,0.3)",
  s3: "0 8px 24px rgba(0,0,0,0.6), 0 2px 6px rgba(0,0,0,0.4)",
  glow1: "0 0 20px rgba(99,102,241,0.15)",
  mono: "IBM Plex Mono, monospace",
  sans: "Inter, system-ui, sans-serif",
};

export const ACCT_TYPES = ["ISA","Invest","SIPP","GIA","Crypto","Other"];
export const ACCT_COLORS = {ISA:D.green, Invest:D.amber, SIPP:D.cyan, GIA:D.indigo, Crypto:D.purple, Other:D.text3};

export const fmt = (n,d=2) => Math.abs(n).toLocaleString("en-GB",{minimumFractionDigits:d,maximumFractionDigits:d});
export const gbp = n => "£"+fmt(n);
export const gbpD = n => (n<0?"-":"")+gbp(n);
export const pct = n => (n>=0?"+":"")+n.toFixed(2)+"%";
export const FX = 1.3465;
