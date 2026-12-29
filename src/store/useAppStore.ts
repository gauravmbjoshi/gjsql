import { create } from 'zustand';
import { api } from '../api/client';
import type {
  AutocompleteSchema,
  ConnectionProfile,
  ConnectResponse,
  DatabaseInfo,
  LocalServiceInfo,
  SavedQuery,
  SchemaOverview,
} from '../types/pg';

export type WorkspaceTabType =
  | 'query'
  | 'table-data'
  | 'table-structure'
  | 'dashboard'
  | 'erd'
  | 'admin';

export interface WorkspaceTab {
  id: string;
  type: WorkspaceTabType;
  title: string;
  connectionId: string;
  database: string;
  schema?: string;
  table?: string;
  initialSql?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface PasswordPromptState {
  connection: ConnectionProfile;
  database?: string;
  error?: string;
}

const LAST_SESSION_KEY = 'gjsql:lastSession';

function isAuthFailure(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes('password') ||
    lower.includes('authentication failed') ||
    lower.includes('fe_sendauth') ||
    lower.includes('access denied for user') ||
    lower.includes('28p01') ||
    lower.includes('28000')
  );
}

interface AppState {
  theme: 'dark' | 'light';
  connections: ConnectionProfile[];
  localServices: LocalServiceInfo[];
  loadingServices: boolean;
  controllingService: string | null;
  savedQueries: SavedQuery[];
  activeConnectionId: string | null;
  activeDatabase: string | null;
  connectionMeta: Record<string, ConnectResponse>;
  databases: DatabaseInfo[];
  schemas: SchemaOverview[];
  autocomplete: AutocompleteSchema | null;
  includeSystemSchemas: boolean;
  loadingSchemas: boolean;
  connectingId: string | null;

  tabs: WorkspaceTab[];
  activeTabId: string | null;

  showConnectionModal: boolean;
  editingConnection: ConnectionProfile | null;
  passwordPrompt: PasswordPromptState | null;
  showCommandPalette: boolean;
  showCreateTableModal: boolean;
  createTableSchema: string;

  toasts: ToastMessage[];

  toggleTheme: () => void;
  pushToast: (type: ToastMessage['type'], text: string) => void;
  dismissToast: (id: string) => void;

  loadConnections: () => Promise<void>;
  refreshLocalServices: () => Promise<void>;
  controlService: (serviceName: string, action: 'start' | 'stop' | 'restart') => Promise<void>;
  loadSavedQueries: () => Promise<void>;
  saveQuerySnippet: (name: string, sql: string, folder?: string) => Promise<void>;
  deleteSavedQuery: (id: string) => Promise<void>;
  saveConnection: (profile: ConnectionProfile) => Promise<ConnectionProfile>;
  deleteConnection: (id: string) => Promise<void>;
  connectToServer: (
    connectionId: string,
    database?: string,
    passwordOverride?: string | null,
    savePassword?: boolean
  ) => Promise<void>;
  submitPasswordPrompt: (password: string, savePassword: boolean) => Promise<void>;
  closePasswordPrompt: () => void;
  disconnectServer: (connectionId: string) => Promise<void>;
  switchDatabase: (database: string) => Promise<void>;
  refreshSchemas: () => Promise<void>;
  setIncludeSystemSchemas: (v: boolean) => Promise<void>;

  openTab: (tab: Omit<WorkspaceTab, 'id'> & { id?: string }) => void;
  closeTab: (id: string) => void;
  setActiveTab: (id: string) => void;

  openConnectionModal: (editing?: ConnectionProfile | null) => void;
  closeConnectionModal: () => void;
  setShowCommandPalette: (v: boolean) => void;
  openCreateTableModal: (schema?: string) => void;
  closeCreateTableModal: () => void;
}

let tabCounter = 1;

export const useAppStore = create<AppState>((set, get) => ({
  theme: 'dark',
  connections: [],
  localServices: [],
  loadingServices: false,
  controllingService: null,
  savedQueries: [],
  activeConnectionId: null,
  activeDatabase: null,
  connectionMeta: {},
  databases: [],
  schemas: [],
  autocomplete: null,
  includeSystemSchemas: false,
  loadingSchemas: false,
  connectingId: null,

  tabs: [],
  activeTabId: null,

  showConnectionModal: false,
  editingConnection: null,
  passwordPrompt: null,
  showCommandPalette: false,
  showCreateTableModal: false,
  createTableSchema: 'public',

  toasts: [],

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    set({ theme: next });
  },

  pushToast: (type, text) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, type, text }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  loadConnections: async () => {
    try {
      const [list, savedQueries] = await Promise.all([
        api.listConnections(),
        api.listSavedQueries().catch(() => [] as SavedQuery[]),
      ]);
      set({ connections: list, savedQueries });

      // Discover local PostgreSQL / MySQL services and auto-register any new ones (like pgAdmin 4)
      await get().refreshLocalServices();

      // Auto-restore last active session when running in native desktop mode
      const currentList = get().connections;
      if (
        !get().activeConnectionId &&
        typeof window !== 'undefined' &&
        '__TAURI_INTERNALS__' in window
      ) {
        try {
          const raw = localStorage.getItem(LAST_SESSION_KEY);
          if (raw) {
            const { connectionId, database } = JSON.parse(raw) as {
              connectionId?: string;
              database?: string;
            };
            const target = currentList.find((c) => c.id === connectionId);
            if (target && (target.engine === 'sqlite' || target.password)) {
              void get().connectToServer(target.id, database).catch(() => {});
            }
          }
        } catch {
          // ignore
        }
      }
    } catch (e) {
      get().pushToast('error', `Failed to load connections: ${(e as Error).message}`);
    }
  },

  refreshLocalServices: async () => {
    set({ loadingServices: true });
    try {
      const services = await api.discoverLocalServices();
      set({ localServices: services, loadingServices: false });

      // Auto-register discovered local services if not already present in saved connections
      let current = get().connections;
      let added = false;
      for (const svc of services) {
        const exists = current.some(
          (c) =>
            c.serviceName === svc.serviceName ||
            ((c.engine ?? 'postgres') === svc.engine &&
              (c.host === '127.0.0.1' || c.host === 'localhost') &&
              c.port === svc.port)
        );
        if (!exists) {
          const newProfile: ConnectionProfile = {
            id: `auto-${svc.serviceName.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
            name: svc.displayName,
            group: 'Auto-Detected',
            engine: svc.engine,
            host: svc.host,
            port: svc.port,
            database: svc.defaultDatabase,
            username: svc.defaultUser,
            password: '',
            filePath: null,
            serviceName: svc.serviceName,
            sslMode: 'prefer',
            environment: 'local',
            readOnly: false,
            connectTimeoutSecs: 10,
            sshTunnel: null,
            color: null,
          };
          try {
            await api.saveConnection(newProfile);
            added = true;
          } catch {
            // ignore
          }
        }
      }
      if (added) {
        current = await api.listConnections();
        set({ connections: current });
      }
    } catch {
      set({ loadingServices: false });
    }
  },

  controlService: async (serviceName, action) => {
    set({ controllingService: serviceName });
    try {
      const msg = await api.controlLocalService(serviceName, action);
      get().pushToast('success', msg);
      // Give OS service manager a moment to transition state, then refresh
      await new Promise((r) => setTimeout(r, 1200));
      await get().refreshLocalServices();
    } catch (e) {
      get().pushToast('error', (e as Error).message);
    } finally {
      set({ controllingService: null });
    }
  },

  loadSavedQueries: async () => {
    try {
      const savedQueries = await api.listSavedQueries();
      set({ savedQueries });
    } catch {
      // ignore
    }
  },

  saveQuerySnippet: async (name, sql, folder = 'Saved') => {
    const { activeConnectionId, activeDatabase } = get();
    await api.saveQuery({
      id: '',
      name: name.trim(),
      folder,
      sql,
      connectionId: activeConnectionId,
      database: activeDatabase,
      updatedAt: new Date().toISOString(),
    });
    await get().loadSavedQueries();
    get().pushToast('success', `Saved query "${name.trim()}"`);
  },

  deleteSavedQuery: async (id) => {
    await api.deleteSavedQuery(id);
    await get().loadSavedQueries();
    get().pushToast('info', 'Removed saved query');
  },

  saveConnection: async (profile) => {
    const saved = await api.saveConnection(profile);
    const list = await api.listConnections();
    set({ connections: list });
    get().pushToast('success', `Saved connection "${saved.name}"`);
    return saved;
  },

  deleteConnection: async (id) => {
    await api.deleteConnection(id);
    if (get().activeConnectionId === id) {
      set({
        activeConnectionId: null,
        activeDatabase: null,
        databases: [],
        schemas: [],
        autocomplete: null,
      });
    }
    const list = await api.listConnections();
    set({ connections: list });
    get().pushToast('info', 'Connection deleted');
  },

  connectToServer: async (
    connectionId,
    database,
    passwordOverride = null,
    savePassword = false
  ) => {
    const profile = get().connections.find((c) => c.id === connectionId);
    set({ connectingId: connectionId });
    try {
      const resp = await api.connect(connectionId, database, passwordOverride, savePassword);
      if (savePassword) {
        const list = await api.listConnections();
        set({ connections: list });
      }
      try {
        localStorage.setItem(
          LAST_SESSION_KEY,
          JSON.stringify({ connectionId, database: resp.database })
        );
      } catch {
        // ignore
      }
      set((s) => ({
        activeConnectionId: connectionId,
        activeDatabase: resp.database,
        databases: resp.databases,
        connectionMeta: { ...s.connectionMeta, [connectionId]: resp },
        connectingId: null,
        passwordPrompt: null,
      }));
      await get().refreshSchemas();

      const existingTabs = get().tabs.filter((t) => t.connectionId === connectionId);
      if (existingTabs.length === 0) {
        const engine = profile?.engine ?? 'postgres';
        const sampleSql =
          engine === 'sqlite'
            ? `-- Connected to SQLite: ${resp.database}\n-- Press Ctrl+Enter / Cmd+Enter to execute\nSELECT sqlite_version() AS version, name, type FROM sqlite_master WHERE type IN ('table', 'view');`
            : engine === 'mysql'
            ? `-- Connected to MySQL: ${resp.database}\n-- Press Ctrl+Enter / Cmd+Enter to execute\nSELECT VERSION() AS version, DATABASE() AS current_db, NOW();`
            : `-- Connected to ${resp.database} (${resp.serverVersion.split(' ').slice(0, 2).join(' ')})\n-- Press Ctrl+Enter / Cmd+Enter to execute\nSELECT current_database(), current_user, now();`;

        get().openTab({
          type: 'query',
          title: `Query 1`,
          connectionId,
          database: resp.database,
          initialSql: sampleSql,
        });
      }
      get().pushToast('success', `Connected to ${resp.database}`);
    } catch (e) {
      const msg = (e as Error).message;
      set({ connectingId: null });
      if (profile && (profile.engine ?? 'postgres') !== 'sqlite' && isAuthFailure(msg)) {
        set({
          passwordPrompt: {
            connection: profile,
            database,
            error: passwordOverride !== null ? msg : undefined,
          },
        });
        return;
      }
      get().pushToast('error', msg);
      throw e;
    }
  },

  submitPasswordPrompt: async (password, savePassword) => {
    const prompt = get().passwordPrompt;
    if (!prompt) return;
    await get().connectToServer(prompt.connection.id, prompt.database, password, savePassword);
  },

  closePasswordPrompt: () => set({ passwordPrompt: null }),

  disconnectServer: async (connectionId) => {
    await api.disconnect(connectionId);
    set((s) => {
      const nextMeta = { ...s.connectionMeta };
      delete nextMeta[connectionId];
      const isCurrent = s.activeConnectionId === connectionId;
      return {
        connectionMeta: nextMeta,
        activeConnectionId: isCurrent ? null : s.activeConnectionId,
        activeDatabase: isCurrent ? null : s.activeDatabase,
        databases: isCurrent ? [] : s.databases,
        schemas: isCurrent ? [] : s.schemas,
        autocomplete: isCurrent ? null : s.autocomplete,
      };
    });
    get().pushToast('info', 'Disconnected');
  },

  switchDatabase: async (database) => {
    const cid = get().activeConnectionId;
    const prevDb = get().activeDatabase;
    if (!cid) return;
    await get().connectToServer(cid, database);
    set((s) => ({
      tabs: s.tabs.map((t) =>
        t.type === 'query' && t.connectionId === cid && (!prevDb || t.database === prevDb)
          ? { ...t, database }
          : t
      ),
    }));
  },

  refreshSchemas: async () => {
    const { activeConnectionId, activeDatabase, includeSystemSchemas } = get();
    if (!activeConnectionId || !activeDatabase) return;
    set({ loadingSchemas: true });
    try {
      const [schemas, autocomplete, databases] = await Promise.all([
        api.listSchemas(activeConnectionId, activeDatabase, includeSystemSchemas),
        api.getAutocomplete(activeConnectionId, activeDatabase),
        api.listDatabases(activeConnectionId, activeDatabase),
      ]);
      set({ schemas, autocomplete, databases, loadingSchemas: false });
    } catch (e) {
      set({ loadingSchemas: false });
      get().pushToast('error', `Schema refresh failed: ${(e as Error).message}`);
    }
  },

  setIncludeSystemSchemas: async (v) => {
    set({ includeSystemSchemas: v });
    await get().refreshSchemas();
  },

  openTab: (tab) => {
    const state = get();
    if (tab.type !== 'query') {
      const existing = state.tabs.find(
        (t) =>
          t.type === tab.type &&
          t.connectionId === tab.connectionId &&
          t.database === tab.database &&
          t.schema === tab.schema &&
          t.table === tab.table
      );
      if (existing) {
        set({ activeTabId: existing.id });
        return;
      }
    }
    const id = tab.id ?? `tab-${tabCounter++}`;
    const newTab: WorkspaceTab = { ...tab, id };
    set({
      tabs: [...state.tabs, newTab],
      activeTabId: id,
    });
  },

  closeTab: (id) => {
    set((s) => {
      const idx = s.tabs.findIndex((t) => t.id === id);
      const nextTabs = s.tabs.filter((t) => t.id !== id);
      let nextActive = s.activeTabId;
      if (s.activeTabId === id) {
        nextActive = nextTabs[Math.max(0, idx - 1)]?.id ?? null;
      }
      return { tabs: nextTabs, activeTabId: nextActive };
    });
  },

  setActiveTab: (id) => set({ activeTabId: id }),

  openConnectionModal: (editing = null) =>
    set({ showConnectionModal: true, editingConnection: editing }),
  closeConnectionModal: () => set({ showConnectionModal: false, editingConnection: null }),
  setShowCommandPalette: (v) => set({ showCommandPalette: v }),
  openCreateTableModal: (schema = 'public') =>
    set({ showCreateTableModal: true, createTableSchema: schema }),
  closeCreateTableModal: () => set({ showCreateTableModal: false }),
}));
