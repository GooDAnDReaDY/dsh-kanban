/**
 * Remote DSH server relay client (#390).
 * Proxies board state, task actions, and sessions between local client and remote DSH server.
 * Zero Cyrillic literals in lib/ according to Issue #366 standard.
 */

/**
 * Check whether requests should be relayed to remote DSH server.
 *
 * @param {object} config
 * @returns {boolean}
 */
export function shouldRelay(config) {
  return Boolean(config && config.remoteMode && config.remoteServerUrl)
}

/**
 * Resolve target URL on remote DSH server.
 *
 * @param {object} config
 * @param {string} path
 * @returns {string}
 */
export function getRemoteServerUrl(config, path = '') {
  const base = String(config?.remoteServerUrl || '').trim().replace(/\/+$/, '')
  if (!base) return ''
  const cleanPath = path ? (path.startsWith('/') ? path : '/' + path) : ''
  return `${base}${cleanPath}`
}

/**
 * Build request headers including DSH auth token and cookies.
 *
 * @param {object} config
 * @param {object} [originalHeaders]
 * @returns {Record<string, string>}
 */
export function buildRemoteHeaders(config, originalHeaders = {}, resolvedToken = '') {
  const headers = {
    'Accept': 'application/json, text/plain, */*',
  }

  if (originalHeaders && typeof originalHeaders === 'object') {
    if (originalHeaders['content-type']) {
      headers['Content-Type'] = originalHeaders['content-type']
    }
    if (originalHeaders['accept']) {
      headers['Accept'] = originalHeaders['accept']
    }
  }

  const token = (resolvedToken || String(config?.remoteServerToken || '')).trim()
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
    headers['Cookie'] = `dsh_token=${token}`
  }

  return headers
}

/**
 * Relay an HTTP request to remote DSH server.
 *
 * @param {{
 *   config: object,
 *   path: string,
 *   method?: string,
 *   body?: any,
 *   headers?: object,
 *   timeoutMs?: number
 * }} options
 * @returns {Promise<{ status: number, body: any, headers?: object }>}
 */
export async function relayRequest({ config, path, urlPath, method = 'GET', body, headers, timeoutMs = 15000, resolveToken }) {
  const targetPath = urlPath || path || ''
  const url = getRemoteServerUrl(config, targetPath)
  if (!url) {
    return {
      status: 400,
      body: { error: 'not-configured', detail: 'remoteServerUrl is not configured' },
    }
  }
  let resolvedToken = ''
  const tokenRef = String(config?.remoteServerToken || '').trim()
  if (typeof resolveToken === 'function' && tokenRef) {
    try {
      resolvedToken = (await resolveToken(tokenRef)) || tokenRef
    } catch {
      resolvedToken = tokenRef
    }
  } else {
    resolvedToken = tokenRef
  }
  const reqHeaders = buildRemoteHeaders(config, headers, resolvedToken)

  const fetchOptions = {
    method,
    headers: reqHeaders,
    signal: AbortSignal.timeout(timeoutMs),
  }

  if (body !== undefined && body !== null && method !== 'GET' && method !== 'HEAD') {
    if (typeof body === 'string') {
      fetchOptions.body = body
      if (!fetchOptions.headers['Content-Type']) {
        fetchOptions.headers['Content-Type'] = 'application/json'
      }
    } else {
      fetchOptions.body = JSON.stringify(body)
      fetchOptions.headers['Content-Type'] = 'application/json'
    }
  }

  try {
    const res = await fetch(url, fetchOptions)
    const contentType = res.headers.get('content-type') || ''
    let parsedBody
    if (contentType.includes('application/json')) {
      parsedBody = await res.json()
    } else {
      parsedBody = await res.text()
    }

    return {
      status: res.status,
      body: parsedBody,
    }
  } catch (err) {
    return {
      status: 503,
      body: {
        error: 'remote-server-unavailable',
        detail: `Failed to reach remote DSH server at ${url}: ${err.message}`,
      },
    }
  }
}

/**
 * Probe remote DSH server connection and kanban board endpoint.
 *
 * @param {object} config
 * @returns {Promise<{ ok: boolean, latencyMs?: number, status?: number, error?: string }>}
 */
export async function testRemoteServer(config, { resolveToken } = {}) {
  const startTime = Date.now()
  const res = await relayRequest({
    config,
    urlPath: '/dsh-kanban/board',
    method: 'GET',
    timeoutMs: 8000,
    resolveToken,
  })

  const latencyMs = Date.now() - startTime

  if (res.status === 200) {
    return {
      ok: true,
      latencyMs,
      status: res.status,
    }
  }

  return {
    ok: false,
    latencyMs,
    status: res.status,
    error: res.body?.detail || res.body?.error || `HTTP ${res.status}`,
  }
}

async function readProxyBody(req, maxBytes) {
  if (req && Buffer.isBuffer(req.body)) return req.body
  if (req && typeof req.body === 'string') return Buffer.from(req.body)
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += buf.length
    if (size > maxBytes) throw Object.assign(new Error('Payload too large'), { status: 413 })
    chunks.push(buf)
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined
}

function writeProxyJson(res, status, value) {
  try {
    if (typeof res.writeHead === 'function') {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    }
    if (typeof res.end === 'function') res.end(JSON.stringify(value))
  } catch (err) { if (err) { /* best-effort */ } /* socket closed */ }
}

export async function proxyRequest(req, res, {
  config,
  resolveSecret,
  fetchImpl = fetch,
  timeoutMs = 15000,
  maxBodyBytes = 256 * 1024,
} = {}) {
  const method = String(req?.method || 'GET').toUpperCase()
  const targetUrl = getRemoteServerUrl(config, req?.url || '/')
  if (!targetUrl) {
    writeProxyJson(res, 400, { error: 'not-configured', detail: 'remoteServerUrl is not configured' })
    return { status: 400 }
  }
  let body
  try {
    body = method === 'GET' || method === 'HEAD' ? undefined : await readProxyBody(req, maxBodyBytes)
  } catch (error) {
    const status = error?.status || 400
    writeProxyJson(res, status, { error: status === 413 ? 'payload-too-large' : 'bad-request' })
    return { status }
  }
  const tokenRef = String(config?.remoteServerToken || '').trim()
  let resolvedToken = ''
  if (typeof resolveSecret === 'function' && tokenRef) {
    try { resolvedToken = (await resolveSecret(tokenRef)) || tokenRef } catch { resolvedToken = tokenRef }
  } else if (tokenRef) {
    resolvedToken = tokenRef
  }
  const headers = buildRemoteHeaders(config, req?.headers || {}, resolvedToken)
  const controller = new AbortController()
  const timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null
  const onClose = () => { try { controller.abort() } catch (err) { if (err) { /* best-effort */ } /* ignore */ } }
  if (typeof res?.on === 'function') res.on('close', onClose)
  try {
    const upstream = await fetchImpl(targetUrl, {
      method,
      headers,
      body: method === 'GET' || method === 'HEAD' ? undefined : body,
      signal: controller.signal,
    })
    const contentType = upstream.headers?.get?.('content-type') || ''
    if (contentType.includes('text/event-stream')) {
      if (typeof res.writeHead === 'function') {
        res.writeHead(upstream.status, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
        })
      }
      const stream = upstream.body
      if (stream && typeof stream.getReader === 'function') {
        const reader = stream.getReader()
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (res.writableEnded || res.destroyed) break
          if (typeof res.write === 'function') res.write(Buffer.from(value))
        }
      } else if (stream) {
        for await (const chunk of stream) {
          if (res.writableEnded || res.destroyed) break
          if (typeof res.write === 'function') res.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        }
      }
      if (typeof res.end === 'function' && !res.writableEnded) res.end()
      return { status: upstream.status }
    }
    const text = await upstream.text()
    const outType = contentType || 'application/json; charset=utf-8'
    if (typeof res.writeHead === 'function') {
      res.writeHead(upstream.status, { 'Content-Type': outType, 'Cache-Control': 'no-store' })
    }
    if (typeof res.end === 'function') res.end(text)
    return { status: upstream.status }
  } catch (error) {
    if (!res.headersSent) {
      writeProxyJson(res, 503, {
        error: 'remote-server-unavailable',
        detail: `Failed to reach remote DSH server at ${targetUrl}: ${error?.message || error}`,
      })
    }
    return { status: 503 }
  } finally {
    if (timer) clearTimeout(timer)
    if (typeof res?.off === 'function') res.off('close', onClose)
  }
}
