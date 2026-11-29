export const STYLE = `
.focus-card { border:1px solid var(--color-border); border-radius:9px; background:linear-gradient(120deg, var(--color-panel-raised), var(--color-panel)); box-shadow:0 10px 30px var(--color-shadow); }
.focus-kicker { font:600 9.5px var(--font-ui); letter-spacing:.12em; text-transform:uppercase; color:var(--color-accent); }
.focus-mono { font-family:var(--font-mono); }
.focus-btn { display:inline-flex; align-items:center; gap:6px; border:1px solid var(--color-border-strong); border-radius:6px; background:var(--color-panel); color:var(--color-text); font:600 11px var(--font-ui); padding:6px 9px; cursor:pointer; }
.focus-btn:hover { border-color:var(--color-accent); color:var(--color-accent); }
.focus-btn-primary { background:var(--color-accent); border-color:var(--color-accent); color:var(--color-accent-contrast); }
.focus-btn-primary:hover { color:var(--color-accent-contrast); filter:brightness(1.05); }
`;

export function formatTime(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function remaining(data) {
  if (!data?.endsAt) return 0;
  return Math.max(0, data.endsAt - Date.now());
}
