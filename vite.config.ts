import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build as viteBuild, defineConfig, type Plugin } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function buildStandaloneEntriesPlugin(): Plugin {
  let isBuildingStandalone = false;

  return {
    name: "bugcontext-build-standalone-entries",
    async closeBundle() {
      if (isBuildingStandalone) {
        return;
      }
      isBuildingStandalone = true;
      try {
        await viteBuild({
          configFile: false,
          define: { "process.env.NODE_ENV": JSON.stringify("production") },
          resolve: {
            alias: {
              "@": path.resolve(__dirname, "src"),
            },
          },
          build: {
            outDir: path.resolve(__dirname, "dist"),
            emptyOutDir: false,
            copyPublicDir: false,
            minify: "esbuild",
            target: "chrome116",
            rollupOptions: {
              input: path.resolve(__dirname, "src/background/index.ts"),
              output: {
                format: "es",
                entryFileNames: "background.js",
                inlineDynamicImports: true,
              },
            },
          },
        });

        const entries = [
          {
            name: "BugContextMainHook",
            entry: path.resolve(__dirname, "src/capture/main-world/index.ts"),
            fileName: "capture-main.js",
          },
          {
            name: "BugContextIsolated",
            entry: path.resolve(__dirname, "src/capture/isolated/index.ts"),
            fileName: "capture-isolated.js",
          },
        ] as const;

        for (const item of entries) {
          await viteBuild({
            configFile: false,
            define: { "process.env.NODE_ENV": JSON.stringify("production") },
            resolve: {
              alias: {
                "@": path.resolve(__dirname, "src"),
              },
            },
            build: {
              outDir: path.resolve(__dirname, "dist"),
              emptyOutDir: false,
              copyPublicDir: false,
              minify: "esbuild",
              target: "chrome116",
              lib: {
                entry: item.entry,
                name: item.name,
                formats: ["iife"],
                fileName: () => item.fileName,
              },
              rollupOptions: {
                output: {
                  inlineDynamicImports: true,
                },
              },
            },
          });
        }
      } finally {
        isBuildingStandalone = false;
      }
    },
  };
}

export default defineConfig(({ command }) => {
  if (command === "build") {
    process.env.NODE_ENV = "production";
  }

  return {
    plugins: [react(), buildStandaloneEntriesPlugin()],
    ...(command === "build"
      ? { define: { "process.env.NODE_ENV": JSON.stringify("production") } }
      : {}),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "src"),
      },
    },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      target: "chrome116",
      minify: "esbuild",
      rollupOptions: {
        input: {
          sidepanel: path.resolve(__dirname, "sidepanel.html"),
        },
        output: {
          entryFileNames: "assets/[name]-[hash].js",
          chunkFileNames: "assets/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash][extname]",
          manualChunks(id) {
            if (id.includes("node_modules/fflate")) {
              return "fflate";
            }
            return undefined;
          },
        },
      },
    },
  };
});
