/** CLI / runtime sandbox selection (US-G12; WSL transport is US-G14). */
export type SandboxMode = "auto" | "none" | "wsl";

export type SandboxBackend = "bwrap" | "landlock";

export type SandboxProbe = {
  backend: SandboxBackend;
  executable: string;
};
