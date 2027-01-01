import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/**/*.ts"],
  bundle: false,
  platform: "node",
  format: ["esm"],
  target: "node22",
  outDir: "dist",
  clean: true,
  sourcemap: true,
  // Declarations are emitted by `tsc -p tsconfig.build.json --emitDeclarationOnly`.
  dts: false,
  splitting: false,
  // Keep identifiers unmangled: `js`/`iife` rely on direct `eval` seeing `client`, `ctx`, `message`.
  minify: false,
  skipNodeModulesBundle: true,
  metafile: false,
  treeshake: false,
  esbuildOptions(options) {
    options.charset = "utf8";
    options.keepNames = true;
  },
});
