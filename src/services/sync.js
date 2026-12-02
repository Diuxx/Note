import { monthlyFiles, dirtyFiles, recordsForFile, recordsEqual, fileOf, validateRemote, mergeRecords } from '../core/notebook.js';

class AccountError extends Error {}

export function withSyncLock(work) {
  return globalThis.navigator?.locks ? navigator.locks.request('note-sync', work) : work();
}

function readDocument(response, name) {
  if (!Number.isSafeInteger(response.version) || response.version < 0) throw new Error('Version Drive invalide.');
  return { version: response.version, records: validateRemote(response.data, name) };
}

function isAccountFailure(error) {
  return error instanceof AccountError || error.status === 401 ||
    ['ORIGIN_FORBIDDEN', 'DRIVE_NOT_CONNECTED', 'DRIVE_RECONNECT_REQUIRED', 'DRIVE_ACCESS_DENIED'].includes(error.code);
}

function fileError(name, error) {
  const description = error.status === 413
    ? 'limite de taille Drive dépassée ; données conservées sur cet appareil. Exportez une sauvegarde et réduisez le contenu de ce mois.'
    : error.message;
  return new Error(`${name} : ${description}`, { cause: error });
}

export class SyncService {
  constructor(storage, identity, onStatus = () => {}) {
    this.storage = storage;
    this.identity = identity;
    this.onStatus = onStatus;
    this.running = null;
    this.runningAccount = null;
  }

  async verifyAccount(account) {
    let session;
    try { session = await this.identity.session(); }
    catch (error) { throw new AccountError('Impossible de vérifier la session Identity.', { cause: error }); }
    if (!session.authenticated || `google:${session.user?.id}` !== account) {
      throw new AccountError('Session modifiée ou expirée. Reconnectez le compte ; les notes locales sont conservées.');
    }
    if (!session.driveConnected) throw new AccountError('Autorisez Google Drive dans les paramètres.');
  }

  // With the current Identity contract this detects changes around a request,
  // but cannot make the remote write atomic with the cookie-based session check.
  async checkedRequest(account, request) {
    await this.verifyAccount(account);
    const response = await request();
    await this.verifyAccount(account);
    return response;
  }

  run(account, { dirtyOnly = false } = {}) {
    if (account === 'anonymous') return Promise.resolve();
    if (this.running) {
      if (this.runningAccount !== account) return Promise.reject(new AccountError('Un autre carnet est en cours de synchronisation.'));
      return this.running;
    }
    this.runningAccount = account;
    const work = () => this.synchronize(account, dirtyOnly);
    this.running = withSyncLock(work)
      .finally(() => { this.running = null; this.runningAccount = null; });
    return this.running;
  }

  async synchronize(account, dirtyOnly) {
    this.onStatus('Synchronisation…');
    try {
      const local = await this.storage.read(account);
      const files = dirtyOnly
        ? dirtyFiles(local)
        : new Set([...monthlyFiles(local.records), ...await this.checkedRequest(account, () => this.identity.files())]);
      if (dirtyOnly && !files.length) await this.verifyAccount(account);
      const failures = [];
      for (const name of files) {
        try {
          await this.syncFile(account, name);
        } catch (error) {
          if (isAccountFailure(error)) throw error;
          failures.push(fileError(name, error));
        }
      }
      if (failures.length) {
        throw new AggregateError(failures, failures.map(error => error.message).join(' · '));
      }
      this.onStatus('Synchronisé');
    } catch (error) {
      this.onStatus(error.message, true);
      throw error;
    }
  }

  async syncFile(account, name) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = readDocument(await this.checkedRequest(account, () => this.identity.read(name)), name);
      const snapshot = await this.storage.read(account);
      const local = recordsForFile(snapshot.records, name);
      const merged = mergeRecords(snapshot.bases[name]?.records ?? [], local, remote.records);
      // Save both variants before attempting any network write, including a failed/ambiguous one.
      await this.storage.update(account, current => ({ ...current,
        records: [...current.records.filter(note => fileOf(note) !== name),
          ...mergeRecords(local, recordsForFile(current.records, name), merged)] }));
      let acknowledged = remote;
      if (!recordsEqual(merged, remote.records)) {
        try {
          acknowledged = readDocument(await this.checkedRequest(account, () => this.identity.write(name, remote.version, merged)), name);
        } catch (error) {
          if (error.status === 409 && error.code === 'SYNC_CONFLICT') continue;
          throw error;
        }
      }
      await this.storage.update(account, current => ({ ...current,
        records: [...current.records.filter(note => fileOf(note) !== name),
          ...mergeRecords(merged, recordsForFile(current.records, name), acknowledged.records)],
        bases: { ...current.bases, [name]: acknowledged }
      }));
      return;
    }
    throw new Error('Conflits simultanés : les variantes sont conservées. Réessayez la synchronisation.');
  }
}
