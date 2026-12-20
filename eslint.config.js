// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['.expo/*', 'dist/*'],
  },
  {
    // The backend is plain Node.js (CommonJS), not app code.
    files: ['prototype/backend/**/*.js'],
    languageOptions: {
      globals: require('globals').node,
      sourceType: 'commonjs',
    },
  },
]);
