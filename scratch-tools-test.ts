import { tools, toolsByName } from "./src/tools/index.ts";

async function run(name: string, args: Record<string, unknown>) {
  const tool = toolsByName[name];
  console.log(`\n===== ${name} ${JSON.stringify(args)} =====`);
  try {
    const out = await tool.execute(args);
    console.log(out.length > 1200 ? out.slice(0, 1200) + "\n...[cut]" : out);
  } catch (e) {
    console.log("THREW:", e instanceof Error ? e.message : e);
  }
}

console.log("registered:", tools.map((t) => t.name).join(", "));

await run("list", { path: "src", recursive: true, depth: 3 });
await run("find", { name: "*.ts", path: "src" });
await run("find", { name: "src/**/*.ts" });
await run("find", { name: "node_modules", type: "dir" });
await run("search", { pattern: "export const \w+Tool", glob: "*.ts", path: "src" });
await run("search", { pattern: "tool", glob: "*.ts", ignoreCase: true, context: 1, maxResults: 3 });
await run("search", { pattern: "readFile", filesOnly: true, path: "src" });
await run("stat", { paths: ["src/main.ts", "src", "package.json", "nope.txt"] });
await run("head", { path: "package.json", lines: 6 });
await run("tail", { path: "package.json", lines: 4 });
await run("wc", { paths: ["src/**/*.ts"] });
await run("wc", { paths: ["README.md"] });
await run("list", { path: "src/tools", ignore: [], limit: 3 });
