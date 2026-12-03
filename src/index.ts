import { Chattree, HostApi } from "./chattree";

// ─── Estado Global para Operaciones Asíncronas en WASM ────────────────────
let currentAsyncOp: string = "";

// Contexto de respuesta en curso
let pendingLogicalId: string = "";
let pendingSender: string = "";
let pendingContactKey: string = "";
let pendingMsgBody: string = "";
let pendingPostTime: string = "";
let pendingEventUtcIso: string = "";
let pendingForceReply: bool = false;
let pendingReplyText: string = "";
let pendingReplyIsAi: bool = false;
let pendingPromptTitle: string = "";
let pendingSystemPrompt: string = "";

// Contexto para panel de estado (/autoreply)
let statusListenerEnabled: bool = false;
let statusNoteFound: bool = false;
let statusNoteTitle: string = "";
let statusNoteLength: i32 = 0;
let statusLocalMinutes: i32 = -1;
let activeLang: string = "es";

const PLUGIN_VERSION: string = "3.3.2";
const PRIMARY_NOTE_TITLE: string = "systempromt";
const SECONDARY_NOTE_TITLE: string = "systemprompt";

// ─── Helpers Robustos para JSON en AssemblyScript ──────────────────────────

function escapeJson(value: string): string {
  let parts: Array<string> | null = null;
  let last = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value.charCodeAt(i);
    let esc = "";
    if (ch == 34) esc = '\\"';
    else if (ch == 92) esc = "\\\\";
    else if (ch == 10) esc = "\\n";
    else if (ch == 13) esc = "\\r";
    else if (ch == 9) esc = "\\t";
    else if (ch == 8) esc = "\\b";
    else if (ch == 12) esc = "\\f";
    else if (ch < 32) {
      const hex = ch.toString(16);
      esc = "\\u00" + (hex.length < 2 ? "0" + hex : hex);
    }
    if (esc.length > 0) {
      if (parts === null) parts = new Array<string>();
      if (i > last) parts.push(value.substring(last, i));
      parts.push(esc);
      last = i + 1;
    }
  }
  if (parts === null) return value;
  if (last < value.length) parts.push(value.substring(last));
  return parts.join("");
}

function hexCharToInt(code: i32): i32 {
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return -1;
}

function unescapeJson(raw: string): string {
  if (raw.indexOf("\\") == -1) return raw;
  const parts = new Array<string>();
  let last = 0;
  let i = 0;
  while (i < raw.length) {
    const ch = raw.charCodeAt(i);
    if (ch == 92 && i + 1 < raw.length) {
      const next = raw.charCodeAt(i + 1);
      let rep = "";
      let skip = 2;
      if (next == 34) rep = '"';
      else if (next == 92) rep = "\\";
      else if (next == 47) rep = "/";
      else if (next == 110) rep = "\n";
      else if (next == 114) rep = "\r";
      else if (next == 116) rep = "\t";
      else if (next == 98) rep = "\b";
      else if (next == 102) rep = "\f";
      else if (next == 117 && i + 5 < raw.length) {
        const h1 = hexCharToInt(raw.charCodeAt(i + 2));
        const h2 = hexCharToInt(raw.charCodeAt(i + 3));
        const h3 = hexCharToInt(raw.charCodeAt(i + 4));
        const h4 = hexCharToInt(raw.charCodeAt(i + 5));
        if (h1 >= 0 && h2 >= 0 && h3 >= 0 && h4 >= 0) {
          const codePoint = (h1 << 12) | (h2 << 8) | (h3 << 4) | h4;
          rep = String.fromCharCode(codePoint);
          skip = 6;
        }
      }
      if (rep.length > 0) {
        if (i > last) parts.push(raw.substring(last, i));
        parts.push(rep);
        i += skip;
        last = i;
        continue;
      }
    }
    i++;
  }
  if (last == 0) return raw;
  if (last < raw.length) parts.push(raw.substring(last));
  return parts.join("");
}

function findJsonString(json: string, key: string, fromIndex: i32 = 0): string {
  const keyPattern = '"' + key + '"';
  const keyIdx = json.indexOf(keyPattern, fromIndex);
  if (keyIdx == -1) return "";

  const colonIdx = json.indexOf(":", keyIdx + keyPattern.length);
  if (colonIdx == -1) return "";

  let pos = colonIdx + 1;
  while (pos < json.length) {
    const c = json.charCodeAt(pos);
    if (c != 32 && c != 9 && c != 10 && c != 13) break;
    pos++;
  }
  if (pos >= json.length || json.charCodeAt(pos) != 34) return "";

  const firstQuote = pos;
  let endPos = firstQuote + 1;
  while (endPos < json.length) {
    const c = json.charCodeAt(endPos);
    if (c == 92) {
      endPos += 2;
      continue;
    }
    if (c == 34) {
      return json.substring(firstQuote + 1, endPos);
    }
    endPos++;
  }
  return "";
}

function findJsonBool(json: string, key: string, fromIndex: i32 = 0): bool {
  const keyPattern = '"' + key + '"';
  const keyIdx = json.indexOf(keyPattern, fromIndex);
  if (keyIdx == -1) return false;

  const colonIdx = json.indexOf(":", keyIdx + keyPattern.length);
  if (colonIdx == -1) return false;

  const nextPart = json.substring(colonIdx + 1, colonIdx + 15).trimStart();
  return nextPart.startsWith("true");
}

function findJsonNumberString(json: string, key: string, fromIndex: i32 = 0): string {
  const keyPattern = '"' + key + '"';
  const keyIdx = json.indexOf(keyPattern, fromIndex);
  if (keyIdx == -1) return "";

  const colonIdx = json.indexOf(":", keyIdx + keyPattern.length);
  if (colonIdx == -1) return "";

  let pos = colonIdx + 1;
  while (pos < json.length) {
    const c = json.charCodeAt(pos);
    if (c != 32 && c != 9 && c != 10 && c != 13) break;
    pos++;
  }

  let endPos = pos;
  while (endPos < json.length) {
    const c = json.charCodeAt(endPos);
    if ((c >= 48 && c <= 57) || c == 45) {
      endPos++;
    } else {
      break;
    }
  }
  return endPos > pos ? json.substring(pos, endPos) : "";
}

function splitJsonObjectsInArray(json: string, arrayKey: string): Array<string> {
  const result = new Array<string>();
  const keyIdx = json.indexOf('"' + arrayKey + '"');
  const arrStart = keyIdx != -1 ? json.indexOf("[", keyIdx) : json.indexOf("[");
  if (arrStart == -1) return result;

  let i = arrStart + 1;
  let inString = false;
  let escaped = false;
  let depth: i32 = 0;
  let objStart: i32 = -1;

  while (i < json.length) {
    const c = json.charCodeAt(i);
    if (escaped) {
      escaped = false;
      i++;
      continue;
    }
    if (c == 92 && inString) {
      escaped = true;
      i++;
      continue;
    }
    if (c == 34) {
      inString = !inString;
      i++;
      continue;
    }
    if (!inString) {
      if (c == 93 && depth == 0) break;
      if (c == 123) {
        if (depth == 0) objStart = i;
        depth++;
      } else if (c == 125) {
        depth--;
        if (depth == 0 && objStart != -1) {
          result.push(json.substring(objStart, i + 1));
          objStart = -1;
        }
      }
    }
    i++;
  }
  return result;
}

// ─── Storage Helpers, Deduplicación, Memoria por Persona y Estadísticas ────

function parseStorageValue(hostResponse: string): string {
  if (hostResponse.indexOf('"value":null') != -1 ||
      hostResponse.indexOf('"value": null') != -1 ||
      hostResponse.indexOf('"exists":false') != -1 ||
      hostResponse.indexOf('"exists": false') != -1) {
    return "";
  }
  const val = findJsonString(hostResponse, "value");
  if (val.length > 0) return unescapeJson(val);
  if (hostResponse.startsWith("{")) return "";
  return hostResponse;
}

function safeParseInt(raw: string): i32 {
  const s = raw.trim();
  if (s.length == 0) return 0;
  let acc: i32 = 0;
  let hasDigit = false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      acc = acc * 10 + (c - 48);
      hasDigit = true;
    } else if (hasDigit) {
      break;
    }
  }
  return hasDigit ? acc : 0;
}

function hashString(input: string): string {
  let h: u32 = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i) as u32;
    h = h * 16777619;
  }
  return h.toString(16);
}

function truncateWithEllipsis(text: string, maxLen: i32): string {
  const clean = text.replaceAll("\n", " ").replaceAll("\r", " ").trim();
  if (clean.length <= maxLen) return clean;
  return clean.substring(0, maxLen - 1) + "…";
}

function storageGetInt(key: string): i32 {
  const val = parseStorageValue(HostApi.storage.get(key));
  return safeParseInt(val);
}

function storageSetSafe(key: string, value: string): void {
  HostApi.storage.set(escapeJson(key), escapeJson(value));
}

function isPaused(): bool {
  return parseStorageValue(HostApi.storage.get("is_paused")) == "1";
}

function safeParseSignedInt(raw: string, fallback: i32): i32 {
  const s = raw.trim();
  if (s.length == 0) return fallback;
  let neg = false;
  let idx = 0;
  if (s.charCodeAt(0) == 45) { // '-'
    neg = true;
    idx = 1;
  } else if (s.charCodeAt(0) == 43) { // '+'
    idx = 1;
  }
  let acc: i32 = 0;
  let hasDigit = false;
  for (let i = idx; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      acc = acc * 10 + (c - 48);
      hasDigit = true;
    } else if (hasDigit) {
      break;
    }
  }
  if (!hasDigit) return fallback;
  return neg ? -acc : acc;
}

function safeParseI64(raw: string): i64 {
  const s = raw.trim();
  if (s.length == 0) return 0;
  let acc: i64 = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      acc = acc * 10 + ((c - 48) as i64);
    } else {
      break;
    }
  }
  return acc;
}

// ─── Internacionalización (ES / EN / FR según idioma de Chattree) ──────────

function detectAndSaveLang(rawInput: string): void {
  let detected = "";
  const idx = rawInput.indexOf("lang=");
  if (idx != -1) {
    let tail = rawInput.substring(idx + 5).trim().toLowerCase();
    const sp = tail.indexOf(" ");
    if (sp != -1) tail = tail.substring(0, sp);
    if (tail.startsWith("en")) detected = "en";
    else if (tail.startsWith("fr")) detected = "fr";
    else if (tail.startsWith("es")) detected = "es";
  } else {
    const jsonLang = findJsonString(rawInput, "lang").toLowerCase();
    if (jsonLang.startsWith("en")) detected = "en";
    else if (jsonLang.startsWith("fr")) detected = "fr";
    else if (jsonLang.startsWith("es")) detected = "es";
  }

  if (detected.length > 0) {
    activeLang = detected;
    storageSetSafe("app_lang", detected);
  } else {
    const saved = parseStorageValue(HostApi.storage.get("app_lang")).trim().toLowerCase();
    if (saved == "en" || saved == "fr" || saved == "es") {
      activeLang = saved;
    } else {
      activeLang = "es";
    }
  }
}

function tr(es: string, en: string, fr: string): string {
  if (activeLang == "en") return en;
  if (activeLang == "fr") return fr;
  return es;
}

function getDefaultPresetMessage(): string {
  return tr(
    "No estoy en servicio",
    "I am currently unavailable",
    "Je ne suis pas disponible pour le moment"
  );
}

// ─── Modo de Respuesta (IA vs Predeterminado) y Horarios Configurables ─────

function getReplyMode(): string {
  const m = parseStorageValue(HostApi.storage.get("reply_mode")).trim().toLowerCase();
  if (m == "preset" || m == "fixed" || m == "fijo" || m == "fixe") return "preset";
  return "ai";
}

function getPresetMessage(): string {
  const msg = parseStorageValue(HostApi.storage.get("preset_message")).trim();
  return msg.length > 0 ? msg : getDefaultPresetMessage();
}

function getScheduleMode(): string {
  const s = parseStorageValue(HostApi.storage.get("schedule_mode")).trim().toLowerCase();
  if (s == "window" || s == "horario" || s == "horaire") return "window";
  return "always";
}

function getScheduleStartMinutes(): i32 {
  const raw = parseStorageValue(HostApi.storage.get("schedule_start_min")).trim();
  if (raw.length == 0) return 540; // 9:00 AM por defecto
  const v = safeParseSignedInt(raw, 540);
  return (v >= 0 && v < 1440) ? v : 540;
}

function getScheduleEndMinutes(): i32 {
  const raw = parseStorageValue(HostApi.storage.get("schedule_end_min")).trim();
  if (raw.length == 0) return 1080; // 6:00 PM por defecto
  const v = safeParseSignedInt(raw, 1080);
  return (v >= 0 && v < 1440) ? v : 1080;
}

function formatMinutes24h(mins: i32): string {
  const clean = ((mins % 1440) + 1440) % 1440;
  const h = clean / 60;
  const m = clean % 60;
  const hStr = h < 10 ? "0" + h.toString() : h.toString();
  const mStr = m < 10 ? "0" + m.toString() : m.toString();
  return hStr + ":" + mStr;
}

function formatMinutes12h(mins: i32): string {
  if (activeLang == "fr") {
    const clean = ((mins % 1440) + 1440) % 1440;
    const h = clean / 60;
    const m = clean % 60;
    const mStr = m < 10 ? "0" + m.toString() : m.toString();
    return h.toString() + "h" + mStr;
  }
  const clean = ((mins % 1440) + 1440) % 1440;
  const h24 = clean / 60;
  const m = clean % 60;
  const suffix = h24 >= 12 ? "PM" : "AM";
  let h12 = h24 % 12;
  if (h12 == 0) h12 = 12;
  const mStr = m < 10 ? "0" + m.toString() : m.toString();
  return h12.toString() + ":" + mStr + " " + suffix;
}

function isWithinScheduleWindow(nowMin: i32, startMin: i32, endMin: i32): bool {
  if (startMin == endMin) return true;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  // Rango nocturno que cruza medianoche (ej. 20:00 a 08:00)
  return nowMin >= startMin || nowMin < endMin;
}

function parseIsoMinutesOfDay(iso: string): i32 {
  const tIdx = iso.indexOf("T");
  if (tIdx == -1 || tIdx + 5 >= iso.length) return -1;
  const hStr = iso.substring(tIdx + 1, tIdx + 3);
  const mStr = iso.substring(tIdx + 4, tIdx + 6);
  const h = safeParseSignedInt(hStr, -1);
  const m = safeParseSignedInt(mStr, -1);
  if (h < 0 || h > 23 || m < 0 || m > 59) return -1;
  return h * 60 + m;
}

function getFallbackLocalMinutes(postTimeMsStr: string, utcIsoStr: string): i32 {
  const tzRaw = parseStorageValue(HostApi.storage.get("tz_offset_min")).trim();
  const tzOffsetMin = tzRaw.length > 0 ? safeParseSignedInt(tzRaw, -360) : -360;

  let utcMin: i32 = -1;
  if (utcIsoStr.length > 0) {
    utcMin = parseIsoMinutesOfDay(utcIsoStr);
  }
  if (utcMin < 0 && postTimeMsStr.length > 0) {
    const ms = safeParseI64(postTimeMsStr);
    if (ms > 0) {
      const totalUtcMin = (ms / 60000) % 1440;
      utcMin = totalUtcMin as i32;
    }
  }
  if (utcMin < 0) return -1;
  return (((utcMin + tzOffsetMin) % 1440) + 1440) % 1440;
}

function calibrateTzOffsetIfPossible(localMin: i32, postTimeMsStr: string, utcIsoStr: string): void {
  if (localMin < 0) return;
  let utcMin: i32 = -1;
  if (utcIsoStr.length > 0 && utcIsoStr.endsWith("Z")) {
    utcMin = parseIsoMinutesOfDay(utcIsoStr);
  } else if (postTimeMsStr.length > 0) {
    const ms = safeParseI64(postTimeMsStr);
    if (ms > 0) {
      utcMin = ((ms / 60000) % 1440) as i32;
    }
  }
  if (utcMin >= 0) {
    let diff = localMin - utcMin;
    if (diff > 840) diff -= 1440;
    if (diff < -720) diff += 1440;
    const rounded = diff >= 0 ? ((diff + 7) / 15) * 15 : ((diff - 7) / 15) * 15;
    storageSetSafe("tz_offset_min", rounded.toString());
  }
}

function parseSingleTimeToken(tok: string): i32 {
  let s = tok.trim().toLowerCase();
  if (s.length == 0) return -1;

  let isAm = false;
  let isPm = false;
  if (s.endsWith("am")) {
    isAm = true;
    s = s.substring(0, s.length - 2).trim();
  } else if (s.endsWith("pm")) {
    isPm = true;
    s = s.substring(0, s.length - 2).trim();
  }
  if (s.length == 0) return -1;

  // Soportar formato francés "10h30" o "10h"
  const hIdx = s.indexOf("h");
  if (hIdx > 0) {
    const beforeH = s.substring(0, hIdx);
    const afterH = s.substring(hIdx + 1);
    s = afterH.length > 0 ? beforeH + ":" + afterH : beforeH;
  }

  let hour: i32 = -1;
  let minute: i32 = 0;
  const colonIdx = s.indexOf(":");
  if (colonIdx != -1) {
    hour = safeParseSignedInt(s.substring(0, colonIdx), -1);
    minute = safeParseSignedInt(s.substring(colonIdx + 1), -1);
  } else {
    hour = safeParseSignedInt(s, -1);
  }

  if (hour < 0 || minute < 0 || minute > 59) return -1;
  if (isAm) {
    if (hour < 1 || hour > 12) return -1;
    if (hour == 12) hour = 0;
  } else if (isPm) {
    if (hour < 1 || hour > 12) return -1;
    if (hour < 12) hour += 12;
  } else {
    if (hour == 24 && minute == 0) hour = 0;
    if (hour > 23) return -1;
  }

  return hour * 60 + minute;
}

class ScheduleRangeResult {
  valid: bool = false;
  startMin: i32 = 0;
  endMin: i32 = 0;
}

function parseScheduleRangeInput(rawArgs: string): ScheduleRangeResult {
  const res = new ScheduleRangeResult();
  let s = rawArgs.trim().toLowerCase();
  s = s.replaceAll("a.m.", "am").replaceAll("p.m.", "pm");
  s = s.replaceAll("a.m", "am").replaceAll("p.m", "pm");
  s = s.replaceAll("de la mañana", "am").replaceAll("de la manana", "am");
  s = s.replaceAll("de la tarde", "pm").replaceAll("de la noche", "pm");
  s = s.replaceAll("in the morning", "am").replaceAll("in the afternoon", "pm").replaceAll("at night", "pm");
  s = s.replaceAll("du matin", "am").replaceAll("du soir", "pm");
  s = s.replaceAll(" am", "am").replaceAll(" pm", "pm");
  s = s.replaceAll("–", " ").replaceAll("—", " ").replaceAll("-", " ");
  s = s.replaceAll(" hasta las ", " ").replaceAll(" hasta ", " ");
  s = s.replaceAll(" a las ", " ").replaceAll(" a ", " ").replaceAll(" al ", " ");
  s = s.replaceAll(" to ", " ").replaceAll(" until ", " ").replaceAll(" à ", " ").replaceAll(" jusqu'à ", " ");

  while (s.startsWith("de ") || s.startsWith("desde ") || s.startsWith("las ") || s.startsWith("from ") || s.startsWith("du ")) {
    const sp = s.indexOf(" ");
    s = s.substring(sp + 1).trim();
  }

  const rawParts = s.split(" ");
  const tokens = new Array<string>();
  for (let i = 0; i < rawParts.length; i++) {
    const p = rawParts[i].trim();
    if (p.length == 0 || p == "las" || p == "los" || p == "hrs" || p == "horas" || p == "hours" || p == "heures") continue;
    tokens.push(p);
  }

  if (tokens.length < 2) return res;
  const start = parseSingleTimeToken(tokens[0]);
  const end = parseSingleTimeToken(tokens[1]);
  if (start < 0 || end < 0 || start == end) return res;

  res.valid = true;
  res.startMin = start;
  res.endMin = end;
  return res;
}

function buildDedupToken(logicalId: string, postTime: string, msgBody: string): string {
  return hashString(logicalId) + "_" + postTime + "_" + hashString(msgBody);
}

function isAlreadyReplied(logicalId: string, postTime: string, msgBody: string): bool {
  if (msgBody.length == 0 && postTime.length == 0) return false;
  const token = buildDedupToken(logicalId, postTime, msgBody);
  const ring = parseStorageValue(HostApi.storage.get("replied_ring"));
  if (ring.length > 0) {
    const parts = ring.split("|");
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] == token) return true;
    }
  }
  return false;
}

function markReplied(logicalId: string, postTime: string, msgBody: string): void {
  if (msgBody.length == 0 && postTime.length == 0) return;
  const token = buildDedupToken(logicalId, postTime, msgBody);
  const ring = parseStorageValue(HostApi.storage.get("replied_ring"));
  const tokens = new Array<string>();
  if (ring.length > 0) {
    const parts = ring.split("|");
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i].trim();
      if (p.length > 0 && p != token) {
        tokens.push(p);
      }
    }
  }
  tokens.push(token);
  const startIdx = tokens.length > 60 ? tokens.length - 60 : 0;
  const kept = new Array<string>();
  for (let i = startIdx; i < tokens.length; i++) {
    kept.push(tokens[i]);
  }
  storageSetSafe("replied_ring", kept.join("|"));
}

function buildContactKey(sender: string, logicalId: string): string {
  const clean = sender.trim().toLowerCase();
  if (clean.length > 0 && clean != "whatsapp") {
    let safe = "";
    for (let i = 0; i < clean.length && safe.length < 32; i++) {
      const c = clean.charCodeAt(i);
      if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c == 95 || c == 45) {
        safe += clean.charAt(i);
      } else if (c == 32) {
        safe += "_";
      }
    }
    return (safe.length > 0 ? safe + "_" : "c_") + hashString(clean);
  }
  return "lid_" + hashString(logicalId);
}

function sanitizeHistoryLine(text: string): string {
  const head = text.length > 300 ? text.substring(0, 300) : text;
  return head.replaceAll("\r", " ").replaceAll("\n", " ").trim();
}

function loadContactHistory(contactKey: string): string {
  return parseStorageValue(HostApi.storage.get(escapeJson("hist_" + contactKey)));
}

function appendContactHistory(contactKey: string, senderName: string, userMsg: string, replyMsg: string): void {
  const key = "hist_" + contactKey;
  const prev = parseStorageValue(HostApi.storage.get(escapeJson(key)));
  const lines = new Array<string>();

  if (prev.length > 0) {
    const split = prev.split("\n");
    for (let i = 0; i < split.length; i++) {
      const line = split[i].trim();
      if (line.length > 0) lines.push(line);
    }
  }

  const safeUser = sanitizeHistoryLine(userMsg);
  const safeReply = sanitizeHistoryLine(replyMsg);
  if (safeUser.length > 0) {
    lines.push(senderName + ": " + safeUser);
  }
  if (safeReply.length > 0) {
    lines.push("Tú (IA): " + safeReply);
  }

  // Conservar últimos 8 mensajes (4 intercambios) y máx ~3,000 caracteres
  const startIdx = lines.length > 8 ? lines.length - 8 : 0;
  let updated = "";
  for (let i = startIdx; i < lines.length; i++) {
    const nextLine = lines[i] + "\n";
    if (updated.length + nextLine.length <= 3000) {
      updated += nextLine;
    }
  }
  storageSetSafe(key, updated.trim());
}

function recordContactStats(contactKey: string, senderName: string, isAi: bool): void {
  // Contadores globales IA vs Fallback
  if (isAi) {
    const aiCount = storageGetInt("stats_ai_count") + 1;
    storageSetSafe("stats_ai_count", aiCount.toString());
  } else {
    const fbCount = storageGetInt("stats_fallback_count") + 1;
    storageSetSafe("stats_fallback_count", fbCount.toString());
  }

  // Registrar contacto en lista de contactos únicos (límite 40 para no saturar las 200 llaves del Host)
  const rawList = parseStorageValue(HostApi.storage.get("stats_contacts_list"));
  const contacts = new Array<string>();
  let exists = false;
  if (rawList.length > 0) {
    const parts = rawList.split("\n");
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i].trim();
      if (p.length > 0) {
        contacts.push(p);
        if (p == contactKey) exists = true;
      }
    }
  }
  if (!exists) {
    if (contacts.length >= 40) {
      const oldest = contacts.shift();
      HostApi.storage.delete(escapeJson("hist_" + oldest));
      HostApi.storage.delete(escapeJson("stats_name_" + oldest));
      HostApi.storage.delete(escapeJson("stats_cnt_" + oldest));
    }
    contacts.push(contactKey);
    storageSetSafe("stats_contacts_list", contacts.join("\n"));
  }

  // Guardar nombre legible y contador del contacto
  storageSetSafe("stats_name_" + contactKey, senderName);
  const cCount = storageGetInt("stats_cnt_" + contactKey) + 1;
  storageSetSafe("stats_cnt_" + contactKey, cCount.toString());
}

function clearAllMemoryAndStats(): void {
  const rawList = parseStorageValue(HostApi.storage.get("stats_contacts_list"));
  if (rawList.length > 0) {
    const parts = rawList.split("\n");
    for (let i = 0; i < parts.length; i++) {
      const ck = parts[i].trim();
      if (ck.length > 0) {
        HostApi.storage.delete(escapeJson("hist_" + ck));
        HostApi.storage.delete(escapeJson("stats_name_" + ck));
        HostApi.storage.delete(escapeJson("stats_cnt_" + ck));
      }
    }
  }
  HostApi.storage.delete("stats_contacts_list");
  HostApi.storage.delete("replied_ring");
  storageSetSafe("stats_ai_count", "0");
  storageSetSafe("stats_fallback_count", "0");
}

// ─── Búsqueda de nota systempromt y generación con IA ──────────────────────

class NoteMatch {
  id: string = "";
  title: string = "";
  content: string = "";
  found: bool = false;
}

function findNoteInSearchResponse(json: string): NoteMatch {
  const secondary = new NoteMatch();
  const noteObjs = splitJsonObjectsInArray(json, "notes");

  for (let i = 0; i < noteObjs.length; i++) {
    const objSlice = noteObjs[i];
    const id = unescapeJson(findJsonString(objSlice, "id"));
    const title = unescapeJson(findJsonString(objSlice, "title")).trim();
    const content = unescapeJson(findJsonString(objSlice, "content"));
    const lower = title.toLowerCase();

    if (lower == PRIMARY_NOTE_TITLE) {
      const best = new NoteMatch();
      best.id = id;
      best.title = title;
      best.content = content;
      best.found = true;
      return best;
    }
    if (
      (lower == SECONDARY_NOTE_TITLE ||
        lower == "system prompt" ||
        lower == "system_prompt" ||
        lower.indexOf("systemprom") != -1) &&
      !secondary.found
    ) {
      secondary.id = id;
      secondary.title = title;
      secondary.content = content;
      secondary.found = true;
    }
  }
  return secondary;
}

function stripThinkBlocks(raw: string): string {
  let s = raw.trim();
  while (true) {
    const lower = s.toLowerCase();
    const startIdx = lower.indexOf("<think>");
    if (startIdx == -1) break;
    const endIdx = lower.indexOf("</think>", startIdx + 7);
    if (endIdx != -1) {
      s = (s.substring(0, startIdx) + s.substring(endIdx + 8)).trim();
    } else {
      // Unclosed <think> block (model hit maxTokens while thinking)
      s = s.substring(0, startIdx).trim();
      break;
    }
  }
  return s;
}

function sendWhatsAppReplyText(replyText: string, isAi: bool): string {
  pendingReplyText = replyText;
  pendingReplyIsAi = isAi;
  currentAsyncOp = "reply";
  storageSetSafe(
    "debug_last_status",
    (isAi ? "Enviando respuesta IA a " : "Enviando respuesta fallback a ") + pendingSender + "..."
  );
  HostApi.log("[WhatsApp Auto-Responder] Enviando reply a " + pendingLogicalId + " -> '" + replyText + "'");

  HostApi.notifications.reply(escapeJson(pendingLogicalId), escapeJson(replyText));
  return '{"success":true,"pending":true}';
}

function invokeAiForReply(systemPromptText: string, sourceTitle: string, isRetry: bool = false): string {
  let cleanSystem = systemPromptText.trim();
  if (cleanSystem.length > 3000) {
    cleanSystem = cleanSystem.substring(0, 3000);
  }
  if (cleanSystem.length == 0) {
    const cachedPrompt = parseStorageValue(HostApi.storage.get("cached_system_prompt")).trim();
    if (cachedPrompt.length > 0) {
      cleanSystem = cachedPrompt.length > 3000 ? cachedPrompt.substring(0, 3000) : cachedPrompt;
      sourceTitle = parseStorageValue(HostApi.storage.get("cached_prompt_title")).trim();
      if (sourceTitle.length == 0) sourceTitle = PRIMARY_NOTE_TITLE + " (caché)";
    } else {
      storageSetSafe("debug_prompt_source", "Respaldo predeterminado (nota vacía)");
      return sendWhatsAppReplyText(getPresetMessage(), false);
    }
  } else {
    storageSetSafe("cached_system_prompt", cleanSystem);
    storageSetSafe("cached_prompt_title", sourceTitle);
  }

  pendingSystemPrompt = cleanSystem;
  pendingPromptTitle = sourceTitle;

  const safeSender = pendingSender.length > 0 ? pendingSender : "WhatsApp";
  const safeBody = pendingMsgBody.length > 0 ? pendingMsgBody : "(mensaje multimedia o sin texto)";
  const history = loadContactHistory(pendingContactKey);

  let userPrompt = "";
  if (history.length > 0) {
    userPrompt += 'Historial reciente con "' + safeSender + '":\n' + history + "\n\n";
  }
  userPrompt += 'Nuevo mensaje entrante de WhatsApp de "' + safeSender + '":\n' + safeBody;
  if (isRetry) {
    userPrompt += "\n\nResponde directamente al mensaje del cliente de forma breve, clara y sin etiquetas <think>.";
  }

  if (userPrompt.length > 8000) {
    userPrompt = userPrompt.substring(0, 8000);
  }

  storageSetSafe("debug_prompt_source", "Nota: " + sourceTitle);
  storageSetSafe(
    "debug_last_status",
    (isRetry ? "Reintentando respuesta con IA para " : "Generando respuesta con IA para ") + safeSender + "..."
  );
  currentAsyncOp = isRetry ? "ai_complete_retry" : "ai_complete";

  HostApi.ai.complete(escapeJson(userPrompt), escapeJson(cleanSystem), isRetry ? 600 : 1024, isRetry ? "0.5" : "0.7");
  return '{"success":true,"pending":true}';
}

// ─── Construcción de Tarjetas Declarativas Flutter (type: "ui") ───────────

function formatFloatTwoDecimals(num: i32, den: i32): string {
  if (den <= 0) return "0.0";
  const pct = (num * 100) / den;
  if (pct >= 100) return "1.0";
  if (pct <= 0) return "0.0";
  const tens = pct / 10;
  const ones = pct % 10;
  return "0." + tens.toString() + ones.toString();
}

function buildScheduleDescription(localMinutes: i32): string {
  const schedMode = getScheduleMode();
  if (schedMode != "window") {
    return tr(
      "Siempre activo (24 horas)",
      "Always active (24/7)",
      "Toujours actif (24h/24)"
    );
  }
  const startMin = getScheduleStartMinutes();
  const endMin = getScheduleEndMinutes();
  const range12 = tr("De ", "From ", "De ") + formatMinutes12h(startMin) + tr(" a ", " to ", " à ") + formatMinutes12h(endMin);
  const range24 = activeLang == "fr"
    ? ""
    : " (" + formatMinutes24h(startMin) + " - " + formatMinutes24h(endMin) + ")";
  if (localMinutes >= 0) {
    const activeNow = isWithinScheduleWindow(localMinutes, startMin, endMin);
    const stateTag = activeNow
      ? tr(" • En horario", " • In schedule", " • Dans l'horaire")
      : tr(" • Fuera de horario", " • Outside schedule", " • Hors horaire");
    return range12 + range24 + stateTag;
  }
  return range12 + range24;
}

function buildStatusUiResponse(): string {
  const paused = isPaused();
  const replyMode = getReplyMode();
  const isPresetMode = replyMode == "preset";
  const presetMsg = getPresetMessage();
  const schedMode = getScheduleMode();
  const startMin = getScheduleStartMinutes();
  const endMin = getScheduleEndMinutes();

  const count = storageGetInt("total_replies_count").toString();
  const lastMsg = parseStorageValue(HostApi.storage.get("last_notif_log"));
  const lastDisplay = lastMsg.length > 0
    ? truncateWithEllipsis(lastMsg, 140)
    : tr("Ninguno aún", "None yet", "Aucun pour le moment");
  const statusVal = parseStorageValue(HostApi.storage.get("debug_last_status"));
  const statusDisplay = statusVal.length > 0
    ? truncateWithEllipsis(statusVal, 140)
    : tr("Esperando mensaje de WhatsApp...", "Waiting for a WhatsApp message...", "En attente d'un message WhatsApp...");
  const aiModelVal = parseStorageValue(HostApi.storage.get("debug_last_ai_model"));
  const aiModelDisplay = isPresetMode
    ? tr("Desactivado (usando mensaje predeterminado)", "Disabled (using preset message)", "Désactivé (message prédéfini actif)")
    : (aiModelVal.length > 0 ? aiModelVal : tr("IA seleccionada en Chattree", "Selected AI in Chattree", "IA sélectionnée dans Chattree"));
  const lastReplyTextVal = parseStorageValue(HostApi.storage.get("debug_last_reply_text"));
  const lastReplyTextDisplay = lastReplyTextVal.length > 0
    ? truncateWithEllipsis(lastReplyTextVal, 140)
    : tr("Ninguna aún", "None yet", "Aucune pour le moment");

  const modeDisplay = isPresetMode
    ? tr("Mensaje predeterminado (sin IA)", "Preset message (no AI)", "Message prédéfini (sans IA)")
    : tr("Responder con IA (nota 'systempromt')", "Reply with AI ('systempromt' note)", "Répondre avec l'IA (note 'systempromt')");
  const presetDisplay = isPresetMode
    ? '"' + truncateWithEllipsis(presetMsg, 120) + '"' + tr(" (activo)", " (active)", " (actif)")
    : '"' + truncateWithEllipsis(presetMsg, 110) + '"' + tr(" (respaldo)", " (fallback)", " (secours)");
  const scheduleDisplay = buildScheduleDescription(statusLocalMinutes);

  const noteReady = statusNoteFound && statusNoteLength > 0;
  const isFullyReady = !paused && statusListenerEnabled && (isPresetMode || noteReady);

  let headerBadge = tr("LISTO", "READY", "PRÊT");
  let headerColor = "green";
  let overallBadgeText = tr("Activo y listo", "Active & ready", "Actif et prêt");
  let overallColor = "green";
  let missingHint = "";

  if (paused) {
    headerBadge = tr("PAUSADO", "PAUSED", "EN PAUSE");
    headerColor = "orange";
    overallBadgeText = tr("Auto-responder pausado", "Auto-responder paused", "Répondeur en pause");
    overallColor = "orange";
    missingHint = tr(
      "El auto-respondedor está pausado. Pulsa Reanudar para activarlo.",
      "Auto-responder is paused. Tap Resume to activate it.",
      "Le répondeur automatique est en pause. Appuyez sur Reprendre pour l'activer."
    );
  } else if (!isFullyReady) {
    headerBadge = tr("CONFIGURAR", "SETUP", "CONFIGURER");
    headerColor = "orange";
    overallBadgeText = tr("Requiere atención", "Needs attention", "Action requise");
    overallColor = "orange";
    if (!statusListenerEnabled && !isPresetMode && !statusNoteFound) {
      missingHint = tr(
        "Falta: (1) Activar acceso a notificaciones en Android y (2) Crear una nota titulada 'systempromt' (o cambiar a Mensaje predeterminado).",
        "Missing: (1) Enable Android Notification Access and (2) Create a note titled 'systempromt' (or switch to Preset message).",
        "Manquant : (1) Activer l'accès aux notifications Android et (2) Créer une note nommée 'systempromt' (ou passer au message prédéfini)."
      );
    } else if (!statusListenerEnabled) {
      missingHint = tr(
        "Falta: Activar el permiso de Acceso a Notificaciones en Android.",
        "Missing: Enable Android Notification Access permission.",
        "Manquant : Activer l'autorisation d'accès aux notifications Android."
      );
    } else if (!statusNoteFound) {
      missingHint = tr(
        "Falta: Crear una nota titulada 'systempromt' (mientras tanto responderá con el mensaje predeterminado).",
        "Missing: Create a note titled 'systempromt' (the preset message will be used meanwhile).",
        "Manquant : Créer une note intitulée 'systempromt' (le message prédéfini sera utilisé en attendant)."
      );
    } else {
      missingHint = tr(
        "Falta: Escribir instrucciones en la nota '" + statusNoteTitle + "' (actualmente está vacía).",
        "Missing: Add instructions to the note '" + statusNoteTitle + "' (currently empty).",
        "Manquant : Ajouter des instructions dans la note '" + statusNoteTitle + "' (actuellement vide)."
      );
    }
  } else if (schedMode == "window" && statusLocalMinutes >= 0 && !isWithinScheduleWindow(statusLocalMinutes, startMin, endMin)) {
    overallBadgeText = tr("En espera de horario", "Waiting for schedule", "Hors plage horaire");
    overallColor = "blue";
  }

  const notifBadgeText = statusListenerEnabled
    ? tr("Notificaciones: Concedido", "Notifications: Granted", "Notifications : Accordé")
    : tr("Notificaciones: Sin permiso", "Notifications: Denied", "Notifications : Refusé");
  const notifColor = statusListenerEnabled ? "green" : "red";

  let thirdBadgeText = "";
  let thirdBadgeColor = "green";
  const shortNoteTitle = truncateWithEllipsis(statusNoteTitle.length > 0 ? statusNoteTitle : PRIMARY_NOTE_TITLE, 12);
  if (isPresetMode) {
    thirdBadgeText = tr("Modo: Msj. predeterminado", "Mode: Preset message", "Mode : Message prédéfini");
    thirdBadgeColor = "blue";
  } else if (statusNoteFound && statusNoteLength > 0) {
    thirdBadgeText = tr("Nota ", "Note ", "Note ") + shortNoteTitle + tr(": Lista", ": Ready", " : Prête");
    thirdBadgeColor = "green";
  } else if (statusNoteFound) {
    thirdBadgeText = tr("Nota ", "Note ", "Note ") + shortNoteTitle + tr(": Vacía", ": Empty", " : Vide");
    thirdBadgeColor = "orange";
  } else {
    thirdBadgeText = tr("Nota systempromt: Falta", "Note systempromt: Missing", "Note systempromt : Absente");
    thirdBadgeColor = "orange";
  }

  const toggleLabel = paused ? tr("Reanudar", "Resume", "Reprendre") : tr("Pausar", "Pause", "Pause");
  const toggleCmd = paused ? "/autoreply resume" : "/autoreply pause";
  const toggleStyle = paused ? "primary" : "secondary";

  const switchModeLabel = isPresetMode
    ? tr("Cambiar a IA", "Switch to AI", "Passer à l'IA")
    : tr("Cambiar a Msj. Fijo", "Switch to Preset", "Message fixe");
  const switchModeCmd = isPresetMode ? "/autoreply mode ai" : "/autoreply mode preset";

  let elementsJson =
    '{"type":"badge","text":"' + escapeJson(overallBadgeText) + '","color":"' + overallColor + '"},' +
    '{"type":"badge","text":"' + escapeJson(notifBadgeText) + '","color":"' + notifColor + '"},' +
    '{"type":"badge","text":"' + escapeJson(thirdBadgeText) + '","color":"' + thirdBadgeColor + '"},';

  if (missingHint.length > 0) {
    elementsJson += '{"type":"text","content":"' + escapeJson(missingHint) + '","style":"body","markdown":false},';
  }

  // Solo "Respuestas enviadas" va horizontal (key_value); el resto lleva título arriba e info abajo (list)
  elementsJson +=
    '{"type":"divider"},' +
    '{"type":"key_value","items":[' +
      '{"key":"' + escapeJson(tr("Respuestas enviadas", "Replies sent", "Réponses envoyées")) + '","value":"' + escapeJson(count) + '"}' +
    ']},' +
    '{"type":"list","items":[' +
      '{"title":"' + escapeJson(tr("Modo de respuesta", "Reply mode", "Mode de réponse")) + '","subtitle":"' + escapeJson(modeDisplay) + '"},' +
      '{"title":"' + escapeJson(tr("Horario de envío", "Active schedule", "Horaire d'envoi")) + '","subtitle":"' + escapeJson(scheduleDisplay) + '"},' +
      '{"title":"' + escapeJson(tr("Mensaje predeterminado", "Preset message", "Message prédéfini")) + '","subtitle":"' + escapeJson(presetDisplay) + '"},' +
      '{"title":"' + escapeJson(tr("Modelo de IA", "AI Model", "Modèle d'IA")) + '","subtitle":"' + escapeJson(aiModelDisplay) + '"},' +
      '{"title":"' + escapeJson(tr("Último contacto", "Last contact", "Dernier contact")) + '","subtitle":"' + escapeJson(lastDisplay) + '"},' +
      '{"title":"' + escapeJson(tr("Última respuesta", "Last reply", "Dernière réponse")) + '","subtitle":"' + escapeJson(lastReplyTextDisplay) + '"},' +
      '{"title":"' + escapeJson(tr("Último estado", "Last status", "Dernier état")) + '","subtitle":"' + escapeJson(statusDisplay) + '"}' +
    ']},' +
    '{"type":"divider"},' +
    '{"type":"button_row","buttons":[' +
      '{"label":"' + escapeJson(switchModeLabel) + '","action":"command","value":"' + switchModeCmd + '","style":"secondary"},' +
      '{"label":"' + escapeJson(tr("Horarios y Config", "Schedule & Config", "Horaires & Config")) + '","action":"command","value":"/autoreply config","style":"secondary"},' +
      '{"label":"' + escapeJson(tr("Estadísticas", "Statistics", "Statistiques")) + '","action":"command","value":"/autoreply stats","style":"primary"},' +
      '{"label":"' + escapeJson(tr("Probar", "Test", "Tester")) + '","action":"command","value":"/autoreply test","style":"secondary"},' +
      '{"label":"' + escapeJson(toggleLabel) + '","action":"command","value":"' + toggleCmd + '","style":"' + toggleStyle + '"},' +
      '{"label":"' + escapeJson(tr("Actualizar", "Refresh", "Actualiser")) + '","action":"command","value":"/autoreply","style":"secondary"}' +
    ']}';

  const subtitleMode = isPresetMode
    ? tr("Msj. Predeterminado", "Preset Message", "Message Prédéfini")
    : tr("IA + Memoria", "AI + Memory", "IA + Mémoire");
  const subtitleSched = schedMode == "window"
    ? formatMinutes12h(startMin) + " - " + formatMinutes12h(endMin)
    : tr("Siempre activo", "Always active", "Toujours actif");

  const summary = isFullyReady
    ? "WhatsApp Auto-Responder v" + PLUGIN_VERSION + tr(" listo y activo.", " ready and active.", " prêt et actif.")
    : tr("Panel de ", "Dashboard for ", "Panneau ") + "WhatsApp Auto-Responder v" + PLUGIN_VERSION;

  return (
    '{"type":"ui","displayText":"' + escapeJson(summary) + '",' +
    '"ui":{' +
      '"title":"WhatsApp Auto-Responder",' +
      '"subtitle":"v' + PLUGIN_VERSION + ' • ' + escapeJson(subtitleMode + " • " + subtitleSched) + '",' +
      '"badge":"' + escapeJson(headerBadge) + '",' +
      '"badgeColor":"' + headerColor + '",' +
      '"icon":"message",' +
      '"hideText":true,' +
      '"elements":[' + elementsJson + ']' +
    '}}'
  );
}

function buildConfigUiResponse(noticeText: string = ""): string {
  const replyMode = getReplyMode();
  const isPresetMode = replyMode == "preset";
  const presetMsg = getPresetMessage();
  const scheduleDisplay = buildScheduleDescription(-1);

  const modeBadge = isPresetMode
    ? tr("Modo: Msj. predeterminado", "Mode: Preset message", "Mode : Message prédéfini")
    : tr("Modo actual: Con IA", "Current mode: AI", "Mode actuel : Avec IA");
  const modeColor = isPresetMode ? "blue" : "green";

  let elementsJson = "";
  if (noticeText.length > 0) {
    elementsJson += '{"type":"badge","text":"' + escapeJson(truncateWithEllipsis(noticeText, 30)) + '","color":"green"},';
  }
  elementsJson +=
    '{"type":"badge","text":"' + escapeJson(modeBadge) + '","color":"' + modeColor + '"},' +
    '{"type":"list","items":[' +
      '{"title":"' + escapeJson(tr("Modo seleccionado", "Selected mode", "Mode sélectionné")) + '","subtitle":"' + escapeJson(isPresetMode
        ? tr("Mensaje predeterminado (responde siempre el mismo texto)", "Preset message (always sends the same text)", "Message prédéfini (envoie toujours le même texte)")
        : tr("Con IA (usa la nota 'systempromt' y memoria por contacto)", "AI mode (uses 'systempromt' note and per-contact memory)", "Avec IA (utilise la note 'systempromt' et la mémoire par contact)")) + '"},' +
      '{"title":"' + escapeJson(tr("Mensaje predeterminado actual", "Current preset message", "Message prédéfini actuel")) + '","subtitle":"' + escapeJson('"' + truncateWithEllipsis(presetMsg, 140) + '"') + '"},' +
      '{"title":"' + escapeJson(tr("Horario configurado", "Configured schedule", "Horaire configuré")) + '","subtitle":"' + escapeJson(scheduleDisplay) + '"},' +
      '{"title":"' + escapeJson(tr("Cambiar mensaje predeterminado", "Change preset message", "Modifier le message prédéfini")) + '","subtitle":"' + escapeJson(tr("Escribe: /autoreply msg Tu nuevo mensaje aquí", "Type: /autoreply msg Your new message here", "Tapez : /autoreply msg Votre nouveau message ici")) + '"},' +
      '{"title":"' + escapeJson(tr("Configurar con lenguaje natural o horario", "Natural language or custom schedule", "Langage naturel ou horaire personnalisé")) + '","subtitle":"' + escapeJson(tr("Ej: /autoreply responde de 9am a 6pm diciendo estoy ocupado", "Ex: /autoreply reply from 9am to 6pm saying I am busy", "Ex : /autoreply réponds de 9h à 18h en disant que je suis occupé")) + '"}' +
    ']},' +
    '{"type":"divider"},' +
    '{"type":"button_row","buttons":[' +
      '{"label":"' + escapeJson(tr("Modo IA", "AI Mode", "Mode IA")) + '","action":"command","value":"/autoreply mode ai","style":"' + (isPresetMode ? "secondary" : "primary") + '"},' +
      '{"label":"' + escapeJson(tr("Modo Predeterminado", "Preset Mode", "Mode Prédéfini")) + '","action":"command","value":"/autoreply mode preset","style":"' + (isPresetMode ? "primary" : "secondary") + '"},' +
      '{"label":"' + escapeJson(tr("Siempre (24/7)", "Always (24/7)", "Toujours (24/7)")) + '","action":"command","value":"/autoreply horario siempre","style":"secondary"},' +
      '{"label":"' + escapeJson(tr("Oficina (9am - 6pm)", "Work (9am - 6pm)", "Bureau (9h - 18h)")) + '","action":"command","value":"/autoreply horario 09:00 18:00","style":"secondary"},' +
      '{"label":"' + escapeJson(tr("Noche (8pm - 8am)", "Night (8pm - 8am)", "Nuit (20h - 8h)")) + '","action":"command","value":"/autoreply horario 20:00 08:00","style":"secondary"},' +
      '{"label":"' + escapeJson(tr("Panel principal", "Main dashboard", "Panneau principal")) + '","action":"command","value":"/autoreply","style":"primary"}' +
    ']}';

  return (
    '{"type":"ui","displayText":"' + escapeJson(tr("Configuración de WhatsApp Auto-Responder", "WhatsApp Auto-Responder Settings", "Paramètres WhatsApp Auto-Responder")) + '",' +
    '"ui":{' +
      '"title":"' + escapeJson(tr("Configuración y Horarios", "Settings & Schedule", "Paramètres & Horaires")) + '",' +
      '"subtitle":"' + escapeJson(tr("Modo de respuesta y ventana de envío", "Reply mode and active time window", "Mode de réponse et plage horaire")) + '",' +
      '"badge":"' + escapeJson(tr("AJUSTES", "SETTINGS", "RÉGLAGES")) + '",' +
      '"badgeColor":"blue",' +
      '"icon":"alarm",' +
      '"hideText":true,' +
      '"elements":[' + elementsJson + ']' +
    '}}'
  );
}

function buildStatsUiResponse(): string {
  const totalReplies = storageGetInt("total_replies_count");
  const aiReplies = storageGetInt("stats_ai_count");
  const fallbackReplies = storageGetInt("stats_fallback_count");
  const recordedTotal = aiReplies + fallbackReplies;
  const denom = recordedTotal > 0 ? recordedTotal : totalReplies;
  const aiPercent: i32 = denom > 0 ? ((aiReplies * 100) / denom) : 0;
  const aiProgressFloat = formatFloatTwoDecimals(aiReplies, denom);

  const rawList = parseStorageValue(HostApi.storage.get("stats_contacts_list"));
  const contactKeys = new Array<string>();
  const contactNames = new Array<string>();
  const contactCounts = new Array<i32>();

  if (rawList.length > 0) {
    const parts = rawList.split("\n");
    for (let i = 0; i < parts.length; i++) {
      const ck = parts[i].trim();
      if (ck.length == 0) continue;
      const name = parseStorageValue(HostApi.storage.get(escapeJson("stats_name_" + ck)));
      const cnt = storageGetInt("stats_cnt_" + ck);
      contactKeys.push(ck);
      contactNames.push(name.length > 0 ? name : ck);
      contactCounts.push(cnt);
    }
  }

  for (let i = 1; i < contactCounts.length; i++) {
    const keyCnt = contactCounts[i];
    const keyName = contactNames[i];
    const keyCk = contactKeys[i];
    let j = i - 1;
    while (j >= 0 && contactCounts[j] < keyCnt) {
      contactCounts[j + 1] = contactCounts[j];
      contactNames[j + 1] = contactNames[j];
      contactKeys[j + 1] = contactKeys[j];
      j--;
    }
    contactCounts[j + 1] = keyCnt;
    contactNames[j + 1] = keyName;
    contactKeys[j + 1] = keyCk;
  }

  const uniqueCount = contactKeys.length;
  let topItemsJson = "";
  const maxTop = uniqueCount < 5 ? uniqueCount : 5;
  const msgUnit = tr(" mensajes", " messages", " messages");
  for (let i = 0; i < maxTop; i++) {
    if (i > 0) topItemsJson += ",";
    topItemsJson += '{"key":"' + escapeJson(contactNames[i]) + '","value":"' + contactCounts[i].toString() + msgUnit + '"}';
  }

  let elementsJson =
    '{"type":"badge","text":"' + uniqueCount.toString() + escapeJson(tr(" personas atendidas", " contacts reached", " contacts répondus")) + '","color":"blue"},' +
    '{"type":"progress","value":' + aiProgressFloat + ',"label":"' + escapeJson(tr("Uso de IA: ", "AI Usage: ", "Utilisation IA : ")) + aiPercent.toString() + '%","color":"green"},' +
    '{"type":"key_value","items":[' +
      '{"key":"' + escapeJson(tr("Respuestas totales", "Total replies", "Réponses totales")) + '","value":"' + totalReplies.toString() + '"},' +
      '{"key":"' + escapeJson(tr("Respuestas con IA", "AI replies", "Réponses IA")) + '","value":"' + aiReplies.toString() + '"},' +
      '{"key":"' + escapeJson(tr("Respuestas predeterminadas", "Preset replies", "Réponses prédéfinies")) + '","value":"' + fallbackReplies.toString() + '"},' +
      '{"key":"' + escapeJson(tr("Personas únicas", "Unique contacts", "Contacts uniques")) + '","value":"' + uniqueCount.toString() + '"}' +
    ']},' +
    '{"type":"divider"},';

  if (maxTop > 0) {
    elementsJson +=
      '{"type":"text","content":"' + escapeJson(tr("Top contactos atendidos", "Top contacts", "Principaux contacts")) + '","style":"body","markdown":false},' +
      '{"type":"key_value","items":[' + topItemsJson + ']},' +
      '{"type":"divider"},';
  } else {
    elementsJson +=
      '{"type":"text","content":"' + escapeJson(tr("Aún no hay conversaciones registradas.", "No conversations recorded yet.", "Aucune conversation enregistrée.")) + '","style":"body","markdown":false},' +
      '{"type":"divider"},';
  }

  elementsJson +=
    '{"type":"button_row","buttons":[' +
      '{"label":"' + escapeJson(tr("Panel principal", "Main dashboard", "Panneau principal")) + '","action":"command","value":"/autoreply","style":"primary"},' +
      '{"label":"' + escapeJson(tr("Limpiar memoria", "Clear memory", "Effacer mémoire")) + '","action":"command","value":"/autoreply clear","style":"danger","confirm":true},' +
      '{"label":"' + escapeJson(tr("Actualizar", "Refresh", "Actualiser")) + '","action":"command","value":"/autoreply stats","style":"secondary"}' +
    ']}';

  const summary = tr("Estadísticas: ", "Statistics: ", "Statistiques : ") + totalReplies.toString() +
    tr(" respuestas a ", " replies to ", " réponses à ") + uniqueCount.toString() +
    tr(" personas.", " contacts.", " contacts.");

  return (
    '{"type":"ui","displayText":"' + escapeJson(summary) + '",' +
    '"ui":{' +
      '"title":"' + escapeJson(tr("Estadísticas Auto-Responder", "Auto-Responder Stats", "Statistiques Auto-Responder")) + '",' +
      '"subtitle":"' + escapeJson(tr("Resumen de mensajes y memoria", "Messages & memory summary", "Résumé des messages et mémoire")) + '",' +
      '"badge":"' + totalReplies.toString() + escapeJson(tr(" ENVÍOS", " SENT", " ENVOIS")) + '",' +
      '"badgeColor":"blue",' +
      '"icon":"analytics",' +
      '"hideText":true,' +
      '"elements":[' + elementsJson + ']' +
    '}}'
  );
}

// ─── Intérprete de Lenguaje Natural con IA (/autoreply <frase libre>) ──────

function invokeAiForNaturalCommand(userText: string): string {
  const sysPrompt =
    "You are the command parser for Chattree WhatsApp Auto-Responder. " +
    "Convert the user's natural language request (Spanish, English, or French) into ONE compact JSON object and NOTHING ELSE (no markdown, no explanation).\n" +
    'Schema: {"action":"update|status|config|stats|test|reset|clear","mode":"ai|preset|keep","message":"<new preset reply text or empty>","schedule":"always|window|keep","start":"HH:MM","end":"HH:MM","paused":"true|false|keep"}\n' +
    "Rules:\n" +
    '- Use 24-hour HH:MM for start/end (e.g. "10:00", "14:00", "20:00", "08:00").\n' +
    '- If user sets a custom fixed reply message (e.g. "di que estoy ocupado", "reply saying busy"), set "message" to that text and "mode":"preset" unless they explicitly asked for AI.\n' +
    '- If user asks to use AI, set "mode":"ai".\n' +
    '- If user asks for always/24-7/all day, set "schedule":"always".\n' +
    '- If user asks for a time range, set "schedule":"window" with "start" and "end".\n' +
    '- If user asks to pause/stop, set "paused":"true". If resume/activate/start, set "paused":"false".\n' +
    '- Keep unspecified fields as "keep" or "".';

  currentAsyncOp = "nl_interpret_cmd";
  HostApi.ai.complete(escapeJson(userText), escapeJson(sysPrompt), 256, "0.1");
  return '{"success":true,"pending":true}';
}

function applyNaturalCommandJson(aiRaw: string): string {
  const clean = stripThinkBlocks(aiRaw);
  const startBrace = clean.indexOf("{");
  const endBrace = clean.lastIndexOf("}");
  if (startBrace == -1 || endBrace <= startBrace) {
    return startStatusPanelFlow();
  }
  const obj = clean.substring(startBrace, endBrace + 1);
  const action = unescapeJson(findJsonString(obj, "action")).trim().toLowerCase();

  if (action == "stats") return buildStatsUiResponse();
  if (action == "config") return buildConfigUiResponse();
  if (action == "clear") {
    clearAllMemoryAndStats();
    return tr(
      "🗑️ Memoria conversacional por contacto y estadísticas limpiadas.",
      "🗑️ Per-contact conversation memory and statistics cleared.",
      "🗑️ Mémoire conversationnelle par contact et statistiques effacées."
    );
  }
  if (action == "reset") {
    storageSetSafe("total_replies_count", "0");
    storageSetSafe("last_notif_log", "");
    storageSetSafe("debug_last_reply_text", "");
    storageSetSafe("debug_last_status", tr("Reiniciado y listo.", "Reset and ready.", "Réinitialisé et prêt."));
    return tr(
      "✅ Contador y diagnóstico reiniciados.",
      "✅ Counter and diagnostics reset.",
      "✅ Compteur et diagnostics réinitialisés."
    );
  }
  if (action == "test") {
    currentAsyncOp = "getActive_for_test";
    HostApi.notifications.getActive('{"canReplyOnly":true,"excludeOngoing":true,"excludeFromMe":true}');
    return '{"success":true,"pending":true}';
  }

  let changed = false;

  const mode = unescapeJson(findJsonString(obj, "mode")).trim().toLowerCase();
  if (mode == "ai" || mode == "ia") {
    storageSetSafe("reply_mode", "ai");
    changed = true;
  } else if (mode == "preset" || mode == "fixed" || mode == "fijo" || mode == "fixe") {
    storageSetSafe("reply_mode", "preset");
    changed = true;
  }

  const msg = unescapeJson(findJsonString(obj, "message")).trim();
  if (msg.length > 0 && msg.toLowerCase() != "keep") {
    const safeMsg = msg.length > 1000 ? msg.substring(0, 1000) : msg;
    storageSetSafe("preset_message", safeMsg);
    changed = true;
  }

  const sched = unescapeJson(findJsonString(obj, "schedule")).trim().toLowerCase();
  if (sched == "always" || sched == "siempre" || sched == "toujours") {
    storageSetSafe("schedule_mode", "always");
    changed = true;
  } else if (sched == "window" || sched == "horario" || sched == "horaire") {
    const sTok = unescapeJson(findJsonString(obj, "start")).trim();
    const eTok = unescapeJson(findJsonString(obj, "end")).trim();
    const sMin = parseSingleTimeToken(sTok);
    const eMin = parseSingleTimeToken(eTok);
    if (sMin >= 0 && eMin >= 0 && sMin != eMin) {
      storageSetSafe("schedule_mode", "window");
      storageSetSafe("schedule_start_min", sMin.toString());
      storageSetSafe("schedule_end_min", eMin.toString());
      changed = true;
    }
  }

  const pausedStr = unescapeJson(findJsonString(obj, "paused")).trim().toLowerCase();
  if (pausedStr == "true") {
    storageSetSafe("is_paused", "1");
    changed = true;
  } else if (pausedStr == "false") {
    storageSetSafe("is_paused", "0");
    changed = true;
  }

  if (changed) {
    storageSetSafe(
      "debug_last_status",
      tr("Configuración actualizada por lenguaje natural.", "Settings updated via natural language.", "Paramètres mis à jour par langage naturel.")
    );
  }

  return startStatusPanelFlow();
}

// ─── Inicio del Flujo de Auto-Respuesta ────────────────────────────────────

function continueDispatchAfterScheduleCheck(): string {
  const mode = getReplyMode();
  if (mode == "preset") {
    const presetMsg = getPresetMessage();
    storageSetSafe("debug_prompt_source", tr("Modo mensaje predeterminado", "Preset message mode", "Mode message prédéfini"));
    return sendWhatsAppReplyText(presetMsg, false);
  }

  storageSetSafe(
    "debug_last_status",
    tr("Buscando nota '", "Searching note '", "Recherche de la note '") + PRIMARY_NOTE_TITLE + tr("' para ", "' for ", "' pour ") + pendingSender + "..."
  );
  currentAsyncOp = "notes_search_prompt";
  HostApi.notes.search(PRIMARY_NOTE_TITLE, 10);
  return '{"success":true,"pending":true}';
}

function dispatchWhatsAppReply(
  logicalId: string,
  sender: string,
  msgBody: string,
  postTime: string = "",
  forceReply: bool = false,
  eventUtcIso: string = ""
): string {
  if (!forceReply && isPaused()) {
    storageSetSafe("debug_last_status", tr("En pausa: mensaje omitido (", "Paused: message skipped (", "En pause : message ignoré (") + sender + ")");
    return '{"success":true,"skipped":"paused"}';
  }

  if (!forceReply && isAlreadyReplied(logicalId, postTime, msgBody)) {
    storageSetSafe("debug_last_status", tr("Omitido: Mensaje ya respondido (", "Skipped: Already replied (", "Ignoré : Déjà répondu (") + sender + ")");
    HostApi.log("[WhatsApp Auto-Responder] Mensaje ya respondido para " + logicalId);
    return '{"success":true,"skipped":"already_replied"}';
  }

  pendingLogicalId = logicalId;
  pendingSender = sender;
  pendingContactKey = buildContactKey(sender, logicalId);
  pendingMsgBody = msgBody;
  pendingPostTime = postTime;
  pendingEventUtcIso = eventUtcIso;
  pendingForceReply = forceReply;
  pendingPromptTitle = "";
  pendingSystemPrompt = "";

  storageSetSafe("last_notif_log", sender + ": " + (msgBody.length > 0 ? msgBody : tr("(mensaje multimedia o de texto)", "(media or text message)", "(message média ou texte)")));
  storageSetSafe("debug_last_logical_id", logicalId);

  if (!forceReply && getScheduleMode() == "window") {
    currentAsyncOp = "check_time_for_reply";
    HostApi.context.read();
    if (Chattree.isPendingAsync) {
      return '{"success":true,"pending":true}';
    }
  }

  return continueDispatchAfterScheduleCheck();
}

function startStatusPanelFlow(): string {
  statusListenerEnabled = false;
  statusNoteFound = false;
  statusNoteTitle = "";
  statusNoteLength = 0;
  statusLocalMinutes = -1;

  currentAsyncOp = "status_get_notif";
  HostApi.notifications.getStatus();
  return '{"success":true,"pending":true}';
}

function normalizeCommandInput(raw: string): string {
  let s = raw.trim();
  const langIdx = s.indexOf("lang=");
  if (langIdx != -1) {
    s = s.substring(0, langIdx).trim();
  }
  return s;
}

// ─── Lógica Principal del Auto-Respondedor ─────────────────────────────────

function handleExecution(input: string): string {
  detectAndSaveLang(input);
  const rawClean = normalizeCommandInput(input);
  const cleanCmd = rawClean.toLowerCase();

  // Caso 1: Comandos directos de control y configuración (ES / EN / FR)
  if (cleanCmd == "reset" || cleanCmd == "reiniciar" || cleanCmd == "reinitialiser") {
    storageSetSafe("total_replies_count", "0");
    storageSetSafe("last_notif_log", "");
    storageSetSafe("debug_last_logical_id", "");
    storageSetSafe("debug_last_raw_input", "");
    storageSetSafe("debug_last_status", tr("Listo y a la espera de notificaciones", "Ready and waiting for notifications", "Prêt et en attente de notifications"));
    storageSetSafe("debug_last_reply_result", "");
    storageSetSafe("debug_prompt_source", "");
    storageSetSafe("debug_last_ai_model", "");
    storageSetSafe("debug_last_reply_text", "");
    return tr(
      "✅ Contador, registros y diagnóstico de WhatsApp Auto-Responder reiniciados.",
      "✅ WhatsApp Auto-Responder counter, logs, and diagnostics reset.",
      "✅ Compteur, journaux et diagnostics de WhatsApp Auto-Responder réinitialisés."
    );
  }

  if (cleanCmd == "pause" || cleanCmd == "pausa" || cleanCmd == "pausar") {
    storageSetSafe("is_paused", "1");
    storageSetSafe("debug_last_status", tr("Pausado por el usuario.", "Paused by user.", "Mis en pause par l'utilisateur."));
    return startStatusPanelFlow();
  }

  if (cleanCmd == "resume" || cleanCmd == "unpause" || cleanCmd == "reanudar" || cleanCmd == "reprendre") {
    storageSetSafe("is_paused", "0");
    storageSetSafe("debug_last_status", tr("Reactivado y esperando notificaciones.", "Resumed and waiting for notifications.", "Repris et en attente de notifications."));
    return startStatusPanelFlow();
  }

  if (cleanCmd == "clear" || cleanCmd == "limpiar" || cleanCmd == "effacer") {
    clearAllMemoryAndStats();
    return tr(
      "🗑️ Memoria conversacional por contacto y estadísticas limpiadas.",
      "🗑️ Per-contact conversation memory and statistics cleared.",
      "🗑️ Mémoire conversationnelle par contact et statistiques effacées."
    );
  }

  if (cleanCmd == "stats" || cleanCmd == "estadisticas" || cleanCmd == "estadísticas" || cleanCmd == "statistiques") {
    return buildStatsUiResponse();
  }

  if (cleanCmd == "config" || cleanCmd == "ajustes" || cleanCmd == "settings" || cleanCmd == "parametres" || cleanCmd == "paramètres") {
    return buildConfigUiResponse();
  }

  // Cambiar modo: IA vs Mensaje Predeterminado
  if (
    cleanCmd == "mode ai" ||
    cleanCmd == "mode ia" ||
    cleanCmd == "modo ia" ||
    cleanCmd == "modo ai" ||
    cleanCmd == "ia" ||
    cleanCmd == "ai"
  ) {
    storageSetSafe("reply_mode", "ai");
    storageSetSafe("debug_last_status", tr("Modo cambiado a: Responder con IA.", "Mode switched to: AI Reply.", "Mode changé : Réponse avec IA."));
    return startStatusPanelFlow();
  }

  if (
    cleanCmd == "mode preset" ||
    cleanCmd == "mode fixed" ||
    cleanCmd == "mode fixe" ||
    cleanCmd == "mode fijo" ||
    cleanCmd == "modo fijo" ||
    cleanCmd == "modo predeterminado" ||
    cleanCmd == "fijo" ||
    cleanCmd == "predeterminado" ||
    cleanCmd == "preset" ||
    cleanCmd == "fixe"
  ) {
    storageSetSafe("reply_mode", "preset");
    storageSetSafe("debug_last_status", tr("Modo cambiado a: Mensaje predeterminado.", "Mode switched to: Preset message.", "Mode changé : Message prédéfini."));
    return startStatusPanelFlow();
  }

  // Configurar el texto del mensaje predeterminado (/autoreply msg <texto>)
  if (
    cleanCmd.startsWith("msg ") ||
    cleanCmd.startsWith("mensaje ") ||
    cleanCmd.startsWith("message ") ||
    cleanCmd.startsWith("preset ")
  ) {
    const spIdx = rawClean.indexOf(" ");
    let newMsg = spIdx != -1 ? rawClean.substring(spIdx + 1).trim() : "";
    if (
      newMsg.length >= 2 &&
      ((newMsg.startsWith('"') && newMsg.endsWith('"')) ||
        (newMsg.startsWith("'") && newMsg.endsWith("'")))
    ) {
      newMsg = newMsg.substring(1, newMsg.length - 1).trim();
    }
    if (newMsg.length == 0) {
      return tr(
        "⚠️ Escribe el mensaje después del comando. Ejemplo: `/autoreply msg Hola, en este momento no estoy disponible.`",
        "⚠️ Type your message after the command. Example: `/autoreply msg Hi, I am currently unavailable.`",
        "⚠️ Écrivez votre message après la commande. Exemple : `/autoreply msg Bonjour, je suis indisponible.`"
      );
    }
    if (newMsg.length > 1000) {
      newMsg = newMsg.substring(0, 1000);
    }
    storageSetSafe("preset_message", newMsg);
    storageSetSafe("debug_last_status", tr("Mensaje predeterminado actualizado.", "Preset message updated.", "Message prédéfini mis à jour."));
    return startStatusPanelFlow();
  }

  // Configurar horarios (/autoreply horario | schedule | horaire)
  if (cleanCmd == "horario" || cleanCmd == "schedule" || cleanCmd == "horarios" || cleanCmd == "horaire" || cleanCmd == "horaires") {
    return buildConfigUiResponse();
  }

  if (cleanCmd == "siempre" || cleanCmd == "always" || cleanCmd == "toujours" || cleanCmd == "24/7") {
    storageSetSafe("schedule_mode", "always");
    storageSetSafe("debug_last_status", tr("Horario actualizado: Siempre activo (24/7).", "Schedule updated: Always active (24/7).", "Horaire mis à jour : Toujours actif (24h/24)."));
    return startStatusPanelFlow();
  }

  if (cleanCmd.startsWith("horario ") || cleanCmd.startsWith("schedule ") || cleanCmd.startsWith("horaire ")) {
    const spIdx = cleanCmd.indexOf(" ");
    const schedArgs = spIdx != -1 ? cleanCmd.substring(spIdx + 1).trim() : "";
    if (
      schedArgs == "siempre" ||
      schedArgs == "always" ||
      schedArgs == "toujours" ||
      schedArgs == "off" ||
      schedArgs == "24/7" ||
      schedArgs == "todo el dia" ||
      schedArgs == "todo el día" ||
      schedArgs == "all day"
    ) {
      storageSetSafe("schedule_mode", "always");
      storageSetSafe("debug_last_status", tr("Horario actualizado: Siempre activo (24/7).", "Schedule updated: Always active (24/7).", "Horaire mis à jour : Toujours actif (24h/24)."));
      return startStatusPanelFlow();
    }

    const parsed = parseScheduleRangeInput(schedArgs);
    if (!parsed.valid) {
      return tr(
        "⚠️ Formato de horario no reconocido. Ejemplos:\n• `/autoreply horario siempre`\n• `/autoreply horario 09:00 18:00`\n• `/autoreply horario 9am 6pm`",
        "⚠️ Unrecognized schedule format. Examples:\n• `/autoreply schedule always`\n• `/autoreply schedule 09:00 18:00`\n• `/autoreply schedule 9am 6pm`",
        "⚠️ Format d'horaire non reconnu. Exemples :\n• `/autoreply horaire toujours`\n• `/autoreply horaire 09:00 18:00`\n• `/autoreply horaire 9h 18h`"
      );
    }

    storageSetSafe("schedule_mode", "window");
    storageSetSafe("schedule_start_min", parsed.startMin.toString());
    storageSetSafe("schedule_end_min", parsed.endMin.toString());
    storageSetSafe(
      "debug_last_status",
      tr("Horario configurado: ", "Schedule set: ", "Horaire défini : ") + formatMinutes12h(parsed.startMin) + tr(" a ", " to ", " à ") + formatMinutes12h(parsed.endMin)
    );
    return startStatusPanelFlow();
  }

  // Ajuste manual opcional de zona horaria (/autoreply tz -6)
  if (cleanCmd.startsWith("tz ")) {
    const tzHours = safeParseSignedInt(cleanCmd.substring(3).trim(), -99);
    if (tzHours < -12 || tzHours > 14) {
      return tr(
        "⚠️ Usa una zona horaria válida en horas UTC, por ejemplo: `/autoreply tz -6`",
        "⚠️ Use a valid UTC hour offset, for example: `/autoreply tz -6`",
        "⚠️ Utilisez un décalage horaire UTC valide, par exemple : `/autoreply tz +1`"
      );
    }
    storageSetSafe("tz_offset_min", (tzHours * 60).toString());
    return "✅ UTC" + (tzHours >= 0 ? "+" : "") + tzHours.toString();
  }

  // Caso 2: Comando explícito de prueba (/autoreply test)
  if (cleanCmd == "test" || cleanCmd == "force" || cleanCmd == "probar" || cleanCmd == "tester") {
    currentAsyncOp = "getActive_for_test";
    HostApi.notifications.getActive('{"canReplyOnly":true,"excludeOngoing":true,"excludeFromMe":true}');
    return '{"success":true,"pending":true}';
  }

  // Caso 3: Evento de notificación en tiempo real
  const isNotificationEvent =
    input.indexOf("device.notification") != -1 ||
    input.indexOf("com.whatsapp") != -1 ||
    input.indexOf('"logicalId"') != -1 ||
    input.indexOf("HostEvent") != -1;

  if (isNotificationEvent) {
    const snippet = input.length > 300 ? input.substring(0, 300) : input;
    storageSetSafe("debug_last_raw_input", snippet);
    let logicalId = unescapeJson(findJsonString(input, "logicalId"));
    if (logicalId.length == 0) {
      logicalId = unescapeJson(findJsonString(input, "notificationKey"));
    }

    if (logicalId.length > 0) {
      if (findJsonBool(input, "isGroupSummary")) {
        storageSetSafe("debug_last_status", tr("Omitido: Resumen de grupo", "Skipped: Group summary", "Ignoré : Résumé de groupe"));
        return '{"success":true,"skipped":"group_summary"}';
      }
      if (findJsonBool(input, "isOngoing")) {
        storageSetSafe("debug_last_status", tr("Omitido: Notificación persistente", "Skipped: Ongoing notification", "Ignoré : Notification persistante"));
        return '{"success":true,"skipped":"ongoing"}';
      }
      if (findJsonBool(input, "isFromMe")) {
        storageSetSafe("debug_last_status", tr("Omitido: Mensaje propio", "Skipped: Own message", "Ignoré : Propre message"));
        return '{"success":true,"skipped":"from_me"}';
      }
      if (input.indexOf('"canReply":false') != -1 || input.indexOf('"canReply": false') != -1) {
        storageSetSafe("debug_last_status", tr("Omitido: Sin opción de respuesta", "Skipped: Not repliable", "Ignoré : Non répondable"));
        return '{"success":true,"skipped":"not_repliable"}';
      }

      let msgBody = unescapeJson(findJsonString(input, "body"));
      if (msgBody.length == 0) {
        msgBody = unescapeJson(findJsonString(input, "text"));
      }
      const sender = unescapeJson(findJsonString(input, "title"));
      const postTime = findJsonNumberString(input, "postTime");
      const eventTimestamp = unescapeJson(findJsonString(input, "timestamp"));
      return dispatchWhatsAppReply(
        logicalId,
        sender.length > 0 ? sender : "WhatsApp",
        msgBody,
        postTime,
        false,
        eventTimestamp
      );
    }

    currentAsyncOp = "getActive_for_event";
    HostApi.notifications.getActive('{"canReplyOnly":true,"excludeOngoing":true,"excludeFromMe":true}');
    return '{"success":true,"pending":true}';
  }

  // Caso 4: Lenguaje natural libre después de /autoreply (ej. "/autoreply responde de 9am a 6pm diciendo estoy ocupado")
  if (rawClean.length > 0 && cleanCmd != "status" && cleanCmd != "estado" && cleanCmd != "panel" && cleanCmd != "statut") {
    return invokeAiForNaturalCommand(rawClean);
  }

  // Caso 5: Invocación de panel de estado (/autoreply sin argumentos)
  return startStatusPanelFlow();
}

// ─── Universal ABI v2 ───────────────────────────────────────────────────────

export function chattree_allocate(size: usize): usize {
  return heap.alloc(size);
}

export function chattree_deallocate(ptr: usize, size: usize): void {
  heap.free(ptr);
}

export function chattree_dispatch(reqPtr: usize, reqLen: usize): u64 {
  Chattree.isPendingAsync = false;
  const input = Chattree.readUtf8(reqPtr, reqLen);
  const result = handleExecution(input);

  if (Chattree.isPendingAsync) {
    return 0;
  }

  return Chattree.writeUtf8(result);
}

export function resume(resPtr: usize, resLen: usize): u64 {
  Chattree.isPendingAsync = false;
  const hostResponse = Chattree.readUtf8(resPtr, resLen);
  const op = currentAsyncOp;
  currentAsyncOp = "";

  const logPreview = hostResponse.length > 240
    ? hostResponse.substring(0, 240) + "... (len=" + hostResponse.length.toString() + ")"
    : hostResponse;
  HostApi.log("[WhatsApp Auto-Responder] Resume op=" + op + " response=" + logPreview);

  // ── Resultado del Intérprete de Lenguaje Natural ────────────────────────
  if (op == "nl_interpret_cmd") {
    const rawText = unescapeJson(findJsonString(hostResponse, "text"));
    const out = applyNaturalCommandJson(rawText);
    return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8(out);
  }

  // ── Verificación de Horario Local antes de Auto-Responder ────────────────
  if (op == "check_time_for_reply") {
    const localIso = unescapeJson(findJsonString(hostResponse, "timestamp"));
    let nowMinutes: i32 = -1;
    if (localIso.length > 0 && !localIso.endsWith("Z")) {
      nowMinutes = parseIsoMinutesOfDay(localIso);
      calibrateTzOffsetIfPossible(nowMinutes, pendingPostTime, pendingEventUtcIso);
    } else {
      nowMinutes = getFallbackLocalMinutes(pendingPostTime, pendingEventUtcIso);
    }

    if (nowMinutes >= 0) {
      const startMin = getScheduleStartMinutes();
      const endMin = getScheduleEndMinutes();
      if (!isWithinScheduleWindow(nowMinutes, startMin, endMin)) {
        storageSetSafe(
          "debug_last_status",
          tr("Omitido (", "Skipped (", "Ignoré (") + pendingSender + tr("): Fuera de horario (", "): Outside schedule (", ") : Hors horaire (") +
          formatMinutes12h(nowMinutes) + "). " + tr("Activo de ", "Active from ", "Actif de ") +
          formatMinutes12h(startMin) + tr(" a ", " to ", " à ") + formatMinutes12h(endMin)
        );
        return Chattree.writeUtf8('{"success":true,"skipped":"outside_schedule"}');
      }
    }

    const res = continueDispatchAfterScheduleCheck();
    return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8(res);
  }

  // ── Cadena de Nota systempromt + IA ─────────────────────────────────────
  if (op == "notes_search_prompt" || op == "notes_search_prompt_fallback") {
    const match = findNoteInSearchResponse(hostResponse);
    if (match.found) {
      pendingPromptTitle = match.title;
      if (match.content.trim().length > 0) {
        invokeAiForReply(match.content, match.title, false);
      } else if (match.id.length > 0) {
        currentAsyncOp = "notes_get_prompt";
        HostApi.notes.get(escapeJson(match.id));
      } else {
        invokeAiForReply("", match.title, false);
      }
      return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8('{"success":true}');
    }

    if (op == "notes_search_prompt") {
      currentAsyncOp = "notes_search_prompt_fallback";
      HostApi.notes.search(SECONDARY_NOTE_TITLE, 10);
      return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8('{"success":true}');
    }

    const cachedPrompt = parseStorageValue(HostApi.storage.get("cached_system_prompt")).trim();
    if (cachedPrompt.length > 0) {
      const cachedTitle = parseStorageValue(HostApi.storage.get("cached_prompt_title")).trim();
      invokeAiForReply(cachedPrompt, cachedTitle.length > 0 ? cachedTitle + " (caché)" : PRIMARY_NOTE_TITLE + " (caché)", false);
      return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8('{"success":true}');
    }

    storageSetSafe("debug_prompt_source", "Respaldo predeterminado (nota no encontrada)");
    sendWhatsAppReplyText(getPresetMessage(), false);
    return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8('{"success":true}');
  }

  if (op == "notes_get_prompt") {
    const noteContent = unescapeJson(findJsonString(hostResponse, "content")).trim();
    const titleUsed = pendingPromptTitle.length > 0 ? pendingPromptTitle : PRIMARY_NOTE_TITLE;
    if (noteContent.length > 0) {
      invokeAiForReply(noteContent, titleUsed, false);
    } else {
      invokeAiForReply("", titleUsed, false);
    }
    return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8('{"success":true}');
  }

  if (op == "ai_complete" || op == "ai_complete_retry") {
    const modelId = unescapeJson(findJsonString(hostResponse, "modelId"));
    const engine = unescapeJson(findJsonString(hostResponse, "engine"));
    if (modelId.length > 0) {
      storageSetSafe("debug_last_ai_model", modelId + (engine.length > 0 ? " (" + engine + ")" : ""));
    }

    const rawText = unescapeJson(findJsonString(hostResponse, "text"));
    const aiText = stripThinkBlocks(rawText);
    if (aiText.length > 0) {
      sendWhatsAppReplyText(aiText, true);
    } else if (op == "ai_complete" && pendingSystemPrompt.length > 0) {
      HostApi.log("[WhatsApp Auto-Responder] ai.complete vacío en 1er intento, reintentando...");
      invokeAiForReply(pendingSystemPrompt, pendingPromptTitle, true);
    } else {
      const errSnippet = hostResponse.length > 140 ? hostResponse.substring(0, 140) : hostResponse;
      storageSetSafe("debug_last_status", "IA no devolvió texto tras reintento; usando predeterminado: " + errSnippet);
      sendWhatsAppReplyText(getPresetMessage(), false);
    }
    return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8('{"success":true}');
  }

  if (op == "reply") {
    storageSetSafe("debug_last_reply_result", hostResponse);
    if (hostResponse.indexOf('"success":true') != -1 || hostResponse.indexOf('"replied":true') != -1) {
      markReplied(pendingLogicalId, pendingPostTime, pendingMsgBody);
      const currentCount = storageGetInt("total_replies_count") + 1;
      storageSetSafe("total_replies_count", currentCount.toString());
      storageSetSafe("debug_last_reply_text", pendingReplyText);
      storageSetSafe(
        "debug_last_status",
        pendingReplyIsAi ? "Auto-respuesta IA enviada con éxito." : "Mensaje predeterminado enviado con éxito."
      );

      // Guardar memoria conversacional del contacto y estadísticas síncronamente
      appendContactHistory(pendingContactKey, pendingSender, pendingMsgBody, pendingReplyText);
      recordContactStats(pendingContactKey, pendingSender, pendingReplyIsAi);

      const finalOutput = '{"type":"direct","displayText":"Auto-respuesta enviada: \\"' + escapeJson(pendingReplyText) + '\\""}';
      return Chattree.writeUtf8(finalOutput);
    } else {
      storageSetSafe("debug_last_status", "Fallo al enviar respuesta: " + hostResponse);
      const errOutput = '{"type":"direct","displayText":"❌ Fallo al enviar auto-respuesta: ' + escapeJson(hostResponse) + '"}';
      return Chattree.writeUtf8(errOutput);
    }
  }

  // ── Panel de Estado en Flutter (/autoreply) ─────────────────────────────
  if (op == "status_get_notif") {
    statusListenerEnabled = findJsonBool(hostResponse, "isListenerEnabled");
    currentAsyncOp = "status_get_time";
    HostApi.context.read();
    if (Chattree.isPendingAsync) {
      return 0;
    }
    currentAsyncOp = "status_search_note";
    HostApi.notes.search(PRIMARY_NOTE_TITLE, 10);
    return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8(buildStatusUiResponse());
  }

  if (op == "status_get_time") {
    const localIso = unescapeJson(findJsonString(hostResponse, "timestamp"));
    if (localIso.length > 0 && !localIso.endsWith("Z")) {
      statusLocalMinutes = parseIsoMinutesOfDay(localIso);
    }
    currentAsyncOp = "status_search_note";
    HostApi.notes.search(PRIMARY_NOTE_TITLE, 10);
    return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8(buildStatusUiResponse());
  }

  if (op == "status_search_note" || op == "status_search_note_fallback") {
    const match = findNoteInSearchResponse(hostResponse);
    if (match.found) {
      statusNoteFound = true;
      statusNoteTitle = match.title;
      const trimmedLen = match.content.trim().length;
      if (trimmedLen > 0) {
        statusNoteLength = trimmedLen;
        return Chattree.writeUtf8(buildStatusUiResponse());
      }
      if (match.id.length > 0) {
        currentAsyncOp = "status_get_note";
        HostApi.notes.get(escapeJson(match.id));
        return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8(buildStatusUiResponse());
      }
      return Chattree.writeUtf8(buildStatusUiResponse());
    }

    if (op == "status_search_note") {
      currentAsyncOp = "status_search_note_fallback";
      HostApi.notes.search(SECONDARY_NOTE_TITLE, 10);
      return Chattree.isPendingAsync ? 0 : Chattree.writeUtf8(buildStatusUiResponse());
    }

    return Chattree.writeUtf8(buildStatusUiResponse());
  }

  if (op == "status_get_note") {
    const content = unescapeJson(findJsonString(hostResponse, "content")).trim();
    statusNoteLength = content.length;
    return Chattree.writeUtf8(buildStatusUiResponse());
  }

  // ── Notificaciones activas (evento o /autoreply test) ───────────────────
  if (op == "getActive_for_event" || op == "getActive_for_test") {
    const isTest = op == "getActive_for_test";
    let searchFrom: i32 = 0;
    let firstLogicalId = "";
    let firstSender = "WhatsApp";
    let firstBody = "";
    let firstPostTime = "";

    while (true) {
      const keyIdx = hostResponse.indexOf('"logicalId"', searchFrom);
      if (keyIdx == -1) break;

      const logicalId = unescapeJson(findJsonString(hostResponse, "logicalId", keyIdx));
      searchFrom = keyIdx + 11;
      if (logicalId.length == 0) continue;

      const nextKeyIdx = hostResponse.indexOf('"logicalId"', searchFrom);
      const itemSlice = nextKeyIdx != -1
        ? hostResponse.substring(keyIdx, nextKeyIdx)
        : hostResponse.substring(keyIdx);

      if (findJsonBool(itemSlice, "isGroupSummary") ||
          findJsonBool(itemSlice, "isOngoing") ||
          findJsonBool(itemSlice, "isFromMe")) {
        continue;
      }

      let msgBody = unescapeJson(findJsonString(itemSlice, "body"));
      if (msgBody.length == 0) msgBody = unescapeJson(findJsonString(itemSlice, "text"));
      const sender = unescapeJson(findJsonString(itemSlice, "title"));
      const displaySender = sender.length > 0 ? sender : "WhatsApp";
      const postTime = findJsonNumberString(itemSlice, "postTime");

      if (firstLogicalId.length == 0) {
        firstLogicalId = logicalId;
        firstSender = displaySender;
        firstBody = msgBody;
        firstPostTime = postTime;
      }

      if (!isAlreadyReplied(logicalId, postTime, msgBody)) {
        dispatchWhatsAppReply(logicalId, displaySender, msgBody, postTime, false);
        if (Chattree.isPendingAsync) {
          return 0;
        }
        return Chattree.writeUtf8('{"success":true}');
      }
    }

    if (isTest && firstLogicalId.length > 0) {
      dispatchWhatsAppReply(firstLogicalId, firstSender, firstBody, firstPostTime, true);
      if (Chattree.isPendingAsync) {
        return 0;
      }
      return Chattree.writeUtf8('{"success":true}');
    }

    if (isTest) {
      return Chattree.writeUtf8("ℹ️ No hay ninguna notificación activa de WhatsApp con opción de respuesta en la barra de estado en este momento.");
    }
    return Chattree.writeUtf8('{"success":true,"skipped":"no_pending_unreplied"}');
  }

  return Chattree.writeUtf8(hostResponse);
}

// ─── Legacy ABI v1 ─────────────────────────────────────────────────────────

export function autoreply(inputOffset: usize = 0, inputLength: usize = 0): i32 {
  Chattree.isPendingAsync = false;
  const input = Chattree.getInput(inputOffset, inputLength);
  const response = handleExecution(input);

  if (Chattree.isPendingAsync) {
    return 0;
  }

  return Chattree.setOutput(response);
}

// ─── Custom Abort Handler ──────────────────────────────────────────────────
export function abort(message: usize, fileName: usize, lineNumber: u32, columnNumber: u32): void {
  unreachable();
}
