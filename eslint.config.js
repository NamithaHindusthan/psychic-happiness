// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  { ignores: ['dist/*', 'android/*', 'node_modules/*', 'supabase/functions/push/index.ts', 'supabase/functions/push/deploy.ts'] },
  { files: ['app.config.js', 'plugins/**'], languageOptions: { globals: { __dirname: 'readonly', module: 'readonly', require: 'readonly' } } },
  {
    files: ['__tests__/**', 'jest.setup.ts'],
    rules: { 'import/first': 'off' },
    languageOptions: { globals: { jest: 'readonly', describe: 'readonly', it: 'readonly', expect: 'readonly', beforeEach: 'readonly' } },
  },
]);
