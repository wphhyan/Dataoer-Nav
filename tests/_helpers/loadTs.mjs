import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const moduleCache = new Map();

/**
 * Compile a TypeScript module from the repo in memory via esbuild and import it as ESM.
 */
export async function loadTsModule(repoRelativePath) {
    const absPath = path.resolve(REPO_ROOT, repoRelativePath);
    if (!moduleCache.has(absPath)) {
        const promise = (async () => {
            const result = await build({
                entryPoints: [absPath],
                bundle: true,
                write: false,
                format: 'esm',
                platform: 'node',
                target: 'node22',
            });
            const code = result.outputFiles[0].text;
            const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
            return import(dataUrl);
        })();
        moduleCache.set(absPath, promise);
    }
    return moduleCache.get(absPath);
}
