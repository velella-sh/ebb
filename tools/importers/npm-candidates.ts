/**
 * npm packages the `npm-deprecated` importer checks. npm exposes a deprecation flag per package but no
 * list of deprecated packages, so a maintainer or contributor adds the packages worth watching here.
 *
 * Add the exact name as it appears in a `package.json` dependency (case matters for old packages).
 * Packages that are not deprecated at their latest version produce no rule, so the importer lists them
 * in its notes and they can be removed. Keep the list sorted.
 */
export const NPM_CANDIDATES: readonly string[] = [
  "@hapi/joi",
  "@nuxt/types",
  "@nuxt/typescript-build",
  "@types/diff",
  "@types/dotenv",
  "@types/emoji-regex",
  "@types/form-data",
  "@types/glob",
  "@types/koa-helmet",
  "@types/koa-useragent",
  "@types/pako",
  "@types/react-virtualized-auto-sizer",
  "@types/react-window",
  "@types/refractor",
  "@types/sanitize-filename",
  "@types/sequelize",
  "@types/socket.io-client",
  "babel-eslint",
  "babel-preset-es2015",
  "boom",
  "cryptiles",
  "crypto-js",
  "eslint-plugin-nuxt",
  "gulp-util",
  "har-validator",
  "i18next-parser",
  "inflight",
  "istanbul",
  "jade",
  "karma-phantomjs-launcher",
  "koa-router",
  "left-pad",
  "natives",
  "node-pre-gyp",
  "node-sass",
  "nomnom",
  "popper.js",
  "protractor",
  "querystring",
  "react-beautiful-dnd",
  "request",
  "request-promise",
  "request-promise-native",
  "rollup-plugin-babel",
  "rollup-plugin-terser",
  "sntp",
  "socket.io-redis",
  "tslint",
  "uglify-es",
  "vue2-script-setup-transform",
];

export function runtimeDependencyNames(manifest: {
  dependencies?: Record<string, unknown>;
  optionalDependencies?: Record<string, unknown>;
}): string[] {
  return [
    ...new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.optionalDependencies ?? {})]),
  ]
    .map((name) => name.toLowerCase())
    .sort();
}
