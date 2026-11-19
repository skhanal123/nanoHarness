/**
 * Ensure MCP stdio children are torn down on abrupt process exit (US-I11).
 */
export function attachMcpExitHooks(
  shutdown: () => void | Promise<void>,
): () => void {
  let handling = false;

  const onSignal = (signal: NodeJS.Signals) => {
    if (handling) return;
    handling = true;
    const code = signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : 1;
    void Promise.resolve(shutdown()).finally(() => {
      process.exit(code);
    });
  };

  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  return () => {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  };
}