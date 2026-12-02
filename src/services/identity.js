export class IdentityError extends Error {
  constructor(status, code) {
    super(`Identity : ${code} (HTTP ${status}).`);
    this.status = status; this.code = code;
  }
}

export class Identity {
  constructor(baseUrl, fetchImpl = globalThis.fetch.bind(globalThis)) {
    this.baseUrl = baseUrl; this.fetch = fetchImpl;
  }
  async request(path, { method = 'GET', body } = {}) {
    const response = await this.fetch(new URL(path, this.baseUrl), {
      method, credentials: 'include', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(20000),
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    });
    const data = await response.json();
    if (!response.ok) throw new IdentityError(response.status, data?.error?.code ?? 'UNKNOWN_ERROR');
    return data;
  }
  session() { return this.request('/api/session'); }
  logout() { return this.request('/api/logout', { method: 'POST', body: {} }); }
  loginUrl(returnTo, drive = false) {
    const url = new URL(drive ? '/auth/drive/start' : '/auth/google/start', this.baseUrl);
    url.searchParams.set('app', 'note'); url.searchParams.set('return_to', returnTo);
    return url.href;
  }
  async files() {
    const data = await this.request('/api/sync/note/files');
    if (!Array.isArray(data.files) || data.files.some(name => typeof name !== 'string')) throw new Error('Liste Drive invalide.');
    return data.files.filter(name => /^notes-\d{4}-(0[1-9]|1[0-2])\.json$/.test(name));
  }
  async read(name) {
    try { return await this.request(`/api/sync/note/files/${encodeURIComponent(name)}`); }
    catch (error) {
      if (error.status === 404 && error.code === 'SYNC_FILE_NOT_FOUND') return { version: 0, data: { version: 3, notes: [] } };
      throw error;
    }
  }
  write(name, version, records) {
    const body = { version, data: { version: 3, notes: records } };
    if (new TextEncoder().encode(JSON.stringify(body)).length > 1000000) {
      throw new Error(`${name} dépasse la limite Drive. Les notes restent sauvegardées localement ; exportez une sauvegarde.`);
    }
    return this.request(`/api/sync/note/files/${encodeURIComponent(name)}`, { method: 'PUT', body });
  }
}
