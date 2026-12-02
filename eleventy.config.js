import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

export default function (config) {
  config.addPassthroughCopy({ 'src/core': 'core', 'src/services': 'services', 'src/ui': 'ui', 'src/pwa': 'pwa',
    'src/styles': 'styles', 'src/assets': 'assets', 'src/manifest.webmanifest': 'manifest.webmanifest' });
  for (const name of ['notes', 'ai-correction', 'highlight']) {
    config.addPassthroughCopy({ [`resources/js/${name}.js`]: `resources/js/${name}.js` });
  }
  config.addPassthroughCopy({ 'node_modules/@nicolabz/design-system/src': 'nicolabz' });
  config.addGlobalData('identityUrl', process.env.NOTE_IDENTITY_URL || 'https://auth.nicolabz.dev');
  config.on('eleventy.after', async () => {
    const root = path.resolve('dist/web');
    const files = [];
    async function walk(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) await walk(file);
        else if (entry.name !== 'sw.js') files.push(file);
      }
    }
    await walk(root);
    files.sort();
    const hash = createHash('sha256');
    for (const file of files) hash.update(await readFile(file));
    const worker = await readFile('src/sw.js', 'utf8');
    hash.update(worker);
    const urls = files.map(file => '/' + path.relative(root, file).split(path.sep).join('/'));
    await writeFile(path.join(root, 'sw.js'), worker.replace('__VERSION__', hash.digest('hex').slice(0, 16))
      .replace('__ASSETS__', JSON.stringify(['/', ...urls])));
  });
  return { dir: { input: 'src', output: 'dist/web' }, templateFormats: ['njk'], htmlTemplateEngine: 'njk' };
}
