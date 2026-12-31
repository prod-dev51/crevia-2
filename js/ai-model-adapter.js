/* =============================================================================
 * Crevia 2.0 — ai-model-adapter.js  (022 · independent AI model connection interface)
 * -----------------------------------------------------------------------------
 * One common interface for every model provider so CreviBot and Guardian are not
 * tied to a single vendor:
 *   providers : mock (test-only) · openai_compatible · ollama · llama_cpp · vllm
 *   runtimes  : mock · ollama · llama_cpp · vllm
 *   methods   : generate() · healthCheck() · capabilities() · estimateResources()
 *
 * HONEST CONNECTION STATUS — `connected` is returned ONLY after a real endpoint
 * answered a real health probe (opts.network === true). In the browser / test
 * environment NO network call is made: a mock provider is `mock_test` and any
 * real provider without a confirmed probe is `not_configured`.
 * "Not connected" is never shown as working.
 *
 * No API key is ever stored in the app or the database. A host that runs
 * Ollama / llama.cpp / vLLM supplies its own key through server-side env and
 * passes it as `opts.apiKey` to the adapter at call time.
 * ========================================================================== */
(function () {
  'use strict';

  var VERSION = '1.0.0';
  var PROVIDERS = ['mock', 'openai_compatible', 'ollama', 'llama_cpp', 'vllm'];
  var RUNTIMES = ['mock', 'ollama', 'llama_cpp', 'vllm'];
  var STATUSES = ['not_configured', 'mock_test', 'connected'];
  var DEFAULT_ENDPOINTS = { ollama: 'http://localhost:11434', llama_cpp: 'http://localhost:8080', vllm: 'http://localhost:8000', openai_compatible: 'http://localhost:8000/v1' };
  var catalog = [];

  function setCatalog(rows) { catalog = Array.isArray(rows) ? rows : []; }
  function getCatalog() { return catalog; }
  function catalogRow(modelId) {
    for (var i = 0; i < catalog.length; i++) if (catalog[i].model_id === modelId) return catalog[i];
    return null;
  }

  function normalizeConfig(c) {
    c = c || {};
    var provider = String(c.provider || 'mock').toLowerCase();
    if (PROVIDERS.indexOf(provider) < 0) provider = 'mock';
    var runtime = String(c.runtime || (provider === 'mock' ? 'mock' : provider === 'openai_compatible' ? 'vllm' : provider)).toLowerCase();
    if (RUNTIMES.indexOf(runtime) < 0) runtime = provider === 'mock' ? 'mock' : 'vllm';
    return {
      ai_key: c.ai_key || null,
      provider: provider,
      runtime: runtime,
      model_id: String(c.model_id || (provider === 'mock' ? 'mock-test' : '')),
      endpoint_url: c.endpoint_url || (provider === 'mock' ? null : (DEFAULT_ENDPOINTS[provider] || null)),
      connection_status: c.connection_status || null,
      last_health_result: c.last_health_result || null,
      offline_mode: !!c.offline_mode
    };
  }

  /* Honest status: mock → mock_test; real provider → connected only when a real
     health result said connected=true, otherwise not_configured. */
  function statusOf(config) {
    var c = normalizeConfig(config);
    if (c.provider === 'mock') return 'mock_test';
    var hr = c.last_health_result || {};
    if (c.connection_status === 'connected' && hr.connected === true && hr.simulated !== true) return 'connected';
    return 'not_configured';
  }

  function honestLabel(status, lang) {
    var ko = String(lang || 'en').toLowerCase() === 'ko';
    if (status === 'connected') return ko ? '연결됨 (실제 헬스 체크 확인)' : 'Connected (real health check confirmed)';
    if (status === 'mock_test') return ko ? '모의 테스트 모드 · 미연결' : 'Mock test mode · Not connected';
    return ko ? '미연결 · Not connected' : 'Not connected · 미연결';
  }

  function capabilities(config) {
    var c = normalizeConfig(config);
    var st = statusOf(c);
    var row = catalogRow(c.model_id);
    return {
      provider: c.provider,
      runtime: c.runtime,
      model_id: c.model_id,
      connection_status: st,
      real_model_connected: st === 'connected',
      mock_only: st !== 'connected',
      chat: true,
      streaming: c.provider !== 'mock',
      tools: c.provider !== 'mock',
      offline_capable: c.provider !== 'mock',
      context_length: row ? row.context_length : null,
      runtime_tags: row ? row.runtime_tags : null,
      license: row ? row.license_name : null,
      license_verified: row ? !!row.license_verified : null
    };
  }

  /* Approximate VRAM / RAM from the catalog (not a measurement). */
  function estimateResources(modelId, quant) {
    var row = typeof modelId === 'object' && modelId ? modelId : catalogRow(modelId);
    if (!row) return { found: false, model_id: modelId || null, options: [], note: 'model not in catalog' };
    var opts = Array.isArray(row.resource_estimates) ? row.resource_estimates : [];
    var pick = null;
    for (var i = 0; i < opts.length; i++) {
      if (quant && String(opts[i].quant).toLowerCase() === String(quant).toLowerCase()) { pick = opts[i]; break; }
    }
    if (!pick && opts.length) pick = opts[0];
    return {
      found: !!pick,
      model_id: row.model_id,
      display_name: row.display_name,
      params_b: row.params_b,
      active_params_b: row.active_params_b || null,
      quant: pick ? pick.quant : null,
      vram_gb: pick ? pick.vram_gb : null,
      ram_gb: pick ? pick.ram_gb : null,
      note: pick && pick.note ? pick.note : null,
      options: opts,
      disclaimer_en: 'Approximate estimates from the catalog — not measured on your hardware.',
      disclaimer_ko: '카탈로그의 대략적 추정치이며 실제 하드웨어에서 측정한 값이 아닙니다.'
    };
  }

  /* Request builders — used only by a real host (never called in the test UI). */
  function buildRequest(config, messages, opts) {
    var c = normalizeConfig(config);
    opts = opts || {};
    var base = String(c.endpoint_url || DEFAULT_ENDPOINTS[c.provider] || '').replace(/\/+$/, '');
    var model = opts.model || (c.provider === 'openai_compatible' || c.runtime === 'vllm' ? c.model_id : (catalogRow(c.model_id) && catalogRow(c.model_id).ollama_tag) || c.model_id);
    var headers = { 'Content-Type': 'application/json' };
    if (c.provider === 'ollama') {
      return { url: base + '/api/chat', headers: headers, body: { model: model, messages: messages, stream: false } };
    }
    if (c.provider === 'llama_cpp') {
      return { url: base + '/v1/chat/completions', headers: headers, body: { model: model, messages: messages, stream: false } };
    }
    // openai_compatible / vllm
    if (opts.apiKey) headers.Authorization = 'Bearer ' + opts.apiKey;
    return { url: base + '/chat/completions', headers: headers, body: { model: model, messages: messages, stream: false } };
  }

  function getPath(obj, path) {
    var cur = obj;
    for (var i = 0; i < path.length; i++) { if (cur == null) return null; cur = cur[path[i]]; }
    return cur;
  }

  function mockReply(messages, lang) {
    var last = '';
    if (Array.isArray(messages) && messages.length) last = String(messages[messages.length - 1].content || '').slice(0, 60);
    var ko = String(lang || 'en').toLowerCase() === 'ko';
    return ko
      ? '[모의 응답 · 실제 모델 아님] "' + last + '"에 대한 테스트 응답이에요. 어떤 실제 AI 모델도 호출되지 않았고 비용은 $0입니다.'
      : '[Mock reply · not a real model] Test response to "' + last + '". No real AI model was called and the cost is $0.';
  }

  /* healthCheck — default = honest simulated check with NO network call.
     opts.network === true performs a real probe (to be used on the host). */
  async function healthCheck(config, opts) {
    var c = normalizeConfig(config || {});
    opts = opts || {};
    if (c.provider === 'mock') {
      return { ok: true, connected: false, simulated: true, status: 'mock_test', provider: c.provider, model_id: c.model_id,
        message: honestLabel('mock_test', opts.lang), network: false };
    }
    if (opts.network === true && c.endpoint_url) {
      try {
        var url = c.provider === 'ollama' ? String(c.endpoint_url).replace(/\/+$/, '') + '/api/tags' : String(c.endpoint_url).replace(/\/+$/, '') + '/v1/models';
        var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, opts.timeoutMs || 4000) : null;
        var res = await fetch(url, { method: 'GET', signal: ctrl ? ctrl.signal : undefined });
        if (timer) clearTimeout(timer);
        var ms = Math.round(((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0);
        if (res && res.ok) {
          return { ok: true, connected: true, simulated: false, status: 'connected', provider: c.provider, model_id: c.model_id, latency_ms: ms, network: true };
        }
        return { ok: false, connected: false, simulated: false, status: 'not_configured', provider: c.provider, model_id: c.model_id, http_status: res ? res.status : null, network: true };
      } catch (e) {
        return { ok: false, connected: false, simulated: false, status: 'not_configured', provider: c.provider, model_id: c.model_id, error: String(e && e.message ? e.message : e), network: true };
      }
    }
    return { ok: false, connected: false, simulated: true, status: 'not_configured', provider: c.provider, model_id: c.model_id,
      endpoint_configured: !!c.endpoint_url, network: false,
      message: honestLabel('not_configured', opts.lang) + (opts.lang === 'ko' ? ' — 테스트 환경에서는 실제 엔드포인트에 접속하지 않아요.' : ' — no real endpoint is contacted from the test environment.') };
  }

  /* generate — mock provider returns a clearly-labelled mock reply (no network).
     A real provider that is not connected refuses honestly instead of pretending. */
  async function generate(config, messages, opts) {
    var c = normalizeConfig(config || {});
    opts = opts || {};
    var st = statusOf(c);
    if (c.provider === 'mock') {
      return { ok: true, mock: true, model: c.model_id, content: mockReply(messages, opts.lang), usage: { total_tokens: 0 }, cost_usd: 0 };
    }
    if (st !== 'connected' || opts.network !== true) {
      return { ok: false, mock: false, status: st, error: 'not_connected', content: null,
        message: 'Not connected — a real model must pass a real health check on the host before generate() can run.' };
    }
    var req = buildRequest(c, messages, opts);
    var res = await fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) });
    if (!res.ok) return { ok: false, status: 'error', http_status: res.status, content: null };
    var data = await res.json();
    var content = getPath(data, ['choices', 0, 'message', 'content']) || getPath(data, ['message', 'content']) || '';
    return { ok: true, mock: false, model: c.model_id, content: content, cost_usd: 0 };
  }

  /* Deterministic placeholder benchmark for the test UI (no model called). */
  function mockBenchmark(aiKey, modelId) {
    function h(s) { var x = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) { x = ((x << 5) - x + s.charCodeAt(i)) | 0; } return Math.abs(x); }
    return { quality_score: 60 + (h(aiKey + '|' + modelId) % 21), reasoning_score: 55 + (h(aiKey + '|reason|' + modelId) % 26), tests: 12, is_mock: true };
  }

  window.C2 = window.C2 || {};
  window.C2.adapters = window.C2AIAdapter = {
    version: VERSION, PROVIDERS: PROVIDERS, RUNTIMES: RUNTIMES, STATUSES: STATUSES, DEFAULT_ENDPOINTS: DEFAULT_ENDPOINTS,
    setCatalog: setCatalog, getCatalog: getCatalog, catalogRow: catalogRow,
    normalizeConfig: normalizeConfig, statusOf: statusOf, honestLabel: honestLabel,
    capabilities: capabilities, estimateResources: estimateResources, buildRequest: buildRequest,
    healthCheck: healthCheck, generate: generate, mockBenchmark: mockBenchmark
  };
})();
