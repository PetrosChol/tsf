// The environment handed to checks (and, in M2, to agents) is built from an allowlist,
// never inherited wholesale: no tokens, keys or tsf internals leak into child processes.

const ALLOW: RegExp[] = [
  /^PATH$/,
  /^HOME$/,
  /^USER$/,
  /^LOGNAME$/,
  /^SHELL$/,
  /^TERM$/,
  /^TZ$/,
  /^TMPDIR$/,
  /^LANG$/,
  /^LC_[A-Z_]+$/,
  /^(HTTPS?|NO|ALL)_PROXY$/i,
  /^SSL_CERT_(FILE|DIR)$/,
  /^REQUESTS_CA_BUNDLE$/,
  /^NODE_EXTRA_CA_CERTS$/,
  /^UV_[A-Z_]+$/,
  // Where Claude Code keeps your login and config. Paths, not secrets: without them a moved
  // config dir looks "not signed in" to tsf's agents even though `claude` works (M5).
  /^CLAUDE_CONFIG_DIR$/,
  /^XDG_(CONFIG|DATA|CACHE|STATE)_HOME$/,
  /^XDG_RUNTIME_DIR$/,
];
const NEVER = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|API_?KEY|PRIVATE|^TSF_/i;

export function scrubbedEnv(
  source: NodeJS.ProcessEnv = process.env,
  extra: Record<string, string> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined || NEVER.test(k)) continue;
    if (ALLOW.some((re) => re.test(k))) out[k] = v;
  }
  return { ...out, ...extra };
}
