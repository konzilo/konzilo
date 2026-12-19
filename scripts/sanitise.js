// What a gate's report keeps of a log line, an error or an address (ADR 0101): never a token, a
// cookie, a header's value, a one-time code, a query's value, a mail address or a secret the site
// was given, and still the line, the path, the status, an exit code and a commit's first
// characters. Fields are chosen where there are fields; free text goes through these rules, the
// site's own secrets first, by their values.

// Keys whose value is a secret wherever they stand, with `=` or `:`.
const SECRET_KEY = /^(access_token|api_?key|authorization|cookie|csrf|_csrf|i_like_gitea|id_token|otp|passcode|passwd|password|proxy-authorization|refresh_token|secret|session|sessionid|set-cookie|token|x-api-key)$/i;
// Keys of a record that hold headers, cookies or a connection's secrets, left out whole.
const LEFT_OUT = /^(headers|request_headers|resp_headers|cookies?|set-cookie|authorization|proxy-authorization|tls)$/i;

const REDACTED = '[redacted]';

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const textRules = [
  // A header that carries a credential, to the end of its value.
  [/\b(cookie|set-cookie|authorization|proxy-authorization)\b(\s*[:=]\s*)[^\n"]*/gi, (_, key, sign) => `${key}${sign}${REDACTED}`],
  // A credential after its scheme.
  [/\b(Bearer|Basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/g, (_, scheme) => `${scheme} ${REDACTED}`],
  // A key that names a secret, and its value.
  [/\b(access_token|api_?key|csrf|_csrf|i_like_gitea|id_token|otp|passcode|passwd|password|refresh_token|secret|session|sessionid|token|x-api-key)\b(["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;&"'}]+)/gi, (_, key, sign) => `${key}${sign}${REDACTED}`],
  // A query's values, whatever their names, and those of a form's fields, up to the line and column
  // a stack gives after an address.
  [/([?&])([^=&\s#"'?]+)=(?:(?!:\d+(?::\d+)?\)?(?:\s|$))[^&\s#"')])*/g, (_, before, name) => `${before}${name}=…`],
  // A fragment that holds values, as a sign-in's answer does.
  [/#([^\s"'#]*=[^\s"']*)/g, () => '#…'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, () => '[mail]'],
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, () => '[token]'],
  // A long run of hexadecimal digits, a commit's or a token's, to its first eight.
  [/\b([0-9a-f]{8})[0-9a-f]{24,}\b/gi, (_, start) => `${start}…`],
  // A long run of base64 with capitals, small letters and digits, as a key is written.
  [/\b(?=[A-Za-z0-9+]*[A-Z])(?=[A-Za-z0-9+]*[a-z])(?=[A-Za-z0-9+]*\d)[A-Za-z0-9+]{32,}={0,2}/g, () => '[opaque]'],
];

const textOf = (text, secrets) => {
  let kept = String(text);
  for (const secret of [...secrets].filter((one) => typeof one === 'string' && one.length >= 6).sort((a, b) => b.length - a.length)) {
    kept = kept.replace(new RegExp(escaped(secret), 'g'), '[secret]');
  }
  for (const [rule, replace] of textRules) kept = kept.replace(rule, replace);
  return kept;
};

// `value` with every field that holds headers or a secret left out, and every text sanitised.
export function sanitisedValue(value, { secrets = [] } = {}) {
  if (typeof value === 'string') return textOf(value, secrets);
  if (Array.isArray(value)) return value.map((one) => sanitisedValue(one, { secrets }));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, LEFT_OUT.test(key) || SECRET_KEY.test(key) ? REDACTED : sanitisedValue(one, { secrets })]));
}

// `text`, a line at a time: a line that is a JSON record as a record, any other as text.
export function sanitise(text, { secrets = [] } = {}) {
  return String(text).split('\n').map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        return JSON.stringify(sanitisedValue(JSON.parse(trimmed), { secrets }));
      } catch {
        // Not JSON after all: a line of text.
      }
    }
    return textOf(line, secrets);
  }).join('\n');
}

// An address as its host's role among `origins`, { admin: 'http://localhost:51234', … }, else its
// host, and its path, with its query's names and none of its values, and a fragment that holds
// values left out.
export function sanitisedUrl(address, origins = {}) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return sanitise(address);
  }
  const role = Object.entries(origins).find(([, origin]) => {
    try {
      return new URL(origin).host === url.host;
    } catch {
      return false;
    }
  })?.[0] ?? url.hostname;
  const query = [...url.searchParams.keys()].map((name) => `${name}=…`).join('&');
  const fragment = url.hash === '' ? '' : url.hash.includes('=') ? '#…' : url.hash;
  return `${role} ${url.pathname}${query ? `?${query}` : ''}${sanitise(fragment)}`;
}
