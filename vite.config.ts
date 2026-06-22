import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import dotenv from 'dotenv';

type ChunkBudget = {
  label: string;
  pattern: RegExp;
  maxKiB: number;
};

const CHUNK_BUDGETS: ChunkBudget[] = [
  { label: 'Dashboard shell', pattern: /^assets\/DashboardPage-.*\.js$/, maxKiB: 75 },
  { label: 'Program tab core', pattern: /^assets\/ActivitiesSection-.*\.js$/, maxKiB: 150 },
  {
    label: 'Analytics monthly panel',
    pattern: /^assets\/MonthlyAnalyticsPanel-.*\.js$/,
    maxKiB: 25,
  },
  { label: 'Analytics trend panel', pattern: /^assets\/TrendAnalyticsPanel-.*\.js$/, maxKiB: 20 },
  { label: 'Budget tab core', pattern: /^assets\/BudgetSection-.*\.js$/, maxKiB: 40 },
  { label: 'Shared misc vendor', pattern: /^assets\/vendor-misc-.*\.js$/, maxKiB: 750 },
  { label: 'PDF export vendor', pattern: /^assets\/vendor-jspdf-.*\.js$/, maxKiB: 420 },
  { label: 'DOCX parser vendor', pattern: /^assets\/vendor-mammoth-.*\.js$/, maxKiB: 460 },
  { label: 'Excel parser vendor', pattern: /^assets\/vendor-xlsx-.*\.js$/, maxKiB: 470 },
  { label: 'PDF reader vendor', pattern: /^assets\/vendor-pdfjs-.*\.js$/, maxKiB: 470 },
  { label: 'Rich editor vendor', pattern: /^assets\/vendor-ckeditor-.*\.js$/, maxKiB: 1600 },
];

const formatKiB = (sizeInBytes: number): string => `${(sizeInBytes / 1024).toFixed(2)} KiB`;

const createChunkBudgetPlugin = () => ({
  name: 'chunk-budget-guardrail',
  apply: 'build' as const,
  generateBundle(_options: unknown, bundle: Record<string, { type: string; code?: string }>) {
    const violations: string[] = [];

    for (const [fileName, output] of Object.entries(bundle)) {
      if (output.type !== 'chunk' || typeof output.code !== 'string') {
        continue;
      }

      const sizeInBytes = Buffer.byteLength(output.code, 'utf8');

      for (const budget of CHUNK_BUDGETS) {
        if (!budget.pattern.test(fileName)) {
          continue;
        }

        const maxInBytes = budget.maxKiB * 1024;
        if (sizeInBytes > maxInBytes) {
          violations.push(
            `${budget.label}: ${fileName} is ${formatKiB(sizeInBytes)} (limit ${budget.maxKiB} KiB)`
          );
        }
      }
    }

    if (violations.length > 0) {
      throw new Error(
        [
          '[chunk-budget-guardrail] Chunk size budget exceeded:',
          ...violations.map(item => `- ${item}`),
        ].join('\n')
      );
    }
  },
});

export default defineConfig(({ mode }) => {
  // Use mode-specific env file: .env.development for dev, .env for production
  const envFile = mode === 'development' ? '.env.development' : '.env';

  // Load env vars using dotenv to ensure we get the specific file content
  const envOverrides = {};
  if (envFile) {
    const result = dotenv.config({ path: envFile, quiet: true });
    if (!result.error && result.parsed) {
      Object.assign(envOverrides, result.parsed);
    }
  }

  // Load standard Vite env vars and merge with overrides
  // envOverrides takes precedence to ensure the correct env file is used
  const viteEnv = loadEnv(mode, process.cwd(), '');
  const env = { ...viteEnv, ...envOverrides };

  const matchPackages = (id: string, packages: string[]) =>
    packages.some(pkg => id.includes(`/node_modules/${pkg}/`));

  return {
    define: {
      'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      // JWT_SECRET removed for security
    },
    plugins: [tailwindcss(), react(), createChunkBudgetPlugin()],
    server: {
      port: Number(env.FRONTEND_PORT || 5173),
      host: true,
      allowedHosts: true,
      proxy: {
        // Auth Server
        '/api/auth': {
          target: `http://localhost:${env.AUTH_SERVER_PORT || 3002}`,
          changeOrigin: true,
          cookieDomainRewrite: '',
          cookiePathRewrite: {
            '*': '/',
          },
        },
        // Match PK sub-routes under units to go to Data Server (Specific first)
        '^/api/units/.*/pks': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '^/api/units/.*/pk-sasaran': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },

        '/api/units': {
          target: `http://localhost:${env.AUTH_SERVER_PORT || 3002}`,
          changeOrigin: true,
          cookieDomainRewrite: '',
          cookiePathRewrite: {
            '*': '/',
          },
        },

        // Activity Upload Server (Specific routes first)
        '/api/activities/attachments': {
          target: `http://localhost:${env.ACTIVITY_SERVER_PORT || 3001}`,
          changeOrigin: true,
        },
        // Match routes containing 'attachment' for upload server
        '^/api/activities/.*/attachment.*': {
          target: `http://localhost:${env.ACTIVITY_SERVER_PORT || 3001}`,
          changeOrigin: true,
        },
        '/activity-uploads': {
          target: `http://localhost:${env.ACTIVITY_SERVER_PORT || 3001}`,
          changeOrigin: true,
        },

        // Data Server (General activities and other data)
        '/api/activities': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/rkb-lkkb': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/document-snapshots': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/articles': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/processed-results': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/available-years': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/settings': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/master-options': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/admin': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/ai': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/pks': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/pk-sasaran': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/api/user': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
        '/article-uploads': {
          target: `http://localhost:${env.DATA_SERVER_PORT || 3004}`,
          changeOrigin: true,
        },
      },
    },
    build: {
      chunkSizeWarningLimit: 2000,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('vite/preload-helper')) {
              return 'vendor-preload';
            }

            if (id.includes('commonjsHelpers')) {
              return 'vendor-commonjs';
            }

            if (!id.includes('node_modules')) {
              return undefined;
            }

            if (
              matchPackages(id, [
                'react',
                'react-dom',
                'react-router',
                'react-router-dom',
                'scheduler',
              ])
            ) {
              return 'vendor-react';
            }

            if (
              matchPackages(id, [
                'chart.js',
                'react-chartjs-2',
                'chartjs-plugin-datalabels',
                'chartjs-adapter-date-fns',
                '@kurkle/color',
              ])
            ) {
              return 'vendor-charts';
            }

            if (matchPackages(id, ['jspdf', 'jspdf-autotable'])) {
              return 'vendor-jspdf';
            }

            if (matchPackages(id, ['html2canvas'])) {
              return 'vendor-html2canvas';
            }

            if (matchPackages(id, ['pdfjs-dist'])) {
              return 'vendor-pdfjs';
            }

            if (matchPackages(id, ['xlsx'])) {
              return 'vendor-xlsx';
            }

            if (
              matchPackages(id, [
                'ckeditor5',
                '@ckeditor/ckeditor5-react',
                '@ckeditor/ckeditor5-integrations-common',
              ]) ||
              id.includes('/node_modules/@ckeditor/')
            ) {
              return 'vendor-ckeditor';
            }

            if (
              matchPackages(id, [
                'canvg',
                'rgbcolor',
                'stackblur-canvas',
                'svg-pathdata',
                'fast-png',
                'iobuffer',
                '@ungap/structured-clone',
                'base64-js',
              ])
            ) {
              return 'vendor-canvg';
            }

            if (matchPackages(id, ['dompurify'])) {
              return 'vendor-dompurify';
            }

            if (matchPackages(id, ['core-js', '@babel/runtime'])) {
              return 'vendor-polyfills';
            }

            if (matchPackages(id, ['pako', 'fflate'])) {
              return 'vendor-compression';
            }

            if (matchPackages(id, ['jszip'])) {
              return 'vendor-jszip';
            }

            if (
              matchPackages(id, [
                'mammoth',
                '@xmldom/xmldom',
                'xmlbuilder',
                'dingbat-to-unicode',
                'bluebird',
                'underscore',
                'lop',
                'option',
                'regenerator-runtime',
              ])
            ) {
              return 'vendor-mammoth';
            }

            if (matchPackages(id, ['tesseract.js'])) {
              return 'vendor-tesseract';
            }

            if (
              matchPackages(id, [
                'react-markdown',
                'remark-gfm',
                'unified',
                'remark-parse',
                'remark-rehype',
                'vfile-message',
                'markdown-table',
                'ccount',
                'longest-streak',
                'trim-lines',
                'decode-named-character-reference',
                'html-url-attributes',
                'devlop',
                'unist-util-visit',
                'unist-util-visit-parents',
                'unist-util-is',
                'unist-util-position',
                'unist-util-stringify-position',
              ]) ||
              id.includes('/node_modules/micromark') ||
              id.includes('/node_modules/mdast-util-') ||
              id.includes('/node_modules/hast-util-') ||
              id.includes('/node_modules/vfile/') ||
              id.includes('/node_modules/property-information/') ||
              id.includes('/node_modules/space-separated-tokens/') ||
              id.includes('/node_modules/comma-separated-tokens/')
            ) {
              return 'vendor-markdown';
            }

            if (matchPackages(id, ['@google/genai'])) {
              return 'vendor-ai';
            }

            return 'vendor-misc';
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
  };
});
