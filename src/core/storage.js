import { emptyNotebook } from './notebook.js';

export function openDatabase(factory = globalThis.indexedDB) {
  return new Promise((resolve, reject) => {
    const request = factory.open('note-pwa', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('notebooks');
      request.result.createObjectStore('backups', { keyPath: 'id', autoIncrement: true });
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Fermez les autres fenêtres de Note pour mettre à jour le stockage.'));
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
  });
}

export class NotebookStorage {
  constructor(database) { this.database = database; }

  read(account) {
    return new Promise((resolve, reject) => {
      const request = this.database.transaction('notebooks').objectStore('notebooks').get(account);
      request.onsuccess = () => resolve(request.result ?? emptyNotebook());
      request.onerror = () => reject(request.error);
    });
  }

  // Read-modify-write in one IDB transaction also serializes changes from other tabs.
  update(account, change, backup) {
    return new Promise((resolve, reject) => {
      const transaction = this.database.transaction(['notebooks', 'backups'], 'readwrite');
      const store = transaction.objectStore('notebooks');
      const request = store.get(account);
      let next;
      let failure;
      request.onsuccess = () => {
        try {
          next = change(request.result ?? emptyNotebook());
          store.put(next, account);
          if (backup !== undefined) transaction.objectStore('backups').add({ account, text: backup, createdAt: new Date().toISOString() });
        } catch (error) { failure = error; transaction.abort(); }
      };
      transaction.oncomplete = () => resolve(next);
      transaction.onabort = transaction.onerror = () => reject(failure ?? transaction.error ?? new Error('Sauvegarde locale impossible.'));
    });
  }
}
