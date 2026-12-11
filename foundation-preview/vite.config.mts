import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import { loadEnv } from 'vite';
import { resolveBuildId } from './src/build-id.ts';

const projectRoot = import.meta.dirname;
const legacyStyles = path.resolve(projectRoot, '..', 'tend.css');

function legacyStylesPlugin(isPagesBuild: boolean): Plugin {
  return {
    name: 'serve-tend-reference-styles',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
        if (pathname !== '/tend.css') return next();
        response.setHeader('Content-Type', 'text/css; charset=utf-8');
        response.end(readFileSync(legacyStyles));
      });
    },
    generateBundle() {
      if (isPagesBuild) {
        this.emitFile({
          type: 'asset',
          fileName: 'classic/tend.css',
          source: readFileSync(legacyStyles)
        });
      } else {
        this.emitFile({
          type: 'asset',
          fileName: 'tend.css',
          source: readFileSync(legacyStyles)
        });
      }
    }
  };
}

function cloudflarePreviewPlugin(includeSupabaseClient: boolean): Plugin {
  return {
    name: 'cloudflare-preview-document',
    transformIndexHtml(html) {
      if (!includeSupabaseClient) return html;
      return html.replace(
        '</head>',
        '    <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0"></script>\n  </head>'
      );
    }
  };
}

function buildMetadataPlugin(buildId: string): Plugin {
  return {
    name: 'tend-build-metadata',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'build-info.json',
        source: JSON.stringify({ revision: buildId }) + '\n'
      });
    }
  };
}

function legacyShellPlugin(): Plugin {
  return {
    name: 'package-production-and-classic-shells',
    generateBundle(_outputOptions, bundle) {
      const legacyHtml = readFileSync(path.resolve(projectRoot, '..', 'index.html'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'classic/index.html',
        source: legacyHtml
      });

      for (const [, reference] of legacyHtml.matchAll(/(?:src|href)="([^"]+)"/g)) {
        const [referencePath] = reference!.split(/[?#]/, 1);
        if (!referencePath || referencePath.startsWith('/') || /^[a-z][a-z\d+.-]*:/i.test(referencePath)) continue;
        const classicAssetPath = `classic/${referencePath}`;
        if (referencePath === 'tend.css' || referencePath === 'tend-scoring.js' || bundle[classicAssetPath]) continue;
        const sourcePath = path.resolve(projectRoot, '..', referencePath);
        if (!existsSync(sourcePath)) throw new Error(`Legacy shell asset is missing: ${referencePath}`);
        const source = readFileSync(sourcePath);
        const publicAssetPath = path.resolve(projectRoot, 'public', referencePath);
        if (!existsSync(publicAssetPath) && !bundle[referencePath]) {
          this.emitFile({
            type: 'asset',
            fileName: referencePath,
            source
          });
        }
        this.emitFile({
          type: 'asset',
          fileName: classicAssetPath,
          source
        });
      }
    }
  };
}

export default defineConfig(({ mode }) => {
  const isPagesBuild = mode === 'pages';
  const buildId = resolveBuildId(
    process.env,
    () => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: projectRoot, encoding: 'utf8' }),
    mode
  );
  const env = loadEnv(mode, projectRoot, 'VITE_');
  const hasPublicAuthConfig = Boolean(
    env.VITE_TEND_SUPABASE_URL?.trim()
    && env.VITE_TEND_SUPABASE_PUBLISHABLE_KEY?.trim()
  );
  const includeSupabaseClient = isPagesBuild
    && env.VITE_PREVIEW_ACCESS_READY === 'true'
    && hasPublicAuthConfig;

  return {
    base: '/',
    define: {
      __TEND_BUILD_ID__: JSON.stringify(buildId)
    },
    plugins: [
      react(),
      buildMetadataPlugin(buildId),
      legacyStylesPlugin(isPagesBuild),
      ...(isPagesBuild
        ? [cloudflarePreviewPlugin(includeSupabaseClient), legacyShellPlugin()]
        : [])
    ],
    server: {
      fs: {
        allow: [path.resolve(projectRoot, '..')]
      },
      proxy: {
        '/api/calendar': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: false
        },
        '/__test': {
          target: 'http://127.0.0.1:8787',
          changeOrigin: false
        }
      }
    },
    build: {
      outDir: path.resolve(projectRoot, 'dist'),
      rollupOptions: {
        input: isPagesBuild
          ? {
              index: path.resolve(projectRoot, 'index.html'),
              'app-preview': path.resolve(projectRoot, 'app-preview.html')
            }
          : {
              app: path.resolve(projectRoot, 'app-preview.html'),
              catalogue: path.resolve(projectRoot, 'preview.html'),
              comparison: path.resolve(projectRoot, 'comparison.html'),
              legacyReference: path.resolve(projectRoot, 'legacy-reference.html')
            }
      }
    },
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.component.test.tsx', 'tests/**/*.domain.test.ts'],
      setupFiles: [path.resolve(projectRoot, 'tests/setup.ts')],
      restoreMocks: true
    }
  };
});
