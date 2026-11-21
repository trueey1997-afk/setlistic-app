import { defineConfig } from 'eslint/config'
import tseslint from '@electron-toolkit/eslint-config-ts'
import eslintConfigPrettier from '@electron-toolkit/eslint-config-prettier'
import eslintPluginReact from 'eslint-plugin-react'
import eslintPluginReactHooks from 'eslint-plugin-react-hooks'
import eslintPluginReactRefresh from 'eslint-plugin-react-refresh'

// ── Module boundaries (see CLAUDE.md "Architecture") ──
// Later blocks replace `no-restricted-imports` for the files they match, so each block
// lists every restriction that applies to its folder.

const restrict = (patterns, paths = []) => ({
  'no-restricted-imports': ['error', { paths, patterns }]
})

const deepFeatureImport = {
  group: ['@renderer/features/*/**'],
  message: 'Import a feature through its public API: @renderer/features/<name> (index.ts).'
}
const anyFeatureImport = {
  group: ['@renderer/features', '@renderer/features/**', '**/features/**'],
  message: 'Shared renderer code must not depend on features.'
}
const leaveFeature = {
  group: ['../*'],
  message: 'Use ./ inside a feature and @renderer/... for anything outside it.'
}
const uiImports = {
  group: [
    '@chakra-ui/*',
    'lucide-react',
    'react-dom/*',
    '@renderer/components/*',
    '@renderer/hooks/*',
    '@renderer/theme',
    '@renderer/theme/*'
  ],
  message: 'audio/ is pure Web Audio / TypeScript logic with no UI dependencies.'
}
const nodeImports = {
  group: ['node:*', 'fs', 'fs/*', 'path', 'child_process', 'better-sqlite3', '@renderer/*'],
  message: 'shared/ runs in every process: no Node, Electron, React or renderer imports.'
}
const ioInIpc = {
  group: [
    'fs',
    'fs/*',
    'node:fs',
    'node:fs/*',
    'child_process',
    'node:child_process',
    'better-sqlite3'
  ],
  message: 'IPC handlers stay thin: file/process work goes in services/, SQL in db/.'
}

const boundaries = [
  { files: ['src/renderer/src/**/*.{ts,tsx}'], rules: restrict([deepFeatureImport]) },
  {
    files: ['src/renderer/src/features/**/*.{ts,tsx}'],
    rules: restrict([deepFeatureImport, leaveFeature])
  },
  {
    files: [
      'src/renderer/src/components/**/*.{ts,tsx}',
      'src/renderer/src/hooks/**/*.{ts,tsx}',
      'src/renderer/src/theme/**/*.{ts,tsx}'
    ],
    rules: restrict([anyFeatureImport])
  },
  {
    files: ['src/renderer/src/audio/**/*.ts'],
    rules: restrict(
      [anyFeatureImport, uiImports],
      [
        { name: 'react', message: uiImports.message },
        { name: 'react-dom', message: uiImports.message }
      ]
    )
  },
  {
    files: ['src/shared/**/*.ts'],
    rules: restrict(
      [nodeImports],
      [
        { name: 'electron', message: nodeImports.message },
        { name: 'react', message: nodeImports.message }
      ]
    )
  },
  { files: ['src/main/ipc/**/*.ts'], rules: restrict([ioInIpc]) }
]

export default defineConfig(
  { ignores: ['**/node_modules', '**/dist', '**/out'] },
  tseslint.configs.recommended,
  eslintPluginReact.configs.flat.recommended,
  eslintPluginReact.configs.flat['jsx-runtime'],
  {
    settings: {
      react: {
        version: 'detect'
      }
    }
  },
  {
    files: ['**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': eslintPluginReactHooks,
      'react-refresh': eslintPluginReactRefresh
    },
    rules: {
      ...eslintPluginReactHooks.configs.recommended.rules,
      ...eslintPluginReactRefresh.configs.vite.rules
    }
  },
  ...boundaries,
  eslintConfigPrettier
)
