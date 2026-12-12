import { createRequire } from 'node:module';
import { dirname } from 'node:path';

/** Errors that mean the file cannot run: syntax, a name declared twice, a name used before or without a declaration. */
const FATAL = new Set([2451, 2448, 2454, 2300, 2393]);

/**
 * Compile a written replay spec with the project's TypeScript (or watchingeye's own) and return what stops it
 * from running. Missing modules and types are not counted: only the file itself. [] when TypeScript is absent.
 */
export async function checkSpec(file: string): Promise<string[]> {
  type TS = typeof import('typescript');
  let ts: TS | undefined;
  for (const from of [`${process.cwd()}/`, `${dirname(file)}/`, import.meta.url]) {
    try { ts = createRequire(from)('typescript') as TS; break; } catch { /* next */ }
  }
  if (!ts) return [];
  const program = ts.createProgram([file], { noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, skipLibCheck: true, noResolve: true, allowJs: false, types: [] });
  const sf = program.getSourceFile(file);
  if (!sf) return [];
  const diags = [...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf).filter((d) => FATAL.has(d.code))];
  return diags.map((d) => {
    const pos = d.start !== undefined ? sf.getLineAndCharacterOfPosition(d.start) : undefined;
    return `${pos ? `line ${pos.line + 1}: ` : ''}${ts!.flattenDiagnosticMessageText(d.messageText, ' ')}`;
  });
}
