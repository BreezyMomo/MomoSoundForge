import { createServer } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAIConnection } from '../src/aiConnection.ts';
import { startAIServer } from '../tools/ai-server.mjs';
import { createModelSession, MODEL_REQUEST_BYTES } from '../tools/ai-model.mjs';
import { makeProject, makeLayer } from '../src/model.ts';
import { noteTrackDefinition } from '../src/soundDefinitions.ts';
import { BASIC_SYNTH } from '../src/synthesizers.ts';
import { emptyScore } from '../src/instruments.ts';
import { readPhrase } from '../src/phraseRevision.ts';
import { phraseBrief, acceptPhraseTake } from '../src/phraseTakes.ts';

const origin = 'http://localhost:5180';
const apiKey = 'fixture-only-key';
const candidates = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];
const brief = {
  scene: 'Village after the rain', mood: 'calm', seconds: 12, loop: true, count: 3,
  scoreFormat: { unit: 'beats' }, instruments: [{ id: 'flute' }], language: 'en',
  revision: { selected: candidates[0], previousCandidates: candidates, feedback: 'Less dense' },
};
const compose = { action: 'compose', brief };
const configure = (baseUrl, key = apiKey) => ({ action: 'configure', baseUrl, model: 'test-composer', apiKey: key });
const envelope = content => JSON.stringify({ choices: [{ message: { content } }] });
const answer = JSON.stringify({ candidates });
const cleanup = [];
afterEach(async () => {
  try { while (cleanup.length) await cleanup.pop()(); }
  finally { vi.unstubAllGlobals(); }
});

async function provider(handler) {
  const server = createServer(async (req, res) => {
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    handler(req, res, JSON.parse(Buffer.concat(parts).toString()));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanup.push(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return 'http://127.0.0.1:' + server.address().port;
}

async function bridge(options = {}) {
  const service = await startAIServer({ port: 0, origins: [origin], ...options });
  cleanup.push(service.close);
  return service;
}

async function page(service) {
  const { pageId, token } = await (await fetch(service.base + '/pages/connect', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}',
  })).json();
  return async (data, override = {}) => {
    const response = await fetch(service.base + '/pages/' + pageId + '/model', {
      method: 'POST', headers: { Origin: origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...override },
      body: typeof data === 'string' ? data : JSON.stringify(data),
    });
    return { status: response.status, body: await response.json() };
  };
}

describe('per-page music models', () => {
  it('routes a selection-only brief through the configured model and validates its returned notes', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(envelope('OK')));
    const send = await page(await bridge({ fetcher }));
    await send(configure('https://example.invalid'));
    const base = makeProject('Private work');
    const { instrument } = noteTrackDefinition(BASIC_SYNTH);
    const note = { id: 'original', instrumentId: instrument.id, start: 0, duration: .5, midi: 62, velocity: 93, articulation: 'normal' };
    base.inputs.push(makeLayer({ type: 'instrument', duration: 6, id: 'part', score: {
      ...emptyScore(), instruments: [instrument], notes: [note, { ...note, id: 'later', start: 6 }],
    } }));
    const range = { path: [], id: 'part', fromBeat: 0, toBeat: 4 };
    const selected = readPhrase(base, range);
    const revision = { base, range, playback: { start: 0, end: 2 }, bars: '1' };
    const brief = phraseBrief(selected, 'Play more softly', 'en');
    for (const start of [0, 5]) {
      const response = { candidates: [{ name: 'Lighter', notes: [{ id: 'n1', velocity: 70, start }] }] };
      fetcher.mockResolvedValueOnce(new Response(envelope(JSON.stringify(response))));
      const result = await send({ action: 'compose', brief });
      const payload = JSON.parse(JSON.parse(fetcher.mock.lastCall[1].body).messages[1].content);
      expect(payload.scoreFormat.kind).toBe('phrase');
      expect(payload.scoreFormat.original).toHaveLength(1);
      expect(JSON.stringify(payload)).not.toContain('Private work');
      expect(result.body).toEqual(response);
      if (start) expect(() => acceptPhraseTake(revision, result.body)).toThrow('phraseBlock.range');
      else expect(readPhrase(acceptPhraseTake(revision, result.body).project, range).notes[0].velocity).toBe(70);
    }
    expect(selected.notes[0].velocity).toBe(93);
  });
  it('calls the actual local chat endpoint only on request and sends only the musical brief', async () => {
    const calls = [];
    const base = await provider((req, res, body) => {
      calls.push({ path: req.url, auth: req.headers.authorization, body });
      res.end(envelope(calls.length === 1 ? 'OK' : '```json\n' + answer + '\n```'));
    });
    const service = await bridge();
    const first = await page(service), second = await page(service);
    expect((await first(configure(base), { Authorization: 'Bearer ' + service.token })).status).toBe(401);
    expect((await first(configure(base), { Origin: 'https://not-allowed.invalid' })).status).toBe(403);
    expect((await first(compose)).body).toEqual({ error: 'aiModel.config' });
    expect(calls).toHaveLength(0);
    expect(await first(configure(base))).toEqual({ status: 200, body: { configured: true } });
    expect((await second(compose)).body).toEqual({ error: 'aiModel.config' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ path: '/v1/chat/completions', auth: 'Bearer ' + apiKey, body: { model: 'test-composer', stream: false } });
    expect(JSON.stringify(calls[0].body)).not.toContain(apiKey);
    expect(JSON.stringify(calls[0].body)).not.toContain(brief.scene);
    expect(await first({ action: 'compose', brief: {
      ...brief, requestId: 'private', pageId: 'private', project: {}, credentials: 'private', audio: 'private',
    } })).toEqual({ status: 200, body: { candidates } });
    expect(calls[1].body.messages[0].content).toContain('scoreFormat');
    expect(JSON.parse(calls[1].body.messages[1].content)).toEqual(brief);
    expect((await first(configure(base + '/api/v1/', ''))).body).toEqual({ configured: true });
    expect(calls[2].path).toBe('/api/v1/chat/completions');
    expect(calls[2].auth).toBeUndefined();
    expect((await first({ action: 'clear' })).body).toEqual({ configured: false });
    expect((await first(compose)).body).toEqual({ error: 'aiModel.config' });
    expect(calls).toHaveLength(3);
  });

  it('applies the new count on revisions, including when asking for fewer takes than before', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(envelope('OK')));
    const send = await page(await bridge({ fetcher }));
    await send(configure('https://example.invalid'));
    for (const count of [undefined, null, '2', 1.5, 0, 4]) {
      expect((await send({ ...compose, brief: { ...brief, count } })).body).toEqual({ error: 'aiModel.config' });
    }
    expect(fetcher).toHaveBeenCalledOnce();
    for (const count of [1, 2]) {
      const revision = { ...brief, count, seconds: 68.7 };
      const request = { action: 'compose', brief: revision };
      fetcher.mockResolvedValueOnce(new Response(envelope(answer)));
      expect((await send(request)).body).toEqual({ error: 'aiModel.response' });
      const requested = { candidates: candidates.slice(0, count) };
      fetcher.mockResolvedValueOnce(new Response(envelope(JSON.stringify(requested))));
      expect((await send(request)).body).toEqual(requested);
      const { messages } = JSON.parse(fetcher.mock.lastCall[1].body);
      expect(JSON.parse(messages[1].content)).toEqual(revision);
    }
  });

  it('does not follow redirects or reuse an old key after a rejected configuration', async () => {
    const calls = [];
    const destination = await provider((req, res) => { calls.push('unexpected'); res.end(envelope('OK')); });
    const base = await provider((req, res) => {
      calls.push(req.url);
      if (req.url === '/v1/chat/completions') return res.end(envelope('OK'));
      res.writeHead(307, { Location: destination });
      res.end();
    });
    const send = await page(await bridge());
    expect((await send(configure(base + '/v1/chat/completions'))).body.configured).toBe(true);
    expect((await send(configure(base + '/redirect', ''))).body).toEqual({ error: 'aiModel.network' });
    expect((await send(compose)).body).toEqual({ error: 'aiModel.config' });
    expect(calls).toEqual(['/v1/chat/completions', '/redirect/chat/completions']);
  });

  it('validates destinations and bounds requests without revealing parser or provider details', async () => {
    const fetcher = vi.fn(async () => new Response(apiKey, { status: 401 }));
    const send = await page(await bridge({ fetcher }));
    for (const body of [
      configure('http://example.invalid/v1'), configure('https://example.invalid', ''),
      configure('https://name:pass@example.invalid/v1'), configure('https://example.invalid/?key=test'),
      configure('http://localhost.example.invalid'), configure('ftp://127.0.0.1'),
      configure('http://localhost', 'key\nextra'), '{"apiKey":"' + apiKey + '"',
    ]) expect((await send(body)).body).toEqual({ error: 'aiModel.config' });
    expect((await send({ ...compose, extra: 'x'.repeat(MODEL_REQUEST_BYTES) })).body).toEqual({ error: 'aiModel.limit' });
    expect(fetcher).not.toHaveBeenCalled();
    expect((await send(configure('https://example.invalid/v1'))).body).toEqual({ error: 'aiModel.auth' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][1].redirect).toBe('error');
  });

  it('rejects malformed, excessive and credential-bearing provider responses and accepts plain JSON', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(envelope('OK')));
    const send = await page(await bridge({ fetcher }));
    await send(configure('https://example.invalid'));
    for (const [response, error] of [
      [new Response(envelope('not-json ' + apiKey)), 'aiModel.response'],
      [new Response(envelope(JSON.stringify({ candidates: [1, {}, {}] }))), 'aiModel.response'],
      [new Response(envelope(JSON.stringify({ candidates: [{}, {}] }))), 'aiModel.response'],
      [new Response(envelope(JSON.stringify({ candidates: [{ title: apiKey }, {}, {}] }))), 'aiModel.response'],
      [new Response(envelope('x'.repeat(1024 * 1024))), 'aiModel.limit'],
      [new Response(apiKey, { status: 429 }), 'aiModel.limit'],
      [new Response(apiKey, { status: 503 }), 'aiModel.network'],
    ]) {
      fetcher.mockResolvedValueOnce(response);
      expect((await send(compose)).body).toEqual({ error });
    }
    fetcher.mockResolvedValueOnce(new Response(envelope(answer)));
    expect((await send(compose)).body).toEqual({ candidates });
  });

  it('times out the model request and discards a late configuration after clearing', async () => {
    const slow = await provider(() => {});
    const send = await page(await bridge({ taskTimeout: 100 }));
    expect((await send(configure(slow))).body).toEqual({ error: 'aiModel.timeout' });
    const { promise, resolve } = Promise.withResolvers();
    const session = createModelSession(() => promise, 5000);
    const signal = new AbortController().signal;
    const pending = session.request(configure('http://localhost'), signal);
    await session.request({ action: 'clear' }, signal);
    resolve(new Response(envelope('OK')));
    await expect(pending).rejects.toThrow('aiModel.network');
    await expect(session.request(compose, signal)).rejects.toThrow('aiModel.config');
  });

  it('propagates browser cancellation and disconnects to the active provider without exposing model settings', async () => {
    const requests = [];
    const base = await provider((req, res, body) => {
      if (body.messages.length === 1) return res.end(envelope('OK'));
      const { promise, resolve } = Promise.withResolvers();
      res.once('close', resolve);
      requests.push(promise);
    });
    const service = await bridge();
    // The service captured native fetch above. Emulate only the browser Origin header.
    const native = globalThis.fetch;
    vi.stubGlobal('fetch', (url, init) => native(url, { ...init, headers: { ...init.headers, Origin: origin } }));
    const states = [];
    const connection = createAIConnection(vi.fn(), status => states.push(status));
    cleanup.push(connection.disconnect);
    await expect(connection.model(compose)).rejects.toThrow('ai.connectionError');
    await connection.connect(service.base, 'Test');
    await expect(connection.model(compose)).rejects.toThrow('aiModel.config');
    await expect(connection.model(configure(base))).resolves.toEqual({ configured: true });
    const abort = new AbortController();
    const pending = connection.model(compose, abort.signal);
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    abort.abort();
    await expect(pending).rejects.toThrow('ai.connectionError');
    await requests[0];
    const pendingAgain = connection.model(compose);
    const result = expect(pendingAgain).rejects.toThrow('ai.connectionError');
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    await connection.disconnect();
    await result;
    await requests[1];
    expect(JSON.stringify(states)).not.toContain(apiKey);
    expect(JSON.stringify(states)).not.toContain(brief.scene);
    expect(states.at(-1).state).toBe('disconnected');
  });
});
