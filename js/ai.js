// Anbindung an Claude (Anthropic API) – nur für den optionalen "Direkt in der App"-Modus.
// Ohne API-Schlüssel nutzt der Trainer die Claude-App (siehe views/coach.js).
//
// Der Schlüssel wird ausschließlich lokal (IndexedDB) gespeichert und direkt an
// api.anthropic.com gesendet. Das offizielle SDK liegt gebündelt in vendor/.

import { store } from './store.js';

export const AI_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5 (beste Qualität)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (schneller, günstiger)' },
];

let sdkPromise = null;
function loadSdk() {
  if (!sdkPromise) sdkPromise = import('../vendor/anthropic-sdk.js');
  return sdkPromise;
}

export function hasApiKey() {
  return !!(store.settings().apiKey || '').trim();
}

export class AiError extends Error {
  constructor(message, { kind = 'unknown', cause } = {}) {
    super(message);
    this.kind = kind; // 'nokey' | 'auth' | 'offline' | 'ratelimit' | 'overloaded' | 'refusal' | 'truncated' | 'badrequest' | 'aborted' | 'unknown'
    this.cause = cause;
  }
}

/**
 * Ruft Claude auf (Messages API, nicht-streamend).
 * @param {object} o
 * @param {string|Array} o.system   System-Prompt
 * @param {Array} o.messages        Verlauf im API-Format [{role, content}]
 * @param {Array} [o.tools]         Werkzeuge (z. B. propose_plan)
 * @param {object} [o.schema]       JSON-Schema für strukturierte Ausgabe (output_config.format)
 * @param {string} [o.effort]       'low' | 'medium' | 'high'
 * @param {number} [o.maxTokens]
 * @param {AbortSignal} [o.signal]
 * @returns {Promise<object>} Antwort-Nachricht (BetaMessage). Prüft stop_reason bereits.
 */
export async function callClaude({ system, messages, tools, schema, effort = 'medium', maxTokens = 16000, signal } = {}) {
  const settings = store.settings();
  const apiKey = (settings.apiKey || '').trim();
  if (!apiKey) throw new AiError('Kein API-Schlüssel hinterlegt.', { kind: 'nokey' });
  if (!navigator.onLine) throw new AiError('Keine Internetverbindung. Der Trainer braucht Internet.', { kind: 'offline' });

  const sdk = await loadSdk();
  const Anthropic = sdk.default;
  // dangerouslyAllowBrowser: bewusst – eigener Schlüssel, eigenes Gerät, keine Weitergabe an Dritte.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 180_000 });

  const model = settings.aiModel || 'claude-opus-5-5';
  const params = {
    model,
    max_tokens: maxTokens,
    system,
    messages,
    output_config: { effort },
    // Serverseitiger Fallback, falls ein Sicherheitsfilter fälschlich anschlägt.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  };
  if (schema) params.output_config.format = { type: 'json_schema', schema };
  if (tools && tools.length) params.tools = tools;

  let res;
  try {
    res = await client.beta.messages.create(params, { signal });
  } catch (err) {
    throw toAiError(err, sdk);
  }

  if (res.stop_reason === 'refusal') {
    throw new AiError('Claude hat diese Anfrage abgelehnt. Bitte formuliere sie etwas anders.', { kind: 'refusal' });
  }
  if (res.stop_reason === 'max_tokens') {
    throw new AiError('Die Antwort war zu lang und wurde abgeschnitten. Bitte versuche es mit weniger Trainingstagen oder einer kürzeren Anfrage.', { kind: 'truncated' });
  }
  return res;
}

/** Text aller text-Blöcke einer Antwort. */
export function responseText(res) {
  return (res?.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
}

/** Strukturierte Ausgabe (JSON) aus einer Antwort parsen. */
export function responseJson(res) {
  const text = responseText(res);
  try { return JSON.parse(text); } catch (err) {
    throw new AiError('Die Antwort von Claude konnte nicht gelesen werden. Bitte erneut versuchen.', { kind: 'unknown', cause: err });
  }
}

function toAiError(err, sdk) {
  const is = (name) => sdk[name] && err instanceof sdk[name];
  if (is('APIUserAbortError')) return new AiError('Abgebrochen.', { kind: 'aborted', cause: err });
  if (is('AuthenticationError')) return new AiError('Der API-Schlüssel ist ungültig. Bitte im Profil unter „Claude-Trainer“ prüfen.', { kind: 'auth', cause: err });
  if (is('PermissionDeniedError')) return new AiError('Der API-Schlüssel hat keine Berechtigung für dieses Modell.', { kind: 'auth', cause: err });
  if (is('PaymentRequiredError')) return new AiError('Dein Anthropic-Guthaben ist aufgebraucht. Bitte in der Anthropic Console aufladen.', { kind: 'auth', cause: err });
  if (is('RateLimitError')) return new AiError('Zu viele Anfragen in kurzer Zeit. Bitte einen Moment warten.', { kind: 'ratelimit', cause: err });
  if (is('OverloadedError') || is('InternalServerError') || is('GatewayTimeoutError')) return new AiError('Claude ist gerade überlastet. Bitte gleich nochmal versuchen.', { kind: 'overloaded', cause: err });
  if (is('APIConnectionTimeoutError')) return new AiError('Zeitüberschreitung – die Verbindung ist zu langsam.', { kind: 'offline', cause: err });
  if (is('APIConnectionError')) return new AiError('Keine Verbindung zu Claude. Bitte Internet prüfen.', { kind: 'offline', cause: err });
  if (is('BadRequestError')) return new AiError('Anfrage wurde abgelehnt: ' + (err.message || 'ungültige Anfrage'), { kind: 'badrequest', cause: err });
  if (is('APIError')) return new AiError(`Fehler von Claude (${err.status ?? '?'}): ${err.message}`, { kind: 'unknown', cause: err });
  return new AiError(err?.message || 'Unbekannter Fehler', { kind: 'unknown', cause: err });
}
