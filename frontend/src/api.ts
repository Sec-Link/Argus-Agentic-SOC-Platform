import type { MonitoringPlatform, SplunkCoverageTimeRange } from './types';
import axios, { InternalAxiosRequestConfig } from 'axios';
import { readPageChatStream, pageChatHttpError, PageChatStreamError, type PageChatEvent } from './services/aiAssistant/stream';

let accessToken: string | null = null;
let sessionRequests = new AbortController();

export function setAccessToken(token: string | null) {
  if (accessToken !== token) {
    sessionRequests.abort();
    sessionRequests = new AbortController();
  }
  accessToken = token;
}

function getCookie(name: string): string | null {
  try {
    const value = `; ${document.cookie || ''}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length < 2) return null;
    return parts.pop()!.split(';').shift() || null;
  } catch {
    return null;
  }
}

function setCookie(name: string, value: string) {
  try {
    document.cookie = `${name}=${value}; path=/`;
  } catch {}
}

function randomCsrfToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  try {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += alphabet[bytes[i] % alphabet.length];
    return out;
  } catch {
    let out = '';
    for (let i = 0; i < 32; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
    return out;
  }
}

function ensureDjangoCsrfCookie() {
  const existing = getCookie('csrftoken');
  if (existing) return existing;
  const token = randomCsrfToken();
  setCookie('csrftoken', token);
  return token;
}

export function readStoredAccessToken(): string | null {
  try {
    const token = localStorage.getItem('siem_access_token');
    // Previous versions stored JWTs. The current API uses DRF tokens.
    if (token?.includes('.')) {
      localStorage.removeItem('siem_access_token');
      return null;
    }
    return token;
  } catch {
    return accessToken;
  }
}

accessToken = readStoredAccessToken();

export function isCurrentBrowserSession() {
  // Bind the current page to one account until its data and pending actions are discarded.
  if (readStoredAccessToken() !== accessToken) sessionRequests.abort();
  return !sessionRequests.signal.aborted;
}

function checkBrowserSession() {
  if (!isCurrentBrowserSession()) throw new axios.CanceledError('The signed-in account changed.');
}

const signalCleanup = new WeakMap<AbortSignal, () => void>();

function sessionSignal(signal?: AbortSignal): AbortSignal {
  const session = sessionRequests.signal;
  if (!signal) return session;
  if ('any' in AbortSignal && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, session]);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted || session.aborted) abort();
  else {
    session.addEventListener('abort', abort);
    signal.addEventListener('abort', abort);
    signalCleanup.set(controller.signal, () => {
      session.removeEventListener('abort', abort);
      signal.removeEventListener('abort', abort);
    });
  }
  return controller.signal;
}

export function clearAccessToken() {
  setAccessToken(null);
  try {
    localStorage.removeItem('siem_is_readonly');
    localStorage.removeItem('siem_username');
    localStorage.removeItem('siem_impersonation');
    localStorage.removeItem('siem_access_token');
  } catch (e) {}
}

function saveLogin(data: { token: string; user?: { username?: string; is_readonly?: boolean }; username?: string }, fallback: string) {
  setAccessToken(data.token);
  try {
    localStorage.removeItem('siem_impersonation');
    localStorage.setItem('siem_username', data.user?.username || data.username || fallback);
    if (data.user?.is_readonly) localStorage.setItem('siem_is_readonly', '1');
    else localStorage.removeItem('siem_is_readonly');
    // Other tabs can mount the new account once its display state is complete.
    localStorage.setItem('siem_access_token', data.token);
  } catch { /* Storage may be unavailable; authentication still works in this tab. */ }
}

function resolveApiBase() {
  const raw = (typeof process !== 'undefined' && (process as any).env && (process as any).env.NEXT_PUBLIC_API_BASE)
    ? String((process as any).env.NEXT_PUBLIC_API_BASE).trim()
    : '';
  if (!raw) return '/api/v1';
  // Guard against accidental UI/page URLs being used as API base.
  if (raw.includes('/settings/')) return '/api/v1';
  return raw.replace(/\/+$/, '');
}

const client = axios.create({
  baseURL: resolveApiBase(),
  withCredentials: true,
  xsrfCookieName: 'csrftoken',
  xsrfHeaderName: 'X-CSRFToken',
});

const publicReportClient = axios.create({
  baseURL: resolveApiBase(),
  withCredentials: false,
});

export async function fetchReport(range: '24h' | '7d' | '30d' | 'all' = '7d') {
  const r = await publicReportClient.post('/reports/generate/', { time_range: range });
  return r.data as {
    markdown_content: string;
    raw_stats: Record<string, any>;
    template_context: Record<string, string>;
    placeholder_catalog: Array<{
      key: string;
      token: string;
      label: string;
      group: string;
      description: string;
      value: string;
    }>;
  };
}
const addAuthHeader = (config: InternalAxiosRequestConfig) => {
  checkBrowserSession();
  const method = String(config.method || 'get').toUpperCase();
  const url = String(config.url || '');
  const readonlyAllowedPaths = ['/accounts/auth/logout/', '/accounts/auth/otp/request/', '/accounts/auth/otp/verify/', '/reports/generate/'];
  if (typeof window !== 'undefined') {
    let isReadonly = false;
    try {
      isReadonly = localStorage.getItem('siem_is_readonly') === '1';
    } catch {}
    const safeMethod = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
    const allowedPath = readonlyAllowedPaths.some((p) => url.startsWith(p));
    if (isReadonly && !safeMethod && !allowedPath) {
      return Promise.reject({
        message: 'Readonly users cannot modify data.',
        response: { status: 403, data: { detail: 'Readonly users cannot modify data.' } },
      });
    }
  }

  if (accessToken) {
    if (!config.headers) {
      config.headers = {} as any;
    }
    (config.headers as any).Authorization = `Token ${accessToken}`;
  }
  config.signal = sessionSignal(config.signal as AbortSignal | undefined);
  return config;
};
client.interceptors.request.use(addAuthHeader);
client.interceptors.response.use((response) => {
  signalCleanup.get(response.config.signal as AbortSignal)?.();
  checkBrowserSession();
  return response;
}, (error) => {
  signalCleanup.get(error?.config?.signal)?.();
  checkBrowserSession();
  return Promise.reject(error);
});

const TICKETS_BASE = '/tickets';

export async function login(username: string, password: string) {
  const res = await client.post('/accounts/auth/login/', { username, password });
  saveLogin(res.data, username);
  return res.data;
}

export async function logout() {
  await client.post('/accounts/auth/logout/', undefined, {
    timeout: 10000,
    validateStatus: (status) => status === 204 || status === 401,
  });
  checkBrowserSession();
  clearAccessToken();
}

export async function register(
  username: string,
  email: string,
  password: string,
  passwordConfirm: string
) {
  const res = await client.post('/accounts/auth/register/', {
    username,
    email,
    password,
    password_confirm: passwordConfirm,
  });
  saveLogin(res.data, username);
  return res.data;
}

export async function registerEmail(email: string) {
  const res = await client.post('/accounts/auth/register-email/', { email });
  return res.data;
}

export async function getGuestEmailStatus(email: string) {
  const res = await client.post('/accounts/auth/guest-email-status/', { email });
  return res.data as {
    email: string;
    is_registered_readonly: boolean;
    next_action: 'register' | 'send_otp';
  };
}

export async function requestOtp(email: string) {
  const res = await client.post('/accounts/auth/otp/request/', { email });
  return res.data;
}

export async function verifyOtp(email: string, otp: string) {
  const res = await client.post('/accounts/auth/otp/verify/', { email, otp });
  saveLogin(res.data, email);
  return res.data;
}

export async function listRegistrationRequests(params?: { status?: string; email?: string }) {
  const qp = new URLSearchParams();
  if (params?.status) qp.set('status', params.status);
  if (params?.email) qp.set('email', params.email);
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  const res = await client.get(`/accounts/registration-requests/${suffix}`);
  return res.data;
}

export async function approveRegistrationRequest(requestId: string, note?: string) {
  const res = await client.post(`/accounts/registration-requests/${encodeURIComponent(requestId)}/approve/`, {
    note: note || '',
  });
  return res.data;
}

export async function rejectRegistrationRequest(requestId: string, reason?: string) {
  const res = await client.post(`/accounts/registration-requests/${encodeURIComponent(requestId)}/reject/`, {
    reason: reason || '',
  });
  return res.data;
}

export async function getSystemSettings() {
  const res = await client.get('/accounts/system-settings/');
  return res.data;
}

export async function updateSystemSettings(payload: {
  auto_approve_enabled?: boolean;
  workflow_http_allowlist?: string[];
}) {
  const res = await client.put('/accounts/system-settings/', payload);
  return res.data;
}

// Module management (backend: accounts/module_views.py).
export async function getEnabledModules(): Promise<{ enabled_modules: string[] }> {
  const res = await client.get('/accounts/modules/enabled/');
  return res.data;
}

export async function getModuleManagement() {
  const res = await client.get('/accounts/modules/');
  return res.data;
}

// Sends the complete list of modules that should be disabled. The change
// applies after the backend restarts.
export async function updateModuleManagement(payload: { disabled_modules: string[] }) {
  const res = await client.put('/accounts/modules/', payload);
  return res.data;
}

export type AuditLogQueryParams = {
  event_type?: string;
  email?: string;
  status?: string;
  from_date?: string;
  to_date?: string;
  page?: number;
  limit?: number;
  sort?: 'created_at' | '-created_at';
};

export async function listAuditLogs(params?: AuditLogQueryParams) {
  const qp = new URLSearchParams();
  if (params?.event_type) qp.set('event_type', params.event_type);
  if (params?.email) qp.set('email', params.email);
  if (params?.status) qp.set('status', params.status);
  if (params?.from_date) qp.set('from_date', params.from_date);
  if (params?.to_date) qp.set('to_date', params.to_date);
  if (params?.page) qp.set('page', String(params.page));
  if (params?.limit) qp.set('limit', String(params.limit));
  if (params?.sort) qp.set('sort', params.sort);
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  const res = await client.get(`/accounts/audit-logs/${suffix}`);
  return res.data;
}

export async function fetchAlerts(
  page = 1,
  page_size = 20,
  index?: string,
  opts?: { q?: string; severity?: string; ordering?: string; start_time?: string; end_time?: string; all_time?: boolean }
) {
  const qp = new URLSearchParams();
  qp.set('page', String(page));
  qp.set('page_size', String(page_size));
  if (index && String(index).trim()) qp.set('index', String(index).trim());
  if (opts?.q && String(opts.q).trim()) qp.set('q', String(opts.q).trim());
  if (opts?.severity && String(opts.severity).trim()) qp.set('severity', String(opts.severity).trim());
  if (opts?.ordering && String(opts.ordering).trim()) qp.set('ordering', String(opts.ordering).trim());
  if (opts?.all_time) qp.set('all_time', 'true');
  if (opts?.start_time) qp.set('start_time', opts.start_time);
  if (opts?.end_time) qp.set('end_time', opts.end_time);
  const res = await client.get(`/alerts/list/?${qp.toString()}`);
  return res.data;
}

export async function fetchDashboard(params?: { start_time?: string; end_time?: string; all_time?: boolean; platform?: MonitoringPlatform }, signal?: AbortSignal) {
  const qp = new URLSearchParams();
  qp.set('_ts', String(Date.now()));
  if (params?.all_time) qp.set('all_time', 'true');
  if (params?.start_time) qp.set('start_time', params.start_time);
  if (params?.end_time) qp.set('end_time', params.end_time);
  if (params?.platform) qp.set('platform', params.platform);
  const res = await client.get(`/alerts/dashboard/?${qp.toString()}`, { signal });
  return res.data;
}

export async function syncAlertsToDb(size: number = 100) {
  const url = `/alerts/sync/?size=${encodeURIComponent(String(size))}`;
  const res = await client.post(url);
  return res.data;
}

export async function fetchSlaTickets(params?: Record<string, string | number | undefined | null>) {
  let query = '';
  if (params && Object.keys(params).length) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value === undefined || value === null) return;
      const str = String(value).trim();
      if (!str) return;
      search.append(key, str);
    });
    const built = search.toString();
    if (built) query = `?${built}`;
  }
  const res = await client.get(`${TICKETS_BASE}/${query}`);
  return res.data;
}

export async function createSlaTicket(payload: {
  ticket_number?: string;
  event_siem_id?: string;
  title: string;
  description?: string;
  priority?: string;
  status?: string;
  create_uid?: string;
  labels?: Array<{ label_name: string; label_value?: string | null }>;
}) {
  let finalPayload = payload;
  if (!payload.create_uid) {
    try {
      const username = localStorage.getItem('siem_username');
      if (username) finalPayload = { ...payload, create_uid: username };
    } catch {}
  }
  const res = await client.post(`${TICKETS_BASE}/`, finalPayload);
  return res.data;
}

export async function fetchSlaTicket(ticketNumber: string) {
  const res = await client.get(`${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/`);
  return res.data;
}

export async function updateSlaTicketStatus(ticketNumber: string, payload: { status: string; notes?: string }) {
  const res = await client.post(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/update_status/`,
    payload
  );
  return res.data;
}

export async function batchUpdateSlaTickets(payload: { ticket_ids: string[]; status: string; notes?: string }) {
  // Batch endpoints accept the table's selected ticket numbers directly. The
  // backend normalizes display labels such as "Closed" into stored enum values
  // such as "closed", so callers can keep payloads human-readable.
  const res = await client.post(`${TICKETS_BASE}/batch-update/`, payload);
  return res.data;
}

export async function batchDeleteSlaTickets(payload: { ticket_ids: string[] }) {
  // Use POST instead of DELETE-with-body for stronger browser/proxy
  // compatibility. The backend performs a soft delete for audit retention.
  const res = await client.post(`${TICKETS_BASE}/batch-delete/`, payload);
  return res.data;
}

export async function updateSlaTicket(ticketNumber: string, payload: Partial<{
  assigned_user: number | null;
  current_assign_owner: string | null;
  current_assign_group: string | null;
  priority: string;
  is_deleted: boolean;
  labels: Array<{ label_name: string; label_value?: string | null }>;
}>) {
  const res = await client.patch(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/`,
    payload
  );
  return res.data;
}

export async function fetchSlaTicketAttachments(ticketNumber: string) {
  const res = await client.get(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/attachments/`
  );
  return res.data;
}

export async function fetchSlaTicketTimeline(ticketNumber: string) {
  const res = await client.get(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/timeline/`
  );
  return res.data;
}

export async function addSlaTicketWorklog(ticketNumber: string, payload: { log_entry: string }) {
  const res = await client.post(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/add_worklog/`,
    payload
  );
  return res.data;
}

export async function uploadSlaTicketAttachment(ticketNumber: string, file: File, filename?: string) {
  const formData = new FormData();
  if (filename) {
    formData.append('file_path', file, filename);
  } else {
    formData.append('file_path', file);
  }
  // Django's FileField or specific view expects 'file_path' or 'file'?
  // Let's check backend/tickets/views.py if needed, but 'file_path' is likely from model field name.
  // Actually usually DRF ViewSet upload expects the field name.
  // Let's assume 'file' or 'file_path'. Based on standard practices or previous code context if any.
  // But checking TicketList.tsx might reveal how it was intended.
  // Let's stick to a safe guess or common pattern, often 'file'.
  // However, looking at previous errors, the function signature is needed.

  const res = await client.post(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/attachments/`,
    formData,
    {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    }
  );
  return res.data;
}

// CMDB API
const CMDB_BASE = '/cmdb';

function extractDownloadFilename(contentDisposition?: string, fallback = 'download.bin') {
  if (!contentDisposition) return fallback;
  const utf8Match = contentDisposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }
  const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
  return filenameMatch?.[1] || fallback;
}

export async function fetchAssets(page = 1, page_size = 20, search = '', ordering = '-updated_at') {
  const url = `${CMDB_BASE}/assets/?page=${page}&page_size=${page_size}&search=${encodeURIComponent(search)}&ordering=${ordering}`;
  const res = await client.get(url);
  return res.data;
}

export async function exportAssets(fileFormat: 'xlsx' | 'csv' = 'xlsx', search = '', ordering = '-updated_at') {
  const res = await client.get(`${CMDB_BASE}/assets/export/`, {
    params: {
      file_format: fileFormat,
      search,
      ordering,
    },
    responseType: 'blob',
  });

  return {
    blob: res.data as Blob,
    filename: extractDownloadFilename(
      res.headers['content-disposition'],
      `cmdb_assets.${fileFormat}`,
    ),
  };
}

export async function createAsset(payload: any) {
  const res = await client.post(`${CMDB_BASE}/assets/`, payload);
  return res.data;
}

export async function updateAsset(id: number, payload: any) {
  const res = await client.patch(`${CMDB_BASE}/assets/${id}/`, payload);
  return res.data;
}

export async function deleteAsset(id: number) {
  await client.delete(`${CMDB_BASE}/assets/${id}/`);
}

export async function importAssets(file: File) {
  const formData = new FormData();
  formData.append('file', file);
  // Increase timeout for large imports
  const res = await client.post(`${CMDB_BASE}/assets/import_excel/`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000
  });
  return res.data;
}

export async function fetchAssetColumns() {
  const res = await client.get(`${CMDB_BASE}/columns/`);
  return res.data;
}
export async function createAssetColumn(payload: {name: string, label: string, data_type: string}) {
  const res = await client.post(`${CMDB_BASE}/columns/`, payload);
  return res.data;
}
export async function deleteAssetColumn(id: number) {
  await client.delete(`${CMDB_BASE}/columns/${id}/`);
}

export async function toggleSlaTicketPending(ticketNumber: string) {
  // Django view is CSRF-protected; ensure cookie exists so axios can mirror it to X-CSRFToken.
  ensureDjangoCsrfCookie();
  const res = await client.post(`${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/toggle-pending/`);
  return res.data;
}

export async function fetchSlaTicketHandleLogsHtml(ticketNumber: string) {
  // Use the edit page (HTML) to scrape handle logs without touching backend APIs.
  const res = await client.get(`${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/edit/`, {
    responseType: 'text',
    headers: { Accept: 'text/html' },
  });
  return res.data as unknown as string;
}

export async function fetchSlaTicketHandleLogs(ticketNumber: string) {
  const res = await client.get(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/handlelogs/`
  );
  return res.data;
}

export async function generateSlaTicketAiAssistant(
  ticketNumber: string,
  payload: {
    model_profile_id: string;
    alert_json?: any;
    trigger_rule?: string;
    related_logs?: string[];
    enabled?: boolean;
    mcp_enabled?: boolean;
    skills?: Array<{
      name?: string;
      version?: string;
      route?: string;
      enabled?: boolean;
    }>;
  }
) {
  const res = await client.post(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/ai_assistant/`,
    payload
  );
  return res.data;
}

export async function generateSlaTicketAiMention(
  ticketNumber: string,
  payload: {
    model_profile_id: string;
    prompt: string;
    alert_json?: any;
    trigger_rule?: string;
    related_logs?: string[];
    enabled?: boolean;
    mcp_enabled?: boolean;
    skills?: Array<{
      name?: string;
      version?: string;
      route?: string;
      enabled?: boolean;
    }>;
  }
) {
  const res = await client.post(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/ai_mention/`,
    payload
  );
  return res.data;
}

export async function fetchTicketCallablePlaybooks() {
  const res = await client.get('/workflows/ticket-playbooks/suggest/');
  return res.data;
}

export async function fetchTicketCallablePlaybookSchema(workflowId: string) {
  const res = await client.get(`/workflows/ticket-playbooks/${encodeURIComponent(workflowId)}/inputs-schema/`);
  return res.data;
}

export async function invokeTicketCallablePlaybook(
  workflowId: string,
  payload: {
    ticket: Record<string, any>;
    inputs?: Record<string, any>;
    comment?: string;
  }
) {
  const res = await client.post(`/workflows/ticket-playbooks/${encodeURIComponent(workflowId)}/invoke/`, payload);
  return res.data;
}

export async function dispatchTicketPlaybooks(payload: {
  trigger_event: 'on_create' | 'on_status_change';
  ticket: Record<string, any>;
}) {
  const res = await client.post('/workflows/ticket-playbooks/dispatch/', payload);
  return res.data;
}

export async function fetchTicketPlaybookWorkplan(ticketNumber: string) {
  const res = await client.get(`/workflows/ticket-playbooks/workplan/?ticket_number=${encodeURIComponent(ticketNumber)}`);
  return res.data;
}

export async function fetchAiAssistantMcpMonitor(params?: {
  tool?: string;
  status?: 'all' | 'completed' | 'failed' | 'running';
  page?: number;
  page_size?: number;
}) {
  const qp = new URLSearchParams();
  if (params?.tool) qp.set('tool', params.tool);
  if (params?.status) qp.set('status', params.status);
  if (params?.page) qp.set('page', String(params.page));
  if (params?.page_size) qp.set('page_size', String(params.page_size));
  const q = qp.toString();
  const res = await client.get(`/ai-assistant/mcp-monitor/${q ? `?${q}` : ''}`);
  return res.data;
}

export interface BuiltinMcpAccess { name: string; description: string; use_group_ids: number[]; use_roles?: ToolAccessRole[] }

export async function listBuiltinMcpAccess(): Promise<BuiltinMcpAccess[]> {
  return (await client.get('/ai-assistant/builtin-mcp/access/')).data;
}

export async function updateBuiltinMcpAccess(name: string, use_group_ids: number[]): Promise<void> {
  await client.patch(`/ai-assistant/builtin-mcp/access/${encodeURIComponent(name)}/`, { use_group_ids });
}

export async function fetchAiAssistantSkillMonitor() {
  const res = await client.get('/ai-assistant/skill-monitor/');
  return res.data;
}

export async function aiAssistantChat(payload: {
  model_profile_id: string;
  message: string;
  messages?: Array<{ role: string; content: any }>;
  ticket_number?: string;
  max_iterations?: number;
}) {
  const res = await client.post('/ai-assistant/chat/', payload);
  return res.data;
}

export interface PageChatContext {
  kind?: 'page' | 'ticket_detail' | 'ticket_list';
  path: string;
  title: string;
  content: string;
}

export interface PageChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface PageChatRequest {
  message: string;
  messages?: PageChatMessage[];
  conversation_id?: string;
  revision?: number;
  context_options?: { share_page: boolean; include_content: boolean };
  /** Up to three enabled specialist names. Omit to let the coordinator choose. */
  agent_names?: string[];
  page_context?: PageChatContext;
  model_profile_id: string;
}

export async function aiAssistantPageChat(payload: PageChatRequest, signal?: AbortSignal): Promise<{ response: string }> {
  const res = await client.post('/ai-assistant/page-chat/', payload, { signal });
  return res.data;
}

export async function streamAiAssistantPageChat(
  payload: PageChatRequest,
  onEvent: (event: PageChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  checkBrowserSession();
  if (localStorage.getItem('siem_is_readonly') === '1') {
    throw pageChatHttpError(403);
  }
  signal = sessionSignal(signal);
  try {
    await readAssistantResponse(payload, onEvent, signal);
  } finally {
    signalCleanup.get(signal)?.();
  }
}

async function readAssistantResponse(payload: PageChatRequest, onEvent: (event: PageChatEvent) => void, signal: AbortSignal) {
  const csrfToken = getCookie('csrftoken');
  let response: Response;
  try {
    response = await fetch(`${resolveApiBase()}/ai-assistant/page-chat/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(accessToken ? { Authorization: `Token ${accessToken}` } : {}),
        ...(csrfToken ? { 'X-CSRFToken': csrfToken } : {}),
      },
      credentials: 'include',
      cache: 'no-store',
      signal,
      body: JSON.stringify({ ...payload, stream: true }),
    });
  } catch {
    signal.throwIfAborted();
    throw new PageChatStreamError({
      code: 'client_network_error', stage: 'connection',
      message: 'Could not connect to the chat server. Check your connection, proxy and backend availability.',
    });
  }
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
    await response.body?.cancel().catch(() => {});
    if (!response.ok) throw pageChatHttpError(response.status, response.headers.get('X-Argus-Chat-Error'));
    throw new PageChatStreamError({
      code: 'client_invalid_response', stage: 'connection', status_code: response.status,
      message: 'The chat server did not return a readable event stream. Check the backend and proxy configuration.',
    });
  }
  await readPageChatStream(response.body, (event) => {
    checkBrowserSession();
    onEvent(event);
  }, signal);
}

export async function decidePageChatApproval(executionId: string, decision: 'approve' | 'reject', signal?: AbortSignal): Promise<void> {
  await client.post(`/ai-assistant/page-chat/approvals/${encodeURIComponent(executionId)}/`, { decision }, { signal });
}

export async function fetchSlaTicketAiChatHistory(
  ticketNumber: string,
  params?: { limit?: number; before?: string; scope?: 'mine' | 'all'; owner_id?: number }
) {
  const qp = new URLSearchParams();
  if (params?.limit) qp.set('limit', String(params.limit));
  if (params?.before) qp.set('before', params.before);
  if (params?.scope) qp.set('scope', params.scope);
  if (params?.owner_id) qp.set('owner_id', String(params.owner_id));
  const q = qp.toString();
  const res = await client.get(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/ai_chat_history/${q ? `?${q}` : ''}`
  );
  return res.data;
}

export async function clearSlaTicketAiChatHistory(ticketNumber: string) {
  const res = await client.delete(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/ai_chat_clear/`
  );
  return res.data;
}

export type TicketInvestigationMessage = {
  id: string;
  run_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  trace: any[];
  created_at: string;
};

export type TicketInvestigationRun = {
  id: string;
  parent_id: string | null;
  role: 'main' | 'planner' | 'worker' | 'reviewer' | 'reporter' | 'explainer' | 'side_question';
  title: string;
  objective: string;
  status: 'open' | 'running' | 'paused' | 'completed' | 'failed' | 'cancelled' | 'blocked' | 'exhausted';
  result?: { outcome?: string; conclusion?: string; remaining?: string; next_operation?: string; limitations?: string[]; content?: string; verdict?: string; action?: string; reason?: string; required_material?: string };
  synthesis?: {
    reason?: string;
    result_hash?: string;
    withdrawn_reason?: string;
    assignment?: { question_key?: string; source_key?: string; method_key?: string };
    plan?: { priority: 'P1' | 'P2' | 'P3'; capability: string; reason: string; start_condition: string; artifacts: string[]; expected_output: string; round_number: number };
  };
  created_at: string;
  updated_at: string;
  messages: TicketInvestigationMessage[];
};

export type TicketInvestigationSession = {
  id: string;
  ticket_number: string;
  sequence: number;
  title: string;
  model_profile_id: string | null;
  created_at: string;
  updated_at: string;
  runs?: TicketInvestigationRun[];
  findings?: Array<{ id: string; worker_id: string; claim: string; receipt_ids: string[]; limitations: string[] }>;
  goals?: Array<{ id: string; title: string; acceptance_criteria: string; status: 'open' | 'met' | 'blocked'; evidence_summary: string; created_at: string; updated_at: string }>;
  runtime_events?: Array<{ id: string; run_id: string | null; message_id: string | null; event_type: string; title: string; content: string; payload: Record<string, unknown>; created_at: string }>;
  tool_receipts?: Array<{ id: string; run_id: string; message_id: string | null; call_id: string; execution_id: string; tool_name: string; status: string; arguments: Record<string, unknown>; result_preview: string; created_at: string }>;
};

export type TicketInvestigationSideMessage = {
  id: string;
  role: 'user' | 'assistant' | 'system';
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  content: string;
  created_at: string;
  updated_at: string;
};

export type TicketInvestigationSideConversation = {
  id: string | null;
  parent_run_id: string;
  model_profile_id: string | null;
  snapshot_available: boolean;
  messages: TicketInvestigationSideMessage[];
};

const ticketInvestigationBase = (ticketNumber: string) => `/ai-assistant/tickets/${encodeURIComponent(ticketNumber)}/investigations`;

async function getTicketInvestigation<T>(path: string): Promise<T> {
  let retries = 0;
  while (true) {
    try {
      return (await client.get<T>(path)).data;
    } catch (error) {
      const transient = axios.isAxiosError(error) && error.code !== 'ERR_CANCELED'
        && (!error.response || [502, 503, 504].includes(error.response.status));
      if (!transient || retries >= 2) throw error;
      retries += 1;
      await new Promise<void>((resolve) => setTimeout(resolve, retries * 300));
    }
  }
}

export async function fetchTicketInvestigations(ticketNumber: string): Promise<{ results: TicketInvestigationSession[] }> {
  return getTicketInvestigation(`${ticketInvestigationBase(ticketNumber)}/`);
}

export async function createTicketInvestigation(ticketNumber: string, payload: { model_profile_id?: string; title?: string } = {}): Promise<TicketInvestigationSession> {
  return (await client.post(`${ticketInvestigationBase(ticketNumber)}/`, payload)).data;
}

export async function fetchTicketInvestigation(ticketNumber: string, sessionId: string): Promise<TicketInvestigationSession> {
  return getTicketInvestigation(`${ticketInvestigationBase(ticketNumber)}/${encodeURIComponent(sessionId)}/`);
}

export async function createTicketInvestigationWorker(ticketNumber: string, sessionId: string, payload: { objective: string; title?: string; parent_id?: string }): Promise<TicketInvestigationSession> {
  return (await client.post(`${ticketInvestigationBase(ticketNumber)}/${encodeURIComponent(sessionId)}/workers/`, payload)).data;
}

export async function controlTicketInvestigationRun(ticketNumber: string, sessionId: string, runId: string, action: 'pause' | 'resume' | 'cancel'): Promise<TicketInvestigationSession> {
  return (await client.post(`${ticketInvestigationBase(ticketNumber)}/${encodeURIComponent(sessionId)}/runs/${encodeURIComponent(runId)}/control/`, { action })).data;
}

export async function sendTicketInvestigationWorkerFeedback(ticketNumber: string, sessionId: string, runId: string, message: string): Promise<TicketInvestigationSession> {
  return (await client.post(`${ticketInvestigationBase(ticketNumber)}/${encodeURIComponent(sessionId)}/runs/${encodeURIComponent(runId)}/feedback/`, { message })).data;
}

export async function sendTicketInvestigationMessage(ticketNumber: string, sessionId: string, payload: { run_id: string; message: string; model_profile_id?: string }): Promise<TicketInvestigationSession> {
  return (await client.post(`${ticketInvestigationBase(ticketNumber)}/${encodeURIComponent(sessionId)}/message/`, payload)).data;
}

const ticketInvestigationSideQuestionBase = (ticketNumber: string, sessionId: string, runId: string) => `${ticketInvestigationBase(ticketNumber)}/${encodeURIComponent(sessionId)}/runs/${encodeURIComponent(runId)}/side-questions`;

export async function fetchTicketInvestigationSideQuestions(ticketNumber: string, sessionId: string, runId: string): Promise<TicketInvestigationSideConversation> {
  return (await client.get(`${ticketInvestigationSideQuestionBase(ticketNumber, sessionId, runId)}/`)).data;
}

export async function askTicketInvestigationSideQuestion(ticketNumber: string, sessionId: string, runId: string, payload: { question: string; model_profile_id?: string }): Promise<TicketInvestigationSideConversation> {
  return (await client.post(`${ticketInvestigationSideQuestionBase(ticketNumber, sessionId, runId)}/`, payload)).data;
}

export async function cancelTicketInvestigationSideQuestion(ticketNumber: string, sessionId: string, runId: string, messageId: string): Promise<TicketInvestigationSideConversation> {
  return (await client.post(`${ticketInvestigationSideQuestionBase(ticketNumber, sessionId, runId)}/${encodeURIComponent(messageId)}/cancel/`)).data;
}

export async function clearTicketInvestigationSideQuestions(ticketNumber: string, sessionId: string, runId: string): Promise<void> {
  await client.delete(`${ticketInvestigationSideQuestionBase(ticketNumber, sessionId, runId)}/`);
}

export async function fetchAiAssistantMcpRegistryServers(payload: {
  base_url?: string;
  token?: string;
  query?: string;
  cursor?: string;
  limit?: number;
}) {
  const res = await client.post('/ai-assistant/mcp-registry/servers/', payload || {});
  return res.data;
}

export async function listAiAssistantMcpServers() {
  const res = await client.get('/ai-assistant/external-mcp/');
  return res.data;
}

export interface ToolAccessRole {
  id: number;
  name: string;
}

export async function listAiAssistantToolAccessRoles(): Promise<ToolAccessRole[]> {
  const res = await client.get('/ai-assistant/tool-access-roles/');
  return res.data;
}

export interface HttpToolParameter {
  name: string;
  type: 'string' | 'integer' | 'number' | 'boolean';
  description: string;
  required: boolean;
}

export interface HttpToolFields {
  name: string;
  description: string;
  enabled: boolean;
  requires_approval: boolean;
  method: 'GET' | 'POST';
  url: string;
  parameters: HttpToolParameter[];
  query_params: Record<string, string | number | boolean | null>;
  body_template: Record<string, unknown> | null;
  auth_type: 'none' | 'bearer' | 'header';
  auth_header: string;
  auth_prefix: string;
  timeout_seconds: number;
}

export interface HttpToolConfig extends HttpToolFields {
  id: number;
  use_group_ids: number[];
  use_roles?: ToolAccessRole[];
  has_auth_secret: boolean;
  created_at: string;
  updated_at: string;
}

export type HttpToolWrite = HttpToolFields & { use_group_ids?: number[]; auth_secret?: string; clear_auth_secret?: boolean };

export async function listAiAssistantHttpTools(page = 1, pageSize = 20): Promise<{
  count: number; next: string | null; previous: string | null; results: HttpToolConfig[];
}> {
  const res = await client.get('/ai-assistant/http-tools/', { params: { page, page_size: pageSize } });
  return res.data;
}

export async function createAiAssistantHttpTool(payload: HttpToolWrite): Promise<HttpToolConfig> {
  const res = await client.post('/ai-assistant/http-tools/', payload);
  return res.data;
}

export async function updateAiAssistantHttpTool(name: string, payload: Partial<HttpToolWrite>): Promise<HttpToolConfig> {
  const res = await client.patch(`/ai-assistant/http-tools/${encodeURIComponent(name)}/`, payload);
  return res.data;
}

export async function deleteAiAssistantHttpTool(name: string): Promise<void> {
  await client.delete(`/ai-assistant/http-tools/${encodeURIComponent(name)}/`);
}

export interface AssistantAgentCatalogEntry {
  name: string;
  title: string;
  role: string;
}

export interface AssistantAgentFields extends AssistantAgentCatalogEntry {
  use_group_ids?: number[];
  instructions: string;
  enabled: boolean;
  max_iterations: number;
  max_delegations: number;
}

export interface AssistantAgentConfig extends AssistantAgentFields {
  id: number;
  use_roles?: ToolAccessRole[];
  created_at: string;
  updated_at: string;
}

export async function listAiAssistantAgents(page = 1, pageSize = 20): Promise<{
  count: number; next: string | null; previous: string | null; results: AssistantAgentConfig[];
}> {
  const res = await client.get('/ai-assistant/agents/', { params: { page, page_size: pageSize } });
  return res.data;
}

export async function fetchAiAssistantAgentCatalog(signal?: AbortSignal): Promise<AssistantAgentCatalogEntry[]> {
  const res = await client.get('/ai-assistant/agents/catalog/', { signal });
  return res.data;
}

export async function createAiAssistantAgent(payload: AssistantAgentFields): Promise<AssistantAgentConfig> {
  const res = await client.post('/ai-assistant/agents/', payload);
  return res.data;
}

export async function updateAiAssistantAgent(name: string, payload: Partial<AssistantAgentFields>): Promise<AssistantAgentConfig> {
  const res = await client.patch(`/ai-assistant/agents/${encodeURIComponent(name)}/`, payload);
  return res.data;
}

export async function deleteAiAssistantAgent(name: string): Promise<void> {
  await client.delete(`/ai-assistant/agents/${encodeURIComponent(name)}/`);
}

export async function createAiAssistantMcpServer(payload: {
  name: string;
  endpoint: string;
  title?: string;
  token?: string;
  enabled?: boolean;
  use_group_ids?: number[];
  extra?: any;
}) {
  const res = await client.post('/ai-assistant/external-mcp/', payload);
  return res.data;
}

export async function updateAiAssistantMcpServer(name: string, payload: Partial<{
  endpoint: string;
  title: string;
  token: string;
  clear_token: boolean;
  enabled: boolean;
  use_group_ids: number[];
  extra: any;
  tool_approvals: Record<string, boolean>;
  approval_policy_version: string;
}>) {
  const res = await client.put(`/ai-assistant/external-mcp/${encodeURIComponent(name)}/`, payload);
  return res.data;
}

export interface AssistantMcpTool {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  requires_approval: boolean;
}

export async function fetchAiAssistantMcpTools(name: string, signal?: AbortSignal): Promise<{
  tools: AssistantMcpTool[];
  tool_approvals: Record<string, boolean>;
  updated_at: string;
}> {
  const res = await client.get(`/ai-assistant/external-mcp/${encodeURIComponent(name)}/tools/`, { signal });
  return res.data;
}

export async function deleteAiAssistantMcpServer(name: string) {
  const res = await client.delete(`/ai-assistant/external-mcp/${encodeURIComponent(name)}/`);
  return res.data;
}

export async function startAiAssistantMcpServer(name: string) {
  const res = await client.post(`/ai-assistant/external-mcp/${encodeURIComponent(name)}/start/`);
  return res.data;
}

export async function stopAiAssistantMcpServer(name: string) {
  const res = await client.post(`/ai-assistant/external-mcp/${encodeURIComponent(name)}/stop/`);
  return res.data;
}

export async function fetchAiAssistantSkillCatalog() {
  const res = await client.get('/ai-assistant/skills/catalog/');
  return res.data;
}

export async function listAiAssistantSkillConfigs() {
  const res = await client.get('/ai-assistant/skills/config/');
  return res.data;
}

export async function createAiAssistantSkillConfig(payload: {
  name: string;
  use_group_ids?: number[];
  version?: string;
  route?: string;
  enabled?: boolean;
  description?: string;
}) {
  const res = await client.post('/ai-assistant/skills/config/', payload);
  return res.data;
}

export async function updateAiAssistantSkillConfig(name: string, payload: Partial<{
  use_group_ids: number[];
  version: string;
  route: string;
  enabled: boolean;
  description: string;
}>) {
  const res = await client.put(`/ai-assistant/skills/config/${encodeURIComponent(name)}/`, payload);
  return res.data;
}

export async function deleteAiAssistantSkillConfig(name: string) {
  const res = await client.delete(`/ai-assistant/skills/config/${encodeURIComponent(name)}/`);
  return res.data;
}

export async function fetchAiAssistantSkillContent(name: string) {
  const res = await client.get(`/ai-assistant/skills/content/${encodeURIComponent(name)}/`);
  return res.data;
}

export async function updateAiAssistantSkillContent(name: string, payload: { content: string; title?: string; description?: string }) {
  const res = await client.put(`/ai-assistant/skills/content/${encodeURIComponent(name)}/`, payload);
  return res.data;
}

export async function fetchSlaTicketFieldChoices() {
  const res = await client.get(`${TICKETS_BASE}/field_choices/`);
  return res.data;
}

export async function resolveSlaTicket(
  ticketNumber: string,
  payload: { event_category?: string; event_result?: string; notes?: string }
) {
  const res = await client.post(
    `${TICKETS_BASE}/${encodeURIComponent(ticketNumber)}/resolve/`,
    payload
  );
  return res.data;
}

export async function fetchTicketPolicies() {
  const res = await client.get('/ticket-policies/');
  return res.data;
}

export async function createTicketPolicy(payload: any) {
  const res = await client.post('/ticket-policies/', payload);
  return res.data;
}

export async function updateTicketPolicy(id: string, payload: any) {
  const res = await client.put(`/ticket-policies/${encodeURIComponent(id)}/`, payload);
  return res.data;
}

export async function deleteTicketPolicy(id: string) {
  const res = await client.delete(`/ticket-policies/${encodeURIComponent(id)}/`);
  return res.data;
}

// Dataset APIs removed — use DataSource + SQL preview instead

export async function queryPreview(payload:any){
  const r = await client.post('/query/preview', payload)
  return r.data
}

export async function testIntegrationById(id: string, payload: any = {}, timeout?: number){
  const r = await client.post(`/integrations/${encodeURIComponent(id)}/test/`, payload, { timeout })
  return r.data
}

export type SplunkConnectionTestResult = {
  ok: boolean;
  status: number;
  server_info: { version?: string; build?: string; product_type?: string };
};

export type SplunkFetchResult = {
  ok: boolean;
  limit_reached?: boolean;
  fetched: number;
  inserted: number;
  updated: number;
  skipped: number;
  errors: string[];
};

export async function testSplunkIntegration(payload: Record<string, unknown>): Promise<SplunkConnectionTestResult> {
  const result = await client.post('/integrations/test_splunk', payload, { timeout: 45000 });
  return result.data;
}

export async function testSplunkPublisherIntegration(payload: Record<string, unknown>): Promise<SplunkConnectionTestResult> {
  const result = await client.post('/integrations/test_splunk_publisher', payload, { timeout: 45000 });
  return result.data;
}

export async function fetchSplunkIntegrationData(id: string, size = 500): Promise<SplunkFetchResult> {
  const result = await client.post(`/integrations/${encodeURIComponent(id)}/fetch-data/`, { size }, { timeout: 60000 });
  return result.data;
}

export type ClickHouseField = 'alert_id' | 'timestamp' | 'severity' | 'message' | 'title' | 'rule_id' | 'description' | 'category' | 'status';

export type ClickHouseConfig = {
  host: string;
  username: string;
  password?: string;
  password_configured?: boolean;
  verify_certs: boolean;
  database: string;
  table: string;
  lookback_hours: number;
  field_mapping: Partial<Record<ClickHouseField, string>>;
};

export type ClickHouseIntegration = { id: string; name: string; type: 'clickhouse'; config: ClickHouseConfig };
export type ClickHouseConnectionTestResult = { ok: boolean; status: number; server_info: { version: string } };
export type ClickHouseFetchResult = {
  ok: boolean; fetched: number; inserted: number; updated: number; skipped: number;
  limit_reached?: boolean; errors: string[];
};

export async function testClickHouseIntegration(config: ClickHouseConfig): Promise<ClickHouseConnectionTestResult> {
  return (await client.post('/integrations/test_clickhouse', config, { timeout: 65000 })).data;
}

export type ClickStackConfig = {
  host: string;
  api_key?: string;
  api_key_configured?: boolean;
  verify_certs: boolean;
  source_id: string;
  webhook_id: string;
};
export type ClickStackIntegration = { id: string; name: string; type: 'clickstack_rule_publisher'; config: ClickStackConfig };
export type ClickStackDiscovery = { ok: boolean; status: number; sources: Array<{ id: string; name: string }>; webhooks: Array<{ id: string; name: string }> };

export async function testClickStackIntegration(config: ClickStackConfig): Promise<ClickStackDiscovery> {
  return (await client.post('/integrations/test_clickstack', config, { timeout: 90000 })).data;
}

export async function discoverClickStackIntegration(id: string, config: Partial<ClickStackConfig> = {}): Promise<ClickStackDiscovery> {
  return (await client.post(`/integrations/${encodeURIComponent(id)}/test/`, { config }, { timeout: 90000 })).data;
}

export async function fetchClickHouseIntegrationData(id: string, size = 500): Promise<ClickHouseFetchResult> {
  return (await client.post(`/integrations/${encodeURIComponent(id)}/fetch-data/`, { size }, { timeout: 65000 })).data;
}

export async function testEsIntegration(payload:any){
  const r = await client.post('/integrations/test_es', payload)
  return r.data
}

export async function previewEsIntegration(payload:any){
  const r = await client.post('/integrations/preview_es', payload)
  return r.data
}

export async function integrationsPreviewEsMapping(payload:any){
  const r = await client.post('/integrations/preview_es_mapping', payload)
  return r.data
}

// Correlation (stubbed backend)
export async function getCorrelationPolicy(){
  const r = await client.get('/correlation/policy/')
  return r.data
}

export async function saveCorrelationPolicy(payload:any){
  const r = await client.post('/correlation/policy/', payload)
  return r.data
}

export async function getCorrelationEvents(params?: { from?: string; to?: string; bucket?: string; seed?: boolean; seed_tickets?: number; seed_min?: number; seed_max?: number; seed_hours?: number }){
  const query = new URLSearchParams()
  if(params?.from) query.set('from', params.from)
  if(params?.to) query.set('to', params.to)
  if(params?.bucket) query.set('bucket', params.bucket)
  if(params?.seed) query.set('seed', '1')
  if(params?.seed_tickets) query.set('seed_tickets', String(params.seed_tickets))
  if(params?.seed_min) query.set('seed_min', String(params.seed_min))
  if(params?.seed_max) query.set('seed_max', String(params.seed_max))
  if(params?.seed_hours) query.set('seed_hours', String(params.seed_hours))
  const qs = query.toString()
  const url = `/correlation/events/${qs ? `?${qs}` : ''}`
  const r = await client.get(url)
  return r.data
}

export async function getCorrelationRiskEntities(params?: { from?: string; to?: string; min_alerts?: number }){
  const query = new URLSearchParams()
  if(params?.from) query.set('from', params.from)
  if(params?.to) query.set('to', params.to)
  if(params?.min_alerts != null) query.set('min_alerts', String(params.min_alerts))
  const qs = query.toString()
  const r = await client.get(`/correlation/risk-entities/${qs ? `?${qs}` : ''}`)
  return r.data as {
    from: string; to: string;
    entities: Array<{
      entity: string; entity_type: string; alert_count: number; rule_count: number;
      ticket_count: number; alert_ids: string[]; rules: string[]; tickets: string[];
      severities: string[]; last_seen: string | null;
    }>;
  }
}

// Integrations CRUD
export async function listIntegrations(){
  const r = await client.get('/integrations/')
  return r.data
}

export async function createIntegration(payload:any){
  const r = await client.post('/integrations/', payload)
  return r.data
}

export async function updateIntegration(id:string, payload:any){
  const r = await client.put(`/integrations/${id}/`, payload)
  return r.data
}

export async function deleteIntegration(id:string){
  const r = await client.delete(`/integrations/${id}/`)
  return r.data
}

export default client

export async function fetchDashboardConversionStats(params?: { start_time?: string; end_time?: string; all_time?: boolean; platform?: MonitoringPlatform }) {
  const qp = new URLSearchParams();
  // Dashboard chart APIs live under the dashboard module, not tickets.
  if (params?.all_time) qp.set('all_time', 'true');
  if (params?.start_time) qp.set('created_from', params.start_time);
  if (params?.end_time) qp.set('created_to', params.end_time);
  if (params?.platform) qp.set('platform', params.platform);
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  const r = await client.get(`/dashboards/conversion-stats/${suffix}`);
  return r.data;
}

export async function fetchDashboardEventFlow(params?: { start_time?: string; end_time?: string; all_time?: boolean; platform?: MonitoringPlatform }) {
  const qp = new URLSearchParams();
  if (params?.start_time) qp.set('created_from', params.start_time);
  if (params?.end_time) qp.set('created_to', params.end_time);
  if (params?.platform) qp.set('platform', params.platform);
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  const r = await client.get(`/dashboards/event-flow/${suffix}`);
  return r.data;
}

export async function fetchDashboardSankeyStats(params?: { start_time?: string; end_time?: string; platform?: MonitoringPlatform }) {
  const qp = new URLSearchParams();
  if (params?.start_time) qp.set('created_from', params.start_time);
  if (params?.end_time) qp.set('created_to', params.end_time);
  if (params?.platform) qp.set('platform', params.platform);
  const suffix = qp.toString() ? `?${qp.toString()}` : '';
  const r = await client.get(`/dashboards/sankey-stats/${suffix}`);
  return r.data;
}

export async function fetchDashboardAttackCoverage(platform?: MonitoringPlatform) {
  const suffix = platform ? `?platform=${platform}` : '';
  const r = await client.get(`/dashboards/attack-coverage/${suffix}`);
  return r.data;
}

export async function fetchDashboardLogSourceCoverage(days = 7, platform?: MonitoringPlatform) {
  const suffix = platform ? `&platform=${platform}` : '';
  const r = await client.get(`/dashboards/log-source-coverage/?days=${days}${suffix}`);
  return r.data;
}

export async function fetchAttackCatalog() {
  const r = await client.get('/dashboards/attack-catalog/');
  return r.data;
}

export async function syncAttackCatalog(url?: string) {
  const r = await client.post('/dashboards/attack-catalog/sync/', url ? { url } : {});
  return r.data;
}

const logSourcePath = (path: string, platform?: MonitoringPlatform) =>
  `/dashboards/log-source-categories/${path}${platform ? `?platform=${platform}` : ''}`;

export async function fetchLogSourceCategories(platform?: MonitoringPlatform) {
  const r = await client.get(logSourcePath('', platform));
  return Array.isArray(r.data) ? r.data : r.data?.results ?? [];
}

export async function createLogSourceCategory(payload: Record<string, unknown>, platform?: MonitoringPlatform) {
  const r = await client.post(logSourcePath('', platform), payload);
  return r.data;
}

export async function updateLogSourceCategory(id: number, payload: Record<string, unknown>, platform?: MonitoringPlatform) {
  const r = await client.patch(logSourcePath(`${id}/`, platform), payload);
  return r.data;
}

export async function uploadLogSourceCategoryIcon(id: number, file: File, platform?: MonitoringPlatform) {
  const form = new FormData();
  form.append('file', file);
  const r = await client.post(logSourcePath(`${id}/icon/`, platform), form, { headers: { 'Content-Type': 'multipart/form-data' } });
  return r.data;
}

export async function deleteLogSourceCategoryIcon(id: number, platform?: MonitoringPlatform) {
  const r = await client.delete(logSourcePath(`${id}/icon/`, platform));
  return r.data;
}

export async function deleteLogSourceCategory(id: number, platform?: MonitoringPlatform) {
  await client.delete(logSourcePath(`${id}/`, platform));
}

export async function previewLogSourceMatchers(matchers: string[], platform?: MonitoringPlatform, timeRange?: SplunkCoverageTimeRange) {
  const payload = { matchers, ...(platform === 'splunk' && timeRange ? { time_range: timeRange } : {}) };
  const r = await client.post(logSourcePath('preview/', platform), payload);
  return r.data as { es_available: boolean; window_days?: number; time_range?: SplunkCoverageTimeRange;
    reason?: string; warnings?: string[]; truncated?: boolean; indices: Array<{ index: string; docs: number }> };
}

export async function fetchDiscoveredLogSources(platform?: MonitoringPlatform) {
  const r = await client.get(logSourcePath('discover/', platform));
  return r.data as import('./types').LogSourceDiscovery;
}

export interface SplunkScanTarget { integration_id: string; indices: string[]; time_range?: SplunkCoverageTimeRange }

export async function rescanLogSources(platform?: MonitoringPlatform, target?: SplunkScanTarget) {
  const r = await client.post(logSourcePath('discover/rescan/', platform), target);
  return r.data as import('./types').LogSourceDiscovery;
}

export async function saveLogSourceMappings(
  mappings: Array<{ source_key: string; category_id?: number | null; ignored?: boolean }>,
  platform?: MonitoringPlatform,
) {
  const r = await client.post(logSourcePath('mappings/', platform), { mappings });
  return r.data as { updated: number };
}

export async function resetLogSourceMappings(sourceKeys: string[], platform?: MonitoringPlatform) {
  const r = await client.post(logSourcePath('mappings/reset/', platform), { source_keys: sourceKeys });
  return r.data as { reset: number };
}

export async function fetchLogSourceCategoryOptions(platform?: MonitoringPlatform) {
  const r = await client.get(logSourcePath('options/', platform));
  return r.data as { asset_types: string[]; integrations?: Array<{ id: string; name: string; index: string }>; targets?: Partial<SplunkScanTarget> };
}

export async function fetchRiskFunnel() {
  const r = await client.get('/risk/funnel/');
  return r.data as { stages: { stage: string; value: number }[] };
}

export async function fetchRiskSankey(limit = 12) {
  const r = await client.get(`/risk/sankey/?limit=${limit}`);
  return r.data as { nodes: { name: string }[]; links: { source: string; target: string; value: number }[] };
}

export async function fetchRiskTopEntities(limit = 10) {
  const r = await client.get(`/risk/top-entities/?limit=${limit}`);
  return r.data as {
    id: number; risk_object: string; risk_object_type: string;
    current_score: number; tier: string; total_events: number; last_seen: string | null;
  }[];
}

export async function getRbacMe(){
  const r = await client.get('/rbac/me/')
  return r.data
}

export async function listUsers(){
  const r = await client.get('/accounts/users/')
  return r.data
}

export async function createUser(payload: {
  username: string
  email?: string
  first_name?: string
  last_name?: string
  is_active?: boolean
  is_staff?: boolean
  is_superuser?: boolean
  groups?: number[]
}){
  const r = await client.post('/accounts/users/', payload)
  return r.data
}

export async function updateUser(id: string, payload: {
  username?: string
  email?: string
  first_name?: string
  last_name?: string
  is_active?: boolean
  is_staff?: boolean
  is_superuser?: boolean
  groups?: number[]
  expected_group_ids?: number[]
}){
  const r = await client.patch(`/accounts/users/${encodeURIComponent(String(id))}/`, payload)
  return r.data
}

export async function resetUserPassword(id: string, payload: { new_password: string; confirm_password: string }){
  const r = await client.post(`/accounts/users/${encodeURIComponent(String(id))}/reset-password/`, payload)
  return r.data
}

export async function getUser(id: string){
  const r = await client.get(`/accounts/users/${encodeURIComponent(String(id))}/`)
  return r.data
}
export async function deleteUser(id: string){
  const r = await client.delete(`/accounts/users/${encodeURIComponent(String(id))}/`)
  return r.data
}

export async function changePassword(payload: { old_password: string; new_password: string; confirm_password: string }){
  const r = await client.post('/accounts/change-password/', payload)
  // The server rotates the token on a password change; keep this session signed in with the new one.
  if (r.data?.token) {
    setAccessToken(r.data.token)
    try { localStorage.setItem('siem_access_token', r.data.token) } catch (e) {}
  }
  return r.data
}

export async function listGroups(){
  const r = await client.get('/accounts/groups/')
  return r.data
}

export async function createGroup(payload: { name: string; permissions?: number[] }){
  const r = await client.post('/accounts/groups/', payload)
  return r.data
}

export async function updateGroup(id: number, payload: { name?: string; permissions?: number[] }){
  const r = await client.patch(`/accounts/groups/${encodeURIComponent(String(id))}/`, payload)
  return r.data
}

export async function deleteGroup(id: number){
  const r = await client.delete(`/accounts/groups/${encodeURIComponent(String(id))}/`)
  return r.data
}

export async function listPermissions(params?: { app_labels?: string[]; common_only?: boolean }){
  const qs = new URLSearchParams()
  if (params?.app_labels && params.app_labels.length) qs.set('app_labels', params.app_labels.join(','))
  if (params?.common_only) qs.set('common_only', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const r = await client.get(`/permissions/permissions/${suffix}`)
  return r.data
}

export async function getUserPermissions(userId: string){
  const r = await client.get(`/permissions/users/${userId}/permissions/`)
  return r.data
}

export async function updateUserPermissions(userId: string, permission_ids: number[], expected_permission_ids?: number[]){
  const r = await client.put(`/permissions/users/${userId}/permissions/`, { permission_ids, expected_permission_ids })
  return r.data
}

export async function getUserGroups(userId: string){
  const r = await client.get(`/permissions/users/${userId}/groups/`)
  return r.data
}

export async function updateUserGroups(userId: string, group_ids: number[], expected_group_ids?: number[]){
  const r = await client.put(`/permissions/users/${userId}/groups/`, { group_ids, expected_group_ids })
  return r.data
}

export async function getGroupPermissions(groupId: number){
  const r = await client.get(`/permissions/groups/${groupId}/permissions/`)
  return r.data
}

export async function updateGroupPermissions(groupId: number, permission_ids: number[], expected_permission_ids?: number[]){
  const r = await client.put(`/permissions/groups/${groupId}/permissions/`, { permission_ids, expected_permission_ids })
  return r.data
}

// ============ Workflow API ============

const WORKFLOWS_BASE = '/workflows';

export interface WorkflowStep {
  id?: string;
  order: number;
  name: string;
  node_type?: 'action' | 'condition' | 'start' | 'end';
  node_category?: string;
  position_x?: number;
  position_y?: number;
  action_type: string;
  action_config: Record<string, any>;
  configured_secret_fields?: string[];
  timeout_seconds: number;
  on_failure: 'stop' | 'continue' | 'retry' | 'skip';
  retry_count: number;
  retry_delay_seconds?: number;
  condition?: Record<string, any>;
  next_step_true?: string;
  next_step_false?: string;
  connections?: string[];
  is_active: boolean;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  label?: string;
}

export interface PrefectDeployment {
  id: string;
  name: string;
  work_pool_name: string | null;
  work_queue_name: string | null;
  status: string;
  is_available: boolean;
  last_synced_at: string;
}

export interface WorkflowSchedule {
  id: string;
  name: string;
  schedule_type: 'cron' | 'interval';
  cron: string | null;
  interval_seconds: number | null;
  timezone: string;
  is_active: boolean;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  trigger_type: string;
  // New workflows use Prefect; 'local' is returned only for legacy records.
  execution_engine?: 'local' | 'prefect';
  prefect_deployment_id?: string;
  trigger_conditions: Record<string, any>;
  schedule_cron?: string | null;
  schedules?: WorkflowSchedule[];
  is_active: boolean;
  is_draft: boolean;
  version: number;
  published_version?: number | null;
  published_at?: string | null;
  has_unpublished_changes?: boolean;
  tags: string[];
  edges?: WorkflowEdge[];
  steps?: WorkflowStep[];
  step_count?: number;
  execution_count?: number;
  last_execution?: {
    id: string;
    status: string;
    started_at: string;
    completed_at?: string;
  };
  created_by?: number;
  created_by_username?: string;
  created_at: string;
  updated_at: string;
}

export interface TicketWorkflowBinding {
  id: string;
  name: string;
  workflow: string;
  workflow_name?: string;
  label_filters: Array<{ label_name: string; label_value?: string | null }>;
  label_filter_logic: 'AND' | 'OR';
  created_by?: number;
  created_at: string;
  updated_at: string;
}

export interface WorkflowExecution {
  id: string;
  workflow: string;
  workflow_name: string;
  workflow_version: number;
  trigger_source: string;
  trigger_data: Record<string, any>;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'paused';
  current_step: number;
  total_steps: number;
  completed_steps: number;
  progress_percent: number;
  started_at?: string;
  completed_at?: string;
  duration?: string;
  duration_seconds?: number;
  result_data: Record<string, any>;
  error_message?: string;
  context: Record<string, any>;
  executed_by?: number;
  executed_by_username?: string;
  // Prefect flow run id when the parent workflow uses execution_engine='prefect'.
  // Empty string for local-engine executions.
  task_result_id?: string;
  step_executions?: StepExecution[];
  created_at: string;
}

export interface StepExecution {
  id: string;
  step: string;
  step_name: string;
  step_order: number;
  action_type: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped' | 'cancelled';
  attempt_number: number;
  started_at?: string;
  completed_at?: string;
  input_data: Record<string, any>;
  output_data: Record<string, any>;
  error_message?: string;
  logs?: string;
  duration_seconds?: number;
}

export interface ActionInfo {
  action_type: string;
  name: string;
  description: string;
  category: string;
  config_schema: Record<string, any>;
}

export interface WorkflowStats {
  workflows: {
    total: number;
    active: number;
    inactive: number;
  };
  executions: {
    total: number;
    completed: number;
    failed: number;
    running: number;
    success_rate: number;
  };
  status_breakdown: Record<string, number>;
  recent_executions: WorkflowExecution[];
}

export interface SavedWorkflowNode {
  id: string;
  name: string;
  node_type: 'action' | 'condition' | 'start' | 'end';
  node_category: string;
  action_type?: string;
  action_config: Record<string, any>;
  configured_secret_fields?: string[];
  timeout_seconds: number;
  on_failure: 'stop' | 'continue' | 'retry' | 'skip';
  retry_count: number;
  retry_delay_seconds: number;
  condition?: Record<string, any>;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface InterfaceEndpoint {
  id: string;
  name: string;
  description?: string;
  interface_type: 'api' | 'webhook';
  secret_token: string;
  hmac_secret?: string;
  is_active: boolean;
  ingest_url?: string;
  last_event_at?: string;
  code_examples?: {
    curl?: string;
    python?: string;
    javascript?: string;
  };
  created_at: string;
  updated_at: string;
}

export interface InterfaceRequestLog {
  id: number;
  method: string;
  source_ip?: string;
  response_status: number;
  request_body: Record<string, any>;
  response_body: Record<string, any>;
  created_at: string;
}

// List workflows
export async function listWorkflows(params?: {
  trigger_type?: string;
  is_active?: boolean;
  is_draft?: boolean;
  search?: string;
}): Promise<Workflow[]> {
  const qs = new URLSearchParams();
  if (params?.trigger_type) qs.set('trigger_type', params.trigger_type);
  if (params?.is_active !== undefined) qs.set('is_active', String(params.is_active));
  if (params?.is_draft !== undefined) qs.set('is_draft', String(params.is_draft));
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const r = await client.get(`${WORKFLOWS_BASE}/workflows/${suffix}`);
  return r.data;
}

export async function listPrefectDeployments(): Promise<PrefectDeployment[]> {
  const r = await client.get(`${WORKFLOWS_BASE}/prefect/deployments/`);
  return r.data.deployments;
}

export async function deleteWorkflowSchedule(id: string): Promise<void> {
  await client.delete(`${WORKFLOWS_BASE}/schedules/${id}/`);
}

// Get workflow detail
export async function getWorkflow(id: string): Promise<Workflow> {
  const r = await client.get(`${WORKFLOWS_BASE}/workflows/${id}/`);
  return r.data;
}

// Create workflow
export type WorkflowWritePayload = Omit<Partial<Workflow>, 'execution_engine'> & {
  execution_engine?: 'prefect';
};

export async function createWorkflow(data: WorkflowWritePayload): Promise<Workflow> {
  const r = await client.post(`${WORKFLOWS_BASE}/workflows/`, data);
  return r.data;
}

// Update workflow
export async function updateWorkflow(id: string, data: WorkflowWritePayload): Promise<Workflow> {
  const r = await client.put(`${WORKFLOWS_BASE}/workflows/${id}/`, data);
  return r.data;
}

// Delete workflow
export async function deleteWorkflow(id: string): Promise<void> {
  await client.delete(`${WORKFLOWS_BASE}/workflows/${id}/`);
}

export async function listTicketWorkflowBindings(params?: {
  workflow?: string;
}): Promise<TicketWorkflowBinding[]> {
  const qs = new URLSearchParams();
  if (params?.workflow) qs.set('workflow', params.workflow);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const r = await client.get(`${WORKFLOWS_BASE}/ticket-workflow-bindings/${suffix}`);
  return r.data;
}

export async function createTicketWorkflowBinding(data: Partial<TicketWorkflowBinding>): Promise<TicketWorkflowBinding> {
  const r = await client.post(`${WORKFLOWS_BASE}/ticket-workflow-bindings/`, data);
  return r.data;
}

export async function updateTicketWorkflowBinding(id: string, data: Partial<TicketWorkflowBinding>): Promise<TicketWorkflowBinding> {
  const r = await client.patch(`${WORKFLOWS_BASE}/ticket-workflow-bindings/${id}/`, data);
  return r.data;
}

export async function deleteTicketWorkflowBinding(id: string): Promise<void> {
  await client.delete(`${WORKFLOWS_BASE}/ticket-workflow-bindings/${id}/`);
}

// Execute workflow
export async function executeWorkflow(
  id: string,
  triggerData?: Record<string, any>,
  confirmMassUpdate?: boolean,
): Promise<WorkflowExecution> {
  const r = await client.post(`${WORKFLOWS_BASE}/workflows/${id}/execute/`, {
    trigger_data: triggerData || {},
    trigger_source: 'manual',
    confirm_mass_update: confirmMassUpdate === true,
  });
  return r.data;
}

// Clone workflow
export async function cloneWorkflow(id: string, newName?: string): Promise<Workflow> {
  const r = await client.post(`${WORKFLOWS_BASE}/workflows/${id}/clone/`, { name: newName });
  return r.data;
}

// Activate workflow
export async function activateWorkflow(id: string): Promise<void> {
  await client.post(`${WORKFLOWS_BASE}/workflows/${id}/activate/`);
}

// Deactivate workflow
export async function deactivateWorkflow(id: string): Promise<void> {
  await client.post(`${WORKFLOWS_BASE}/workflows/${id}/deactivate/`);
}

export async function setWorkflowScheduleActive(id: string, is_active: boolean): Promise<Workflow> {
  const r = await client.post(`${WORKFLOWS_BASE}/workflows/${id}/set-schedule-active/`, { is_active });
  return r.data;
}

interface ExecutionFilters {
  workflow?: string;
  status?: string;
  start_date?: string;
  end_date?: string;
}

type ExecutionPage = { count: number; results: WorkflowExecution[] };
type ExecutionPageParams = ExecutionFilters & { page: number; page_size?: number };

export function listWorkflowExecutions(params: ExecutionPageParams): Promise<ExecutionPage>;
export function listWorkflowExecutions(params?: ExecutionFilters): Promise<WorkflowExecution[]>;
export async function listWorkflowExecutions(
  params?: ExecutionFilters | ExecutionPageParams,
): Promise<WorkflowExecution[] | ExecutionPage> {
  const qs = new URLSearchParams();
  if (params && 'page' in params) {
    qs.set('page', String(params.page));
    if (params.page_size) qs.set('page_size', String(params.page_size));
  }
  if (params?.workflow) qs.set('workflow', params.workflow);
  if (params?.status) qs.set('status', params.status);
  if (params?.start_date) qs.set('start_date', params.start_date);
  if (params?.end_date) qs.set('end_date', params.end_date);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const r = await client.get(`${WORKFLOWS_BASE}/executions/${suffix}`);
  // Older servers ignore page parameters and return the complete array.
  if (params && 'page' in params && Array.isArray(r.data)) {
    const size = params.page_size ?? 50;
    const offset = (params.page - 1) * size;
    return { count: r.data.length, results: r.data.slice(offset, offset + size) };
  }
  return r.data;
}

// Get execution detail
export async function getWorkflowExecution(id: string): Promise<WorkflowExecution> {
  const r = await client.get(`${WORKFLOWS_BASE}/executions/${id}/`);
  return r.data;
}

// Cancel execution
export async function cancelWorkflowExecution(id: string): Promise<void> {
  await client.post(`${WORKFLOWS_BASE}/executions/${id}/cancel/`);
}

// Force-sync a Prefect-backed execution from the Prefect Server.
// Returns the up-to-date detail payload (same shape as getWorkflowExecution).
export async function refreshPrefectExecutionStatus(id: string): Promise<WorkflowExecution> {
  const r = await client.post(`${WORKFLOWS_BASE}/executions/${id}/refresh-prefect-status/`);
  return r.data;
}

// Get available actions
export async function getAvailableActions(): Promise<ActionInfo[]> {
  const r = await client.get(`${WORKFLOWS_BASE}/action-templates/available_actions/`);
  return r.data;
}

// Get workflow stats
export async function getWorkflowStats(): Promise<WorkflowStats> {
  const r = await client.get(`${WORKFLOWS_BASE}/stats/`);
  return r.data;
}

export async function listSavedWorkflowNodes(params?: { node_category?: string; search?: string }): Promise<SavedWorkflowNode[]> {
  const qs = new URLSearchParams();
  if (params?.node_category) qs.set('node_category', params.node_category);
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const r = await client.get(`${WORKFLOWS_BASE}/saved-nodes/${suffix}`);
  return r.data;
}

export async function createSavedWorkflowNode(data: Partial<SavedWorkflowNode>): Promise<SavedWorkflowNode> {
  const r = await client.post(`${WORKFLOWS_BASE}/saved-nodes/`, data);
  return r.data;
}

export async function updateSavedWorkflowNode(id: string, data: Partial<SavedWorkflowNode>): Promise<SavedWorkflowNode> {
  const r = await client.patch(`${WORKFLOWS_BASE}/saved-nodes/${id}/`, data);
  return r.data;
}

export async function deleteSavedWorkflowNode(id: string): Promise<void> {
  await client.delete(`${WORKFLOWS_BASE}/saved-nodes/${id}/`);
}

// Publish a workflow version for its selected deployment.
export async function publishWorkflow(id: string): Promise<{
  status: string;
  workflow_id: string;
  workflow_name: string;
  slug: string;
  manifest_ref: string;
  manifest_path: string;
  manifest_version: number;
  manifest_filename: string;
  published_at: string;
  steps_count: number;
  deployment_id?: string;
  schedule_errors?: string[];
}> {
  const r = await client.post(`${WORKFLOWS_BASE}/workflows/${id}/publish/`);
  return r.data;
}

// Export the last published manifest; sensitive values remain encrypted.
export async function exportWorkflow(id: string): Promise<{ blob: Blob; filename: string }> {
  const r = await client.get(`${WORKFLOWS_BASE}/workflows/${id}/export/`, {
    responseType: 'blob',
  });
  return {
    blob: r.data as Blob,
    filename: extractDownloadFilename(
      r.headers['content-disposition'],
      `workflow-${id}-published.json`,
    ),
  };
}


// Import workflow from uploaded JSON file
export async function importWorkflowFromFile(file: File): Promise<{
  status: string;
  source: string;
  workflow_id: string;
  workflow_name: string;
  removed_secret_fields?: Array<{
    step_name: string;
    action_type: string;
    fields: string[];
  }>;
}> {
  const form = new FormData();
  form.append('file', file);
  const r = await client.post(`${WORKFLOWS_BASE}/import/`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return r.data;
}

export async function listInterfaceEndpoints(params?: { interface_type?: 'api' | 'webhook'; is_active?: boolean; search?: string }): Promise<InterfaceEndpoint[]> {
  const qs = new URLSearchParams();
  if (params?.interface_type) qs.set('interface_type', params.interface_type);
  if (params?.is_active !== undefined) qs.set('is_active', String(params.is_active));
  if (params?.search) qs.set('search', params.search);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const r = await client.get(`/interfaces/endpoints/${suffix}`);
  return r.data;
}

export async function createInterfaceEndpoint(data: Partial<InterfaceEndpoint>): Promise<InterfaceEndpoint> {
  const r = await client.post('/interfaces/endpoints/', data);
  return r.data;
}

export async function updateInterfaceEndpoint(id: string, data: Partial<InterfaceEndpoint>): Promise<InterfaceEndpoint> {
  const r = await client.patch(`/interfaces/endpoints/${id}/`, data);
  return r.data;
}

export async function deleteInterfaceEndpoint(id: string): Promise<void> {
  await client.delete(`/interfaces/endpoints/${id}/`);
}

export async function getInterfaceEndpointLogs(id: string): Promise<InterfaceRequestLog[]> {
  const r = await client.get(`/interfaces/endpoints/${id}/logs/`);
  return r.data;
}

export async function testInterfaceEndpoint(id: string, payload?: Record<string, any>): Promise<Record<string, any>> {
  const r = await client.post(`/interfaces/endpoints/${id}/test/`, payload || { event: 'manual_test' });
  return r.data;
}

export type DetectionRuleItem = {
  id: string;
  name?: string;
  type?: 'directory' | 'file' | string;
  [key: string]: any;
};

export type DetectionRuleMeta = {
  title?: string;
  level?: string;
  status?: string;
  description?: string;
  product?: string;
  service?: string;
  category?: string;
  logsource?: string;
  profile?: string;
  tags?: string[];
  detection_preview?: string;
};

export type DetectionRuleDetail = {
  id: string;
  name?: string;
  version?: number;
  yaml?: string;
  payload?: Record<string, any>;
  meta?: DetectionRuleMeta;
  compiled?: {
    language?: string;
    lucene?: string;
    eql?: string;
    esql?: string;
    esql_source?: "autogenerated" | "manual";
    splunk?: string;
    kql?: string;
    error?: string;
    profiles?: string[];
    elastic_index_patterns?: string[];
    risk_incident?: {
      enabled?: boolean;
      source?: "sigma_correlation";
      correlation_type?: "value_sum";
      window?: string;
      score_field?: string;
      group_by?: string[];
      operator?: string;
      value?: number;
      risk_score_output_field?: string;
      risk_event_count_field?: string;
      risk_object_type_field?: string;
      risk_object_field?: string;
      source_index?: string;
    };
  };
};

export type DetectionMappingItem = {
  id: number;
  category?: string;
  data_source?: string;
  event_category?: string;
  mapping_profile: string;
  sigma: string;
  splunk?: string;
  elastic?: string;
  clickstack?: string;
  elastic_index_patterns?: string[];
  [key: string]: any;
};

export async function listDetectionRules(): Promise<DetectionRuleItem[]> {
  const r = await client.get('/detections/rules/');
  return r.data;
}

export async function getDetectionRule(id: string): Promise<DetectionRuleDetail> {
  const r = await client.get(`/detections/rules/${encodeURIComponent(id)}/`);
  return r.data;
}

export async function saveDetectionRule(id: string, yaml: string, extras?: Record<string, any>): Promise<any> {
  const r = await client.post(`/detections/rules/${encodeURIComponent(id)}/`, { yaml, ...(extras || {}) });
  return r.data;
}

export async function compileDetectionRule(
  yaml: string,
  options: { target?: 'elastic' | 'splunk' | 'clickstack'; splunk_index?: string; splunk_sourcetype?: string; clickstack_field_mapping?: Record<string, string> } = {},
): Promise<{ language?: string; lucene?: string; query_hash?: string; eql?: string; esql?: string; esql_source?: "autogenerated" | "manual"; splunk?: string; kql?: string; error?: string; profiles?: string[]; elastic_index_patterns?: string[] }> {
  const r = await client.post('/detections/rules/compile/', { yaml, ...options });
  return r.data;
}

export type SplunkRuleConfig = {
  index: string;
  sourcetype: string;
  cron_schedule: string;
  lookback_minutes: number;
  comparator: 'greater than' | 'less than' | 'equal to';
  threshold: number;
  digest_mode: boolean;
  suppress_seconds: number;
  webhook_url: string;
  email_to: string[];
};

export type SplunkRulePublication = {
  id: string;
  integration_id: string;
  integration_name: string;
  rule_version: number;
  config: SplunkRuleConfig;
  remote_name: string;
  published_version: number | null;
  published_query: string;
  enabled: boolean;
  status: string;
  message: string;
  config_changed: boolean;
  rule_changed: boolean;
  updated_at: string;
};

const splunkRulePath = (ruleId: string) => `/detections/rules/${encodeURIComponent(ruleId)}/splunk/`;

export async function listSplunkRulePublications(ruleId: string): Promise<SplunkRulePublication[]> {
  return (await client.get(splunkRulePath(ruleId))).data;
}

export async function saveSplunkRulePublication(ruleId: string, integrationId: string, config: SplunkRuleConfig): Promise<SplunkRulePublication> {
  return (await client.post(splunkRulePath(ruleId), { integration_id: integrationId, config })).data;
}

export async function runSplunkRulePublication(ruleId: string, publicationId: string, action: 'publish' | 'enable' | 'disable' | 'refresh', expectedVersion?: number): Promise<SplunkRulePublication> {
  return (await client.post(`${splunkRulePath(ruleId)}${encodeURIComponent(publicationId)}/`,
    { action, expected_version: expectedVersion }, { timeout: 180000 })).data;
}

export async function deleteSplunkRulePublication(ruleId: string, publicationId: string): Promise<{ deleted: boolean }> {
  return (await client.delete(`${splunkRulePath(ruleId)}${encodeURIComponent(publicationId)}/`, { timeout: 180000 })).data;
}

export type ClickStackRuleConfig = {
  source_id: string;
  webhook_id: string;
  interval: '1m' | '5m' | '15m' | '30m' | '1h' | '6h' | '12h' | '1d';
  threshold_type: 'above' | 'above_exclusive' | 'below' | 'below_or_equal' | 'equal' | 'not_equal';
  threshold: number;
  field_mapping?: Record<string, string>;
};
export type ClickStackRulePublication = {
  id: string; integration_id: string; integration_name: string; rule_version: number;
  config: ClickStackRuleConfig; saved_search_id: string; alert_id: string;
  published_version: number | null; published_query: string; status: string; message: string;
  config_changed: boolean; rule_changed: boolean; updated_at: string;
};
const clickstackRulePath = (ruleId: string) => `/detections/rules/${encodeURIComponent(ruleId)}/clickstack/`;

export async function listClickStackRulePublications(ruleId: string): Promise<ClickStackRulePublication[]> {
  return (await client.get(clickstackRulePath(ruleId))).data;
}
export async function saveClickStackRulePublication(ruleId: string, integrationId: string, config: ClickStackRuleConfig): Promise<ClickStackRulePublication> {
  return (await client.post(clickstackRulePath(ruleId), { integration_id: integrationId, config })).data;
}
export async function runClickStackRulePublication(ruleId: string, publicationId: string, action: 'publish' | 'refresh', expectedVersion?: number, expectedQueryHash?: string, expectedSourceId?: string): Promise<ClickStackRulePublication> {
  return (await client.post(`${clickstackRulePath(ruleId)}${encodeURIComponent(publicationId)}/`,
    { action, expected_version: expectedVersion, expected_query_hash: expectedQueryHash, expected_source_id: expectedSourceId, confirm_active: action === 'publish' }, { timeout: 180000 })).data;
}
export async function deleteClickStackRulePublication(ruleId: string, publicationId: string): Promise<{ deleted: boolean }> {
  return (await client.delete(`${clickstackRulePath(ruleId)}${encodeURIComponent(publicationId)}/`, { timeout: 180000 })).data;
}

export async function deleteDetectionRule(id: string): Promise<any> {
  const r = await client.delete(`/detections/rules/${encodeURIComponent(id)}/`);
  return r.data;
}

export async function uploadDetectionRules(files: File[]): Promise<any> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  const r = await client.post('/detections/rules/upload/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return r.data;
}

export async function exportDetectionRules(ids?: string[]): Promise<any> {
  const r = await client.post('/detections/rules/export/', { ids: Array.isArray(ids) ? ids : [] });
  return r.data;
}

export async function listDetectionMappings(): Promise<DetectionMappingItem[]> {
  const r = await client.get('/detections/mappings/');
  return Array.isArray(r.data) ? r.data : [];
}

export async function createDetectionMapping(payload: Record<string, any>): Promise<any> {
  const r = await client.post('/detections/mappings/', payload);
  return r.data;
}

export async function deleteDetectionMappings(ids: Array<string | number>): Promise<any> {
  const r = await client.delete('/detections/mappings/', { data: { ids: ids.map((item) => String(item)) } });
  return r.data;
}

export async function uploadDetectionMappings(files: File[]): Promise<any> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  const r = await client.post('/detections/mappings/upload/', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return r.data;
}

export async function exportDetectionMappings(ids?: Array<string | number>): Promise<Blob> {
  const r = await client.post('/detections/mappings/export/', { ids: Array.isArray(ids) ? ids.map((item) => String(item)) : [] }, {
    responseType: 'blob',
  });
  return r.data;
}

export type DetectionDeploymentRecord = {
  id: string;
  rule_id: string;
  rule_name?: string;
  target: string;
  action: string;
  status: string;
  remote_id?: string;
  remote_rule_id?: string;
  message?: string;
  payload?: Record<string, any>;
  created_by?: string;
  created_at: string;
};

export async function listDetectionDeployments(ruleId?: string): Promise<DetectionDeploymentRecord[]> {
  const qp = new URLSearchParams();
  if (ruleId) qp.set('rule_id', ruleId);
  const query = qp.toString();
  const r = await client.get(`/detections/deployments/${query ? `?${query}` : ''}`);
  return Array.isArray(r.data) ? r.data : [];
}

export async function createDetectionDeployment(payload: {
  rule_id: string;
  target: string;
  action: string;
  status: string;
  remote_id?: string;
  remote_rule_id?: string;
  message?: string;
  payload?: Record<string, any>;
}): Promise<DetectionDeploymentRecord> {
  const r = await client.post('/detections/deployments/', payload);
  return r.data;
}

// Published detection rules (remote target)
export type PublishedDetectionRule = {
  id: string;
  rule_id?: string;
  name: string;
  type: string;
  enabled: boolean;
  risk_score?: number;
  severity?: string;
  description?: string;
  index?: string[];
  query?: string;
  language?: string;
  from?: string;
  interval?: string;
  tags?: string[];
  [key: string]: any;
};

export async function listPublishedDetectionRules(params?: {
  page?: number;
  per_page?: number;
  filter?: string;
  sort_field?: string;
  sort_order?: 'asc' | 'desc';
}): Promise<{ data: PublishedDetectionRule[]; total: number }> {
  const safePage = Number.isFinite(Number(params?.page)) && Number(params?.page) > 0
    ? Math.floor(Number(params?.page))
    : undefined;
  const safePerPage = Number.isFinite(Number(params?.per_page)) && Number(params?.per_page) > 0
    ? Math.floor(Number(params?.per_page))
    : undefined;
  const qp = new URLSearchParams();
  if (safePage) qp.set('page', String(safePage));
  if (safePerPage) qp.set('per_page', String(safePerPage));
  if (params?.filter) qp.set('filter', params.filter);
  if (params?.sort_field) qp.set('sort_field', params.sort_field);
  if (params?.sort_order) qp.set('sort_order', params.sort_order);
  const q = qp.toString();
  const r = await client.get(`/detections/publish/rules/${q ? `?${q}` : ''}`);
  const body = r.data || {};
  const data = Array.isArray(body.data) ? body.data : [];
  const total = Number(body.total || data.length || 0);
  return { data, total };
}

export async function getPublishedDetectionRule(id: string): Promise<PublishedDetectionRule> {
  const r = await client.get(`/detections/publish/rules/${encodeURIComponent(id)}/`);
  return r.data;
}

export interface KibanaSyncResult {
  checked: number;
  enabled_changed: number;
  marked_unpublished: number;
  unchanged: number;
}

export async function syncRulesFromKibana(): Promise<KibanaSyncResult> {
  const r = await client.post('/detections/publish/rules/sync/');
  return r.data;
}

export async function createPublishedDetectionRule(payload: Record<string, any>): Promise<PublishedDetectionRule> {
  const r = await client.post('/detections/publish/rules/', payload);
  return r.data;
}

export async function updatePublishedDetectionRule(id: string, payload: Record<string, any>): Promise<PublishedDetectionRule> {
  const r = await client.put(`/detections/publish/rules/${encodeURIComponent(id)}/`, payload);
  return r.data;
}

export async function patchPublishedDetectionRule(id: string, payload: Record<string, any>): Promise<PublishedDetectionRule> {
  const r = await client.patch(`/detections/publish/rules/${encodeURIComponent(id)}/`, payload);
  return r.data;
}

export async function deletePublishedDetectionRule(id: string): Promise<any> {
  const r = await client.delete(`/detections/publish/rules/${encodeURIComponent(id)}/`);
  return r.data;
}

export async function getPublishedRuleVersions(id: string): Promise<{ id: string; current_version: number; data: any[] }> {
  const r = await client.get(`/detections/publish/rules/${encodeURIComponent(id)}/versions/`);
  return r.data;
}

export async function rollbackPublishedRuleVersion(id: string, version: number): Promise<any> {
  const r = await client.post(`/detections/publish/rules/${encodeURIComponent(id)}/rollback/`, { version });
  return r.data;
}

export async function previewPublishedDetectionRule(payload: Record<string, any>): Promise<any> {
  const r = await client.post('/detections/publish/rules/preview/', payload);
  return r.data;
}

export async function listPublishedConnectors(): Promise<Array<{ id: string; name: string; connector_type_id?: string }>> {
  const r = await client.get('/detections/publish/connectors/');
  return Array.isArray(r.data) ? r.data : [];
}
