// Test doubles for the generate-project handler (seam 1): an in-memory stand-in for the
// handful of Supabase tables and RPCs the handler touches, and a stubbed Anthropic API
// that streams canned responses. Used only by handler.test.ts.

// deno-lint-ignore-file no-explicit-any
type Row = Record<string, any>;

export interface FakeDb {
  tables: Record<string, Row[]>;
  rpcCalls: Array<{ name: string; args: Row }>;
  client: any;
}

export function fakeDb(opts: { userId?: string; balance?: number } = {}): FakeDb {
  const userId = opts.userId ?? 'user-1';
  const tables: Record<string, Row[]> = {
    profiles: [{ id: userId, credit_balance: opts.balance ?? 1_000_000, generations_used: 0 }],
    config: [
      { key: 'credit_in_rate', value: '1' },
      { key: 'credit_out_rate', value: '5' },
      { key: 'credit_margin', value: '1.1' },
    ],
    chat_sessions: [],
    projects: [],
    project_versions: [],
  };
  const rpcCalls: Array<{ name: string; args: Row }> = [];
  let seq = 0;
  const newId = (prefix: string) => `${prefix}-${++seq}`;

  function query(table: string) {
    const filters: Array<(r: Row) => boolean> = [];
    let op: 'select' | 'insert' | 'update' = 'select';
    let payload: Row[] = [];
    let patch: Row = {};
    let mode: 'many' | 'single' | 'maybeSingle' = 'many';

    const run = () => {
      const rows = tables[table] ??= [];
      let result: Row[];
      if (op === 'insert') {
        result = payload.map((r) => ({ id: newId(table), created_at: new Date().toISOString(), ...r }));
        rows.push(...result);
      } else if (op === 'update') {
        result = rows.filter((r) => filters.every((f) => f(r)));
        for (const r of result) Object.assign(r, patch);
      } else {
        result = rows.filter((r) => filters.every((f) => f(r)));
      }
      const copy = result.map((r) => ({ ...r }));
      if (mode === 'many') return { data: copy, error: null };
      if (copy.length > 1 || (mode === 'single' && copy.length === 0)) {
        return { data: null, error: { message: `expected one row in ${table}, got ${copy.length}` } };
      }
      return { data: copy[0] ?? null, error: null };
    };

    const builder: any = {
      select: () => builder,
      insert: (rows: Row | Row[]) => { op = 'insert'; payload = Array.isArray(rows) ? rows : [rows]; return builder; },
      update: (p: Row) => { op = 'update'; patch = p; return builder; },
      eq: (col: string, val: unknown) => { filters.push((r) => r[col] === val); return builder; },
      in: (col: string, vals: unknown[]) => { filters.push((r) => vals.includes(r[col])); return builder; },
      order: () => builder,
      limit: () => builder,
      single: () => { mode = 'single'; return Promise.resolve(run()); },
      maybeSingle: () => { mode = 'maybeSingle'; return Promise.resolve(run()); },
      then: (resolve: any, reject: any) => Promise.resolve(run()).then(resolve, reject),
    };
    return builder;
  }

  const client = {
    auth: {
      getUser: (token: string) => Promise.resolve(token === 'valid-token'
        ? { data: { user: { id: userId } }, error: null }
        : { data: { user: null }, error: { message: 'invalid token' } }),
    },
    from: (table: string) => query(table),
    storage: {
      from: (bucket: string) => ({
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.test/${bucket}/${path}` } }),
      }),
    },
    rpc: (name: string, args: Row) => {
      rpcCalls.push({ name, args });
      const profile = tables.profiles.find((p) => p.id === userId)!;
      if (name === 'reserve_credits') {
        if (profile.credit_balance < args.p_amount) return Promise.resolve({ data: null, error: null });
        profile.credit_balance -= args.p_amount;
        return Promise.resolve({ data: 'reservation-1', error: null });
      }
      return Promise.resolve({ data: 0, error: null });
    },
  };

  return { tables, rpcCalls, client };
}

// One canned Anthropic call: the text the model "writes" and the usage it reports.
export interface CannedCall { text: string; input: number; output: number }

// Streams canned responses in Anthropic's SSE format. `respond` gets the request body
// and the 0-based call number and returns the canned call (or an HTTP status to fail).
export function fakeAnthropic(respond: (body: any, n: number) => CannedCall | number) {
  const requests: any[] = [];
  const fetchFn = (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    const n = requests.length;
    requests.push(body);
    const canned = respond(body, n);
    if (typeof canned === 'number') return Promise.resolve(new Response('upstream error', { status: canned }));
    const events = [
      { type: 'message_start', message: { usage: { input_tokens: canned.input } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: canned.text } },
      { type: 'message_delta', usage: { output_tokens: canned.output } },
      { type: 'message_stop' },
    ];
    const sse = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
    return Promise.resolve(new Response(sse, { headers: { 'Content-Type': 'text/event-stream' } }));
  };
  return { fetch: fetchFn as typeof fetch, requests };
}

// Reads a handler response: plain JSON, or every SSE event in order.
export async function readResponse(res: Response): Promise<{ status: number; json?: any; events: any[] }> {
  const text = await res.text();
  if (!(res.headers.get('Content-Type') ?? '').includes('text/event-stream')) {
    return { status: res.status, json: text ? JSON.parse(text) : null, events: [] };
  }
  const events = text.split('\n\n')
    .map((chunk) => chunk.split('\n').find((l) => l.startsWith('data: ')))
    .filter((l): l is string => Boolean(l))
    .map((l) => JSON.parse(l.slice(6)))
    .filter((e) => e.type !== 'heartbeat');
  return { status: res.status, events };
}

export function projectRequest(body: Record<string, unknown>, token = 'valid-token'): Request {
  return new Request('http://localhost/generate-project', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
