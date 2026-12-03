// Chattree Plugin SDK for AssemblyScript / WebAssembly
// Provides high-level abstractions over Chattree memory layouts, ABI contracts, and Host APIs.

@external("chattree", "host_call")
declare function host_call(
  reqPtr: usize,
  reqLen: usize,
  resPtr: usize,
  resMaxLen: usize
): i32;

export class Chattree {
  // Legacy ABI v1 Memory Offsets
  static readonly DEFAULT_INPUT_OFFSET: usize = 0;
  static readonly DEFAULT_OUTPUT_OFFSET: usize = 1024;
  static readonly SCRATCH_MAX_LEN: usize = 65536;
  private static _scratchResPtr: usize = 0;

  // Track if an asynchronous Host API operation has been yielded
  static isPendingAsync: bool = false;

  private static getScratchResPtr(): usize {
    if (Chattree._scratchResPtr == 0) {
      Chattree._scratchResPtr = heap.alloc(Chattree.SCRATCH_MAX_LEN);
    }
    return Chattree._scratchResPtr;
  }

  /**
   * Reads raw UTF-8 input string passed by Chattree at inputOffset (ABI v1).
   */
  static getInput(inputOffset: usize = Chattree.DEFAULT_INPUT_OFFSET, length: usize = 1024): string {
    if (length == 0) return "";
    const tempBuf = new ArrayBuffer(length as i32);
    memory.copy(changetype<usize>(tempBuf), inputOffset, length);
    const bytes = Uint8Array.wrap(tempBuf);
    let strLen = bytes.length;
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) {
        strLen = i;
        break;
      }
    }
    if (strLen == 0) return "";
    const cleanBuf = new ArrayBuffer(strLen);
    memory.copy(changetype<usize>(cleanBuf), inputOffset, strLen);
    return String.UTF8.decode(cleanBuf, false);
  }

  /**
   * Writes the output string into WASM memory starting at outputOffset (ABI v1).
   * Returns the byte length written (to be returned by the plugin entrypoint).
   */
  static setOutput(text: string, outputOffset: usize = Chattree.DEFAULT_OUTPUT_OFFSET): i32 {
    const buf = String.UTF8.encode(text);
    const bytes = Uint8Array.wrap(buf);
    for (let i = 0; i < bytes.length; i++) {
      store<u8>(outputOffset + i, bytes[i]);
    }
    return bytes.length;
  }

  /**
   * Universal ABI v2: Packs pointer and length into a single 64-bit integer descriptor.
   */
  static packDescriptor(ptr: usize, len: usize): u64 {
    return ((ptr as u64) << 32) | (len as u64);
  }

  /**
   * Universal ABI v2: Extracts pointer from a 64-bit descriptor.
   */
  static unpackPointer(descriptor: u64): usize {
    return (descriptor >> 32) as usize;
  }

  /**
   * Universal ABI v2: Extracts length from a 64-bit descriptor.
   */
  static unpackLength(descriptor: u64): usize {
    return (descriptor & 0xffffffff) as usize;
  }

  /**
   * Universal ABI v2: Reads a UTF-8 string from dynamic linear memory.
   */
  static readUtf8(ptr: usize, len: usize): string {
    if (len == 0) return "";
    const buf = new ArrayBuffer(len as i32);
    memory.copy(changetype<usize>(buf), ptr, len);
    return String.UTF8.decode(buf, false);
  }

  /**
   * Universal ABI v2: Allocates linear memory and writes a UTF-8 string into it.
   * Returns packed descriptor `(ptr << 32) | len`.
   */
  static writeUtf8(text: string): u64 {
    const buf = String.UTF8.encode(text);
    const len = buf.byteLength as usize;
    const ptr = heap.alloc(len);
    memory.copy(ptr, changetype<usize>(buf), len);
    return Chattree.packDescriptor(ptr, len);
  }

  /**
   * Performs a call to Chattree Host API.
   * - For synchronous APIs, returns response string directly.
   * - For asynchronous APIs, sets `Chattree.isPendingAsync = true` and yields.
   */
  static callHost(api: string, operation: string, payloadJson: string = "{}"): string {
    const requestJson = '{"api":"' + api + '","operation":"' + operation + '","payload":' + payloadJson + '}';
    const reqBuf = String.UTF8.encode(requestJson);
    const reqLen = reqBuf.byteLength;
    if (reqLen <= 0) {
      return "";
    }

    const reqPtr = changetype<usize>(reqBuf);
    const resPtr = Chattree.getScratchResPtr();

    const resLen = host_call(
      reqPtr,
      reqLen as usize,
      resPtr,
      Chattree.SCRATCH_MAX_LEN
    );

    if (resLen == 0) {
      // Async yield signaled by host
      Chattree.isPendingAsync = true;
      return "";
    }

    if (resLen < 0) {
      return "";
    }

    const cleanBuf = new ArrayBuffer(resLen);
    memory.copy(changetype<usize>(cleanBuf), resPtr, resLen as usize);
    return String.UTF8.decode(cleanBuf, false);
  }
}

// ─── Complete Host API Abstraction (20 Namespaces) ─────────────────────────

export class HostApi {
  // Core & Diagnostics
  static log(message: string): void {
    const capped = message.length > 2048
      ? message.substring(0, 2048) + "... [truncated]"
      : message;
    let parts: Array<string> | null = null;
    let last = 0;
    for (let i = 0; i < capped.length; i++) {
      const ch = capped.charCodeAt(i);
      let esc = "";
      if (ch == 34) esc = '\\"';
      else if (ch == 92) esc = "\\\\";
      else if (ch == 10) esc = "\\n";
      else if (ch == 13) esc = "\\r";
      else if (ch == 9) esc = "\\t";
      else if (ch < 32) esc = " ";
      if (esc.length > 0) {
        if (parts === null) parts = new Array<string>();
        if (i > last) parts.push(capped.substring(last, i));
        parts.push(esc);
        last = i + 1;
      }
    }
    let escaped = capped;
    if (parts !== null) {
      if (last < capped.length) parts.push(capped.substring(last));
      escaped = parts.join("");
    }
    Chattree.callHost("core", "log", '{"message":"' + escaped + '"}');
  }

  // Persistent Isolated Storage
  static storage: StorageApi = new StorageApi();

  // Relational SQLite Database
  static database: DatabaseApi = new DatabaseApi();

  // Network & HTTP
  static network: NetworkApi = new NetworkApi();

  // Bidirectional WebSockets
  static websocket: WebSocketApi = new WebSocketApi();

  // Declarative UI Components (Mini-apps)
  static ui: UiApi = new UiApi();

  // Background Task Scheduler & Cron
  static scheduler: SchedulerApi = new SchedulerApi();

  // Local & Remote AI (Inference & Embeddings)
  static ai: AiApi = new AiApi();

  // Local Notifications & Notification Hub
  static notifications: NotificationsApi = new NotificationsApi();

  // Files & Sandboxed Documents
  static files: FilesApi = new FilesApi();

  // Chattree Notes CRUD & Search
  static notes: NotesApi = new NotesApi();

  // Chattree Reminders CRUD & Schedule
  static reminders: RemindersApi = new RemindersApi();

  // Chat Context & History
  static context: ContextApi = new ContextApi();

  // Location & GPS
  static location: LocationApi = new LocationApi();

  // Camera & Gallery Capture
  static camera: CameraApi = new CameraApi();

  // Device Contacts
  static contacts: ContactsApi = new ContactsApi();

  // Device Calendar Events
  static calendar: CalendarApi = new CalendarApi();

  // Native Email (IMAP/SMTP)
  static email: EmailApi = new EmailApi();

  // System Clipboard
  static clipboard: ClipboardApi = new ClipboardApi();

  // System Share Sheet
  static share: ShareApi = new ShareApi();

  // System Open (URLs and Apps)
  static open: OpenApi = new OpenApi();
}

// ─── Namespace Handlers ─────────────────────────────────────────────────────

class StorageApi {
  get(key: string): string {
    return Chattree.callHost("storage", "get", '{"key":"' + key + '"}');
  }

  set(key: string, value: string): void {
    Chattree.callHost("storage", "set", '{"key":"' + key + '","value":"' + value + '"}');
  }

  delete(key: string): void {
    Chattree.callHost("storage", "delete", '{"key":"' + key + '"}');
  }

  has(key: string): string {
    return Chattree.callHost("storage", "has", '{"key":"' + key + '"}');
  }

  keys(): string {
    return Chattree.callHost("storage", "keys", "{}");
  }
}

class DatabaseApi {
  execute(sql: string, paramsJson: string = "[]"): string {
    return Chattree.callHost("database", "execute", '{"sql":"' + sql + '","params":' + paramsJson + '}');
  }

  query(sql: string, paramsJson: string = "[]"): string {
    return Chattree.callHost("database", "query", '{"sql":"' + sql + '","params":' + paramsJson + '}');
  }

  transaction(statementsJson: string): string {
    return Chattree.callHost("database", "transaction", '{"statements":' + statementsJson + '}');
  }
}

class NetworkApi {
  fetch(url: string, method: string = "GET", body: string = "", headersJson: string = "{}"): string {
    const payload = '{"url":"' + url + '","method":"' + method + '","body":"' + body + '","headers":' + headersJson + '}';
    return Chattree.callHost("network", "http_request", payload);
  }
}

class WebSocketApi {
  connect(url: string, headersJson: string = "{}"): string {
    return Chattree.callHost("websocket", "connect", '{"url":"' + url + '","headers":' + headersJson + '}');
  }

  send(message: string): string {
    return Chattree.callHost("websocket", "send", '{"message":"' + message + '"}');
  }

  close(): string {
    return Chattree.callHost("websocket", "close", "{}");
  }

  status(): string {
    return Chattree.callHost("websocket", "status", "{}");
  }
}

class UiApi {
  renderCard(cardJson: string): string {
    return Chattree.callHost("ui", "render", '{"card":' + cardJson + '}');
  }

  updateBadge(text: string, variant: string = "info"): string {
    return Chattree.callHost("ui", "update_badge", '{"text":"' + text + '","variant":"' + variant + '"}');
  }

  formAction(action: string, payloadJson: string = "{}"): string {
    return Chattree.callHost("ui", "form_action", '{"action":"' + action + '","payload":' + payloadJson + '}');
  }
}

class SchedulerApi {
  schedule(taskId: string, cronOrInterval: string, payloadJson: string = "{}"): string {
    return Chattree.callHost("scheduler", "schedule_task", '{"taskId":"' + taskId + '","cron":"' + cronOrInterval + '","payload":' + payloadJson + '}');
  }

  cancel(taskId: string): string {
    return Chattree.callHost("scheduler", "cancel_task", '{"taskId":"' + taskId + '"}');
  }

  list(): string {
    return Chattree.callHost("scheduler", "list_tasks", "{}");
  }
}

class AiApi {
  complete(
    prompt: string,
    systemPrompt: string = "",
    maxTokens: i32 = 512,
    temperature: string = "0.7"
  ): string {
    let payload = '{"prompt":"' + prompt + '"';
    if (systemPrompt.length > 0) {
      payload += ',"systemPrompt":"' + systemPrompt + '"';
    }
    payload += ',"maxTokens":' + maxTokens.toString() + ',"temperature":' + temperature + '}';
    return Chattree.callHost("ai", "complete", payload);
  }

  embeddings(text: string): string {
    return Chattree.callHost("ai", "embeddings", '{"text":"' + text + '"}');
  }
}

class NotificationsApi {
  send(title: string, body: string): string {
    return Chattree.callHost("notifications", "send", '{"title":"' + title + '","body":"' + body + '"}');
  }

  cancel(notificationId: i32): string {
    return Chattree.callHost("notifications", "cancel", '{"notificationId":' + notificationId.toString() + '}');
  }

  getStatus(): string {
    return Chattree.callHost("notifications", "getStatus", "{}");
  }

  subscribe(): string {
    return Chattree.callHost("notifications", "subscribe", "{}");
  }

  openSettings(): string {
    return Chattree.callHost("notifications", "openSettings", "{}");
  }

  getActive(filterJson: string = "{}"): string {
    return Chattree.callHost("notifications", "getActive", filterJson);
  }

  getRecent(filterJson: string = "{}"): string {
    return Chattree.callHost("notifications", "getRecent", filterJson);
  }

  query(filterJson: string = "{}"): string {
    return Chattree.callHost("notifications", "getActive", filterJson);
  }

  reply(logicalId: string, message: string): string {
    return Chattree.callHost("notifications", "reply", '{"logicalId":"' + logicalId + '","message":"' + message + '"}');
  }

  dismiss(logicalId: string): string {
    return Chattree.callHost("notifications", "dismiss", '{"logicalId":"' + logicalId + '"}');
  }

  invokeAction(actionHandle: string, logicalId: string = "", packageName: string = "", actionIndex: i32 = -1): string {
    let payload = '{"actionHandle":"' + actionHandle + '"';
    if (logicalId.length > 0) payload += ',"logicalId":"' + logicalId + '"';
    if (packageName.length > 0) payload += ',"packageName":"' + packageName + '"';
    if (actionIndex >= 0) payload += ',"actionIndex":' + actionIndex.toString();
    payload += '}';
    return Chattree.callHost("notifications", "invokeAction", payload);
  }
}

class FilesApi {
  pick(filterJson: string = "[]"): string {
    return Chattree.callHost("files", "pick", '{"allowedExtensions":' + filterJson + '}');
  }

  readFile(path: string, base64: bool = false): string {
    return Chattree.callHost("files", "read_file", '{"path":"' + path + '","base64":' + (base64 ? "true" : "false") + '}');
  }

  writeFile(path: string, content: string, base64: bool = false): string {
    return Chattree.callHost("files", "write_file", '{"path":"' + path + '","content":"' + content + '","base64":' + (base64 ? "true" : "false") + '}');
  }

  deleteFile(path: string): string {
    return Chattree.callHost("files", "delete_file", '{"path":"' + path + '"}');
  }
}

class NotesApi {
  search(query: string, limit: i32 = 10): string {
    return Chattree.callHost("chattree.notes", "search", '{"query":"' + query + '","limit":' + limit.toString() + '}');
  }

  list(): string {
    return Chattree.callHost("chattree.notes", "list", "{}");
  }

  get(id: string): string {
    return Chattree.callHost("chattree.notes", "get", '{"id":"' + id + '"}');
  }

  create(title: string, content: string): string {
    return Chattree.callHost("chattree.notes", "create", '{"title":"' + title + '","content":"' + content + '"}');
  }

  update(id: string, content: string): string {
    return Chattree.callHost("chattree.notes", "update", '{"id":"' + id + '","content":"' + content + '"}');
  }

  delete(id: string): string {
    return Chattree.callHost("chattree.notes", "delete", '{"id":"' + id + '"}');
  }
}

class RemindersApi {
  list(): string {
    return Chattree.callHost("chattree.reminders", "list", "{}");
  }

  create(title: string, dueAtIso: string): string {
    return Chattree.callHost("chattree.reminders", "create", '{"title":"' + title + '","dueAt":"' + dueAtIso + '"}');
  }

  complete(id: string): string {
    return Chattree.callHost("chattree.reminders", "complete", '{"id":"' + id + '"}');
  }

  delete(id: string): string {
    return Chattree.callHost("chattree.reminders", "delete", '{"id":"' + id + '"}');
  }
}

class ContextApi {
  read(): string {
    return Chattree.callHost("chattree.context", "read", "{}");
  }

  getCurrentMessage(): string {
    return Chattree.callHost("chattree.context", "read", "{}");
  }

  getHistory(limit: i32 = 20): string {
    return Chattree.callHost("chattree.context", "history", '{"limit":' + limit.toString() + '}');
  }
}

class LocationApi {
  getCurrentPosition(): string {
    return Chattree.callHost("location", "get_current_position", "{}");
  }
}

class CameraApi {
  captureImage(): string {
    return Chattree.callHost("camera", "capture_image", "{}");
  }

  pickGallery(): string {
    return Chattree.callHost("camera", "pick_gallery", "{}");
  }
}

class ContactsApi {
  search(query: string): string {
    return Chattree.callHost("contacts", "search", '{"query":"' + query + '"}');
  }

  create(name: string, phone: string = "", email: string = ""): string {
    return Chattree.callHost("contacts", "create", '{"name":"' + name + '","phone":"' + phone + '","email":"' + email + '"}');
  }
}

class CalendarApi {
  readEvents(startDate: string, endDate: string): string {
    return Chattree.callHost("calendar", "read_events", '{"startDate":"' + startDate + '","endDate":"' + endDate + '"}');
  }

  createEvent(title: string, start: string, end: string, description: string = ""): string {
    return Chattree.callHost("calendar", "create_event", '{"title":"' + title + '","start":"' + start + '","end":"' + end + '","description":"' + description + '"}');
  }

  deleteEvent(eventId: string): string {
    return Chattree.callHost("calendar", "delete_event", '{"eventId":"' + eventId + '"}');
  }
}

class EmailApi {
  send(to: string, subject: string, body: string): string {
    return Chattree.callHost("email", "send_email", '{"to":"' + to + '","subject":"' + subject + '","body":"' + body + '"}');
  }

  readInbox(limit: i32 = 10): string {
    return Chattree.callHost("email", "read_inbox", '{"limit":' + limit.toString() + '}');
  }
}

class ClipboardApi {
  readText(): string {
    return Chattree.callHost("clipboard", "read_text", "{}");
  }

  writeText(text: string): void {
    Chattree.callHost("clipboard", "write_text", '{"text":"' + text + '"}');
  }
}

class ShareApi {
  shareText(text: string, title: string = ""): string {
    return Chattree.callHost("share", "share_text", '{"text":"' + text + '","title":"' + title + '"}');
  }

  shareFile(filePath: string, mimeType: string = ""): string {
    return Chattree.callHost("share", "share_file", '{"filePath":"' + filePath + '","mimeType":"' + mimeType + '"}');
  }
}

class OpenApi {
  openUrl(url: string): string {
    return Chattree.callHost("open", "open_url", '{"url":"' + url + '"}');
  }

  openApp(packageName: string): string {
    return Chattree.callHost("open", "open_app", '{"packageName":"' + packageName + '"}');
  }
}
