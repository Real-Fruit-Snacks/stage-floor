import babelParser from "@babel/eslint-parser";
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  { ignores: ["dist/", "docs/", "src-tauri/", ".vite/"] },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    // Only the two rules that find real bugs here. The plugin's other rules prepare code
    // for React Compiler, which this app does not use.
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error"
    }
  },
  {
    // Babel reads the TypeScript syntax. The compiler already reports unknown and unused names.
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: { presets: ["@babel/preset-typescript"], parserOpts: { plugins: ["jsx"] } }
      }
    },
    rules: { "no-undef": "off", "no-unused-vars": "off" }
  },
  { files: ["{scripts,server,tests}/**/*.mjs"], languageOptions: { globals: globals.node } },
  // These also hold functions that run inside a page.
  { files: ["scripts/installer-art.mjs", "tests/{layout,live,page}.mjs"], languageOptions: { globals: globals.browser } },
  { files: ["public/sw.js"], languageOptions: { globals: { ...globals.serviceworker, revision: "readonly", files: "readonly" } } },
  // Some tests send numbers that are too large on purpose.
  { files: ["tests/**"], rules: { "no-loss-of-precision": "off" } }
];
