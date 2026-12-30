import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { type IconPath, monitorIcon, moonIcon, sunIcon } from '@vyoh/ui/icons';
import { ui } from '@vyoh/ui/vite';
import { defineConfig, type Plugin } from 'vite';

const ICONS: Record<string, IconPath> = { monitorIcon, moonIcon, sunIcon };

/** Draws the icons in the page itself, so they are there before any script. */
function icons(): Plugin {
  return {
    name: 'icons',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) =>
        html.replace(/\{\{(\w+)\}\}/g, (_, name: string) => {
          const path = ICONS[name];
          if (!path) throw new Error(`The page asks for ${name}, which is not in ICONS.`);
          return path;
        }),
    },
    // Vite only names the licenses of what a script imports, and these stand in the HTML.
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const file = bundle['licenses.txt'];
        if (file?.type !== 'asset') throw new Error('There is no licenses.txt to add to.');
        const ofPackage = (name: string) =>
          readFileSync(new URL(`../${name}`, import.meta.resolve('@vyoh/ui/icons')), 'utf8');
        const { version } = JSON.parse(ofPackage('package.json')) as { version: string };
        const others = String(file.source).replace(/^The app does not bundle .*\n?/m, '');
        file.source = `${others.trimEnd()}\n\n## @vyoh/ui - ${version}\n\n${ofPackage('LICENSE')}`;
      },
    },
  };
}

/** GitHub Pages sets no headers of ours, so the policy stands in the page itself. */
function policy(): Plugin {
  return {
    name: 'policy',
    // The development server of Vite puts scripts and styles of its own in the page.
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const charset = '<meta charset="utf-8" />';
        const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
          ([, code = '']) => `'sha256-${createHash('sha256').update(code).digest('base64')}'`,
        );
        const rules = [
          "default-src 'none'",
          `script-src 'self' ${inline.join(' ')}`,
          "style-src 'self'",
          "font-src 'self'",
          // The icon of the tab, which the page draws.
          'img-src data:',
          // Pulse, and what the page tries by itself while pulse is silent.
          "connect-src 'self' https://pulse.vyoh.gg https://vyoh.gg https://engram.vyoh.gg",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ');
        const meta = `<meta http-equiv="Content-Security-Policy" content="${rules}" />`;
        if (!html.includes(charset) || inline.length !== 2)
          throw new Error('The page has another head than the policy was written for.');
        // It only holds for what stands below it, so it goes above the script for light and dark.
        return html.replace(charset, '').replace('<head>', `<head>\n    ${charset}\n    ${meta}`);
      },
    },
  };
}

export default defineConfig({
  // Works at the top of a domain and in a folder, as on github.io.
  base: './',
  plugins: [ui({ look: 'src/look.css' }), icons(), policy()],
  // Small enough to be in the page as text, but the policy only lets files through.
  build: { target: ['chrome123', 'firefox128', 'safari17.5'], assetsInlineLimit: 0 },
});
