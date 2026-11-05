/** Filesystem operations are isolated so the app can run in Neutralino or a browser. */
export class FileStorage {
  constructor() {
    this.native = typeof window.Neutralino !== 'undefined' && typeof window.NL_APPID === 'string';
    this.path = null;
    this.browserHandle = null;
  }

  async initialize() {
    if (!this.native) return;
    window.Neutralino.init();
  }

  async open() {
    if (this.native) {
      const paths = await window.Neutralino.os.showOpenDialog('Ouvrir un carnet JSON', {
        filters: [{ name: 'JSON', extensions: ['json'] }]
      });
      if (!paths?.length) return null;
      const path = paths[0];
      const text = await window.Neutralino.filesystem.readFile(path);
      return { text, path, browserHandle: null, name: this.basename(path) };
    }
    const input = document.getElementById('browser-open');
    return new Promise(resolve => {
      input.value = '';
      const onChange = async () => {
        input.removeEventListener('change', onChange);
        const file = input.files?.[0];
        if (!file) return resolve(null);
        try { resolve({ text: await file.text(), path: null, browserHandle: null, name: file.name }); }
        catch (error) { resolve({ error }); }
      };
      input.addEventListener('change', onChange, { once: true });
      input.click();
    });
  }

  async save(text, { saveAs = false } = {}) {
    if (this.native) {
      let target = saveAs ? null : this.path;
      if (!target) {
        target = await window.Neutralino.os.showSaveDialog('Enregistrer le carnet', {
          defaultPath: this.path ?? 'notes.json',
          filters: [{ name: 'JSON', extensions: ['json'] }]
        });
      }
      if (!target) return null;
      if (!/\.json$/i.test(target)) target += '.json';
      await window.Neutralino.filesystem.writeFile(target, text);
      return { path: target, browserHandle: null, name: this.basename(target) };
    }
    if (!saveAs && this.browserHandle) {
      const writable = await this.browserHandle.createWritable();
      try { await writable.write(text); await writable.close(); }
      catch (error) { await writable.abort().catch(() => {}); throw error; }
      return { path: null, browserHandle: this.browserHandle, name: this.browserHandle.name };
    }
    if ('showSaveFilePicker' in window) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: 'notes.json',
          types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }]
        });
        const writable = await handle.createWritable();
        try { await writable.write(text); await writable.close(); }
        catch (error) { await writable.abort().catch(() => {}); throw error; }
        return { path: null, browserHandle: handle, name: handle.name };
      } catch (error) { if (error.name === 'AbortError') return null; throw error; }
    }
    // Browser fallback: exports a new download; writing to an existing file is unavailable.
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = 'notes.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return { path: null, browserHandle: null, name: 'notes.json' };
  }

  commit(info) {
    this.path = info.path;
    this.browserHandle = info.browserHandle;
  }

  basename(path) { return path.split(/[\\/]/).pop(); }
}
