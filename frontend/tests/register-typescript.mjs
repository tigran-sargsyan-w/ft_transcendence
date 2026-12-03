import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

registerHooks({
  load(url, context, nextLoad) {
    if (!url.startsWith("file:") || !url.endsWith(".ts")) {
      return nextLoad(url, context);
    }

    const fileName = fileURLToPath(url);
    const { outputText } = ts.transpileModule(
      readFileSync(fileName, "utf8"),
      {
        fileName,
        compilerOptions: {
          target: ts.ScriptTarget.ES2023,
          module: ts.ModuleKind.ESNext,
          verbatimModuleSyntax: true,
        },
      },
    );

    return {
      format: "module",
      source: outputText,
      shortCircuit: true,
    };
  },
});
