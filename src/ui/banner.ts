import { createTheme } from "./theme.ts";

/** ASCII wordmark (figlet "slant" for `nanoHarness`). */
const NANO_HARNESS_LOGO = [
  "                            __  __                               ",
  "   ____  ____ _____  ____  / / / /___ __________  ___  __________",
  "  / __ \\/ __ `/ __ \\/ __ \\/ /_/ / __ `/ ___/ __ \\/ _ \\/ ___/ ___/",
  " / / / / /_/ / / / / /_/ / __  / /_/ / /  / / / /  __(__  |__  ) ",
  "/_/ /_/\\__,_/_/ /_/\\____/_/ /_/\\__,_/_/  /_/ /_/\\___/____/____/ ",
].join("\n");

export type ReplStartupBannerOpts = {
  version: string;
  provider: string;
  model: string;
  useColor?: boolean;
};

export function printReplStartupBanner(opts: ReplStartupBannerOpts): void {
  const theme = createTheme(Boolean(opts.useColor));
  for (const line of NANO_HARNESS_LOGO.split("\n")) {
    console.log(theme.dim(line));
  }
  console.log(
    theme.dim(
      `nanoHarness interactive - ${opts.version} (${opts.provider}, ${opts.model}). /help for commands, /exit or Ctrl+D to quit.`,
    ),
  );
  console.log("");
}