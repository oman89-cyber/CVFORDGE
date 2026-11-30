import { isBuiltin } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  // Match Vite's browser entry when exercising Mammoth with a real File.
  if (specifier === 'mammoth') return nextResolve('mammoth/mammoth.browser.min.js', context);
  if (specifier.includes('?url')) {
    return {
      shortCircuit: true,
      url: 'data:text/javascript,export default "";',
    };
  }

  if (specifier.startsWith('.') && !specifier.endsWith('.ts') && !specifier.endsWith('.js') && !specifier.endsWith('.json')) {
    if (context.parentURL) {
      const targetPath = new URL(specifier, context.parentURL);
      const filePath = fileURLToPath(targetPath);
      if (existsSync(filePath + '.ts')) {
        return {
          shortCircuit: true,
          url: pathToFileURL(filePath + '.ts').href,
        };
      }
    }
  }
  return nextResolve(specifier, context);
}
