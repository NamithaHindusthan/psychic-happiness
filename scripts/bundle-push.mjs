/**
 * The Supabase dashboard editor takes one file, so the Edge Function is deployed from a
 * single bundled file. Source of truth: supabase/functions/push/{fcm.ts,index.ts}.
 * Run: node scripts/bundle-push.mjs   (a test checks the bundle is up to date)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'functions', 'push');

export function bundle() {
  const fcm = readFileSync(join(dir, 'fcm.ts'), 'utf8').replace(/^export /gm, '');
  const index = readFileSync(join(dir, 'index.ts'), 'utf8').replace(/import \{[^}]*\} from '\.\/fcm\.ts';\n/, '');
  // Keep the supabase-js import first, then the helpers, then the handler.
  const m = index.match(/^(\/\/[^\n]*\n)+/);
  const head = m ? m[0] : '';
  const rest = index.slice(head.length);
  const imp = rest.match(/import \{ createClient \} from '[^']+';\n/)[0];
  return `${head}// (Single-file build of fcm.ts + index.ts. Do not edit; run scripts/bundle-push.mjs.)\n${imp}\n${fcm}\n${rest.replace(imp, '')}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = bundle();
  const file = join(dir, 'deploy.ts');
  if (process.argv.includes('--check')) {
    let current = '';
    try {
      current = readFileSync(file, 'utf8');
    } catch {}
    if (current !== out) {
      console.error('supabase/functions/push/deploy.ts is out of date. Run: node scripts/bundle-push.mjs');
      process.exit(1);
    }
    const ts = (await import('typescript')).default;
    const result = ts.transpileModule(out, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022 } });
    if (result.diagnostics?.length) {
      console.error(result.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
      process.exit(1);
    }
    console.log('push function bundle is up to date and valid');
  } else {
    writeFileSync(file, out);
    console.log('wrote supabase/functions/push/deploy.ts');
  }
}
