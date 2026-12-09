// HTTP helpers with timeout + retries. Reused pattern from LongTail Scout
// (longtail-scout/scout/http.mjs), adapted: longer timeout for big OHLCV pulls.
import { FETCH_TIMEOUT_MS, FETCH_RETRIES } from "./config.mjs";

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchOnce(url, opts = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...opts, signal: ctrl.signal });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} ${url} ${body.slice(0, 200)}`);
    }
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

export async function fetchJson(url, opts = {}) {
  let last;
  for (let i = 0; i <= FETCH_RETRIES; i++) {
    try {
      return await fetchOnce(url, opts);
    } catch (e) {
      last = e;
      if (i < FETCH_RETRIES) await sleep(1000 * (i + 1));
    }
  }
  throw last;
}

export async function postJson(url, body, opts = {}) {
  return fetchJson(url, {
    ...opts,
    method: "POST",
    headers: { "content-type": "application/json", ...(opts.headers || {}) },
    body: JSON.stringify(body),
  });
}
