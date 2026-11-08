/** When false, all style helpers return plain text (see NO_COLOR / TTY policy). */
export function shouldUseColor(
  overrides?: { forcePlain?: boolean },
): boolean {
  if (overrides?.forcePlain) return false;
  if (process.env.NO_COLOR !== undefined && process.env.NO_COLOR !== "") {
    return false;
  }
  const force = process.env.FORCE_COLOR;
  if (force !== undefined && force !== "" && force !== "0") {
    return true;
  }
  return Boolean(process.stdout.isTTY);
}

const reset = "\x1b[0m";

export type Theme = {
  useColor: boolean;
  userLabel: (text: string) => string;
  assistantLabel: (text: string) => string;
  dim: (text: string) => string;
  reset: string;
  userPrompt: () => string;
  /** Dim `label: value` (non-dialogue metadata). */
  labeledLine: (label: string, value: string) => string;
};

export function createTheme(useColor: boolean): Theme {
  const wrap =
    (open: string, close = reset) =>
    (text: string) =>
      useColor ? `${open}${text}${close}` : text;

  const userLabel = wrap("\x1b[1;36m");
  const dim = wrap("\x1b[2m");

  return {
    useColor,
    userLabel,
    assistantLabel: wrap("\x1b[1;35m"),
    dim,
    reset: useColor ? reset : "",
    /** Readline prompt: colored label, plain input on the same line. */
    userPrompt: () => `${userLabel("You:")}${useColor ? reset : ""} `,
    labeledLine(label, value) {
      return dim(`${label}: ${value}`);
    },
  };
}
