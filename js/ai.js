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

/** Der Anthropic-Endpunkt – der Schlüssel wird ausschließlich hierhin gesendet (siehe auch CSP connect-src). */
export const API_BASE_URL = 'https://api.anthropic.com';

/** Entfernt API-Schlüssel aus Texten (Fehlermeldungen, Logs). */
export function redactSecrets(text) {
  return String(text ?? '').replace(/sk-ant-[A-Za-z0-9_-]+/g, 'sk-ant-***');
}

/** Fehler für die Konsole: nur Art und (geschwärzte) Meldung – nie das ganze Objekt mit Anfrage-Details. */
export function logAiError(where, err) {
  console.warn(where, err && err.kind ? `[${err.kind}]` : '', redactSecrets(err && err.message ? err.message : err));
}

export class AiError extends Error {
  constructor(message, { kind = 'unknown', cause } = {}) {
    super(redactSecrets(message));
    this.kind = kind; // 'nokey' | 'auth' | 'offline' | 'ratelimit' | 'overloaded' | 'refusal' | 'truncated' | 'badrequest' | 'aborted' | 'unknown'
    this.cause = cause;
  }
}

/**
 * Ruft Claude auf (Messages API).
 * Ohne `schema` wird gestreamt und die fertige Nachricht abgewartet (finalMessage): Ein ganzer Plan mit Denkphase
 * kann mehrere Minuten dauern – nicht-streamend kämen die Antwort-Header erst ganz am Ende, sodass Zeitlimits
 * (SDK, iOS-Netzwerk, Mobilfunk) die Anfrage abbrechen und das SDK sie kostenpflichtig wiederholen würde.
 * Mit `schema` (kurze strukturierte Antworten) bleibt es bei einer normalen Anfrage.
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
  // timeout gilt bis zum Eintreffen der Antwort-Header (beim Streamen also nur für den Verbindungsaufbau).
  // baseURL fest: nie über Umgebungsvariablen o. Ä. umleitbar. logLevel 'off': das SDK protokolliert keine Anfragen.
  const client = new Anthropic({
    apiKey, baseURL: API_BASE_URL, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: schema ? 180_000 : 300_000, logLevel: 'off',
  });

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
    if (schema) {
      res = await client.beta.messages.create(params, { signal });
    } else {
      // Streamen + fertige Nachricht: Inhalte (thinking, tool_use, fallback …) kommen vollständig zurück.
      res = await client.beta.messages.stream(params, { signal }).finalMessage();
    }
  } catch (err) {
    throw toAiError(err, sdk);
  }

  if (res.stop_reason === 'refusal') {
    throw new AiError('Claude hat diese Anfrage abgelehnt. Bitte formuliere sie etwas anders.', { kind: 'refusal' });
  }
  if (res.stop_reason === 'model_context_window_exceeded') {
    throw new AiError('Das Gespräch ist zu lang geworden. Bitte beginne ein neues Gespräch.', { kind: 'truncated' });
  }
  if (res.stop_reason === 'max_tokens') {
    throw new AiError('Die Antwort war zu lang und wurde abgeschnitten. Bitte versuche es mit einer kürzeren oder einfacheren Anfrage.', { kind: 'truncated' });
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

const OVERLOADED_MSG = 'Claude ist gerade überlastet. Bitte gleich nochmal versuchen.';
const OFFLINE_MSG = 'Keine Verbindung zu Claude. Bitte Internet prüfen.';

function toAiError(err, sdk) {
  if (err instanceof AiError) return err;
  const is = (name) => sdk[name] && err instanceof sdk[name];
  if (is('APIUserAbortError') || (err && err.name === 'AbortError')) return new AiError('Abgebrochen.', { kind: 'aborted', cause: err });
  // Fehler-Ereignis mitten im Stream: APIError ohne HTTP-Status, aber mit Fehlertyp.
  if (is('APIError') && err.status == null && err.type) {
    if (err.type === 'overloaded_error' || err.type === 'api_error') return new AiError(OVERLOADED_MSG, { kind: 'overloaded', cause: err });
    if (err.type === 'rate_limit_error') return new AiError('Zu viele Anfragen in kurzer Zeit. Bitte einen Moment warten.', { kind: 'ratelimit', cause: err });
    return new AiError(`Fehler von Claude: ${err.apiMessage || err.type}`, { kind: 'unknown', cause: err });
  }
  if (is('AuthenticationError')) return new AiError('Der API-Schlüssel ist ungültig. Bitte im Profil unter „Claude-Trainer“ prüfen.', { kind: 'auth', cause: err });
  if (is('PermissionDeniedError')) return new AiError('Der API-Schlüssel hat keine Berechtigung für dieses Modell.', { kind: 'auth', cause: err });
  if (is('PaymentRequiredError')) return new AiError('Dein Anthropic-Guthaben ist aufgebraucht. Bitte in der Anthropic Console aufladen.', { kind: 'auth', cause: err });
  if (is('RateLimitError')) return new AiError('Zu viele Anfragen in kurzer Zeit. Bitte einen Moment warten.', { kind: 'ratelimit', cause: err });
  if (is('OverloadedError') || is('InternalServerError') || is('GatewayTimeoutError') || is('ServiceUnavailableError')) return new AiError(OVERLOADED_MSG, { kind: 'overloaded', cause: err });
  if (is('APIConnectionTimeoutError')) return new AiError('Zeitüberschreitung – die Verbindung ist zu langsam.', { kind: 'offline', cause: err });
  if (is('APIConnectionError')) return new AiError(OFFLINE_MSG, { kind: 'offline', cause: err });
  if (is('BadRequestError')) return new AiError('Anfrage wurde abgelehnt: ' + (err.apiMessage || err.message || 'ungültige Anfrage'), { kind: 'badrequest', cause: err });
  if (is('APIError')) return new AiError(`Fehler von Claude (${err.status ?? '?'}): ${err.apiMessage || err.message}`, { kind: 'unknown', cause: err });
  // Abbruch der Verbindung beim Lesen des Streams (iOS: „Load failed“, z. B. App im Hintergrund / Funkloch).
  if (/load failed|networkerror|network error|failed to fetch|network connection was lost|internet connection appears/i.test(err?.message || '')) {
    return new AiError(OFFLINE_MSG, { kind: 'offline', cause: err });
  }
  // Sonstige SDK-Fehler (z. B. unvollständiger Stream, nicht lesbares Werkzeug-JSON): englische Meldung nicht zeigen.
  if (is('AnthropicError')) {
    logAiError('[ai]', err);
    return new AiError('Die Antwort von Claude kam unvollständig an. Bitte erneut versuchen.', { kind: 'unknown', cause: err });
  }
  return new AiError(err?.message || 'Unbekannter Fehler', { kind: 'unknown', cause: err });
}
