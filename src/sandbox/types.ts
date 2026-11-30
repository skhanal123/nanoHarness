/** CLI / runtime sandbox selection (; WSL transport is ). */
export type SandboxMode = "auto" | "none" | "wsl";

export type SandboxBackend = "bwrap" | "landlock";

export type SandboxProbe = {
  backend: SandboxBackend;
  executable: string;
};
