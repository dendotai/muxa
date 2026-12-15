/** One option of muxa's command line, as `muxa --help` prints it */
export interface MuxaOption {
  long: `--${string}`;
  short?: `-${string}`;
  /** The values that follow the option, as `--help` names them */
  argument?: string;
  description: string;
  /** The `--help` section that lists it; `of-process` options act on the process before them */
  group: "adds-process" | "of-process" | "other";
}

// The rows keep their literal names for `OptionName`; `OPTIONS` exports them as `MuxaOption`, so a
// reworded description changes no exported type
const OPTION_ROWS = [
  {
    long: "--command",
    short: "-c",
    argument: "<command> [name]",
    description: "Run arbitrary command",
    group: "adds-process",
  },
  {
    long: "--script",
    short: "-s",
    argument: "<package> <script> [name]",
    description: "Run package.json script in workspace",
    group: "adds-process",
  },
  {
    long: "--workspace",
    short: "-w",
    argument: "<package> <command> [name]",
    description: "Run command in workspace directory",
    group: "adds-process",
  },
  {
    long: "--docker-compose",
    short: "-d",
    argument: "<service> [name]",
    description: "Run a service of the directory's Docker Compose file, and the services it needs",
    group: "adds-process",
  },
  {
    long: "--image",
    short: "-i",
    argument: "[KEY=value ...] <image> [name]",
    description: "Run a Docker image, with its ports on 127.0.0.1 and its data kept between runs",
    group: "adds-process",
  },
  {
    long: "--kill-others",
    short: "-k",
    description: "When one process exits, stop every process and exit with its code",
    group: "adds-process",
  },
  {
    long: "--dep",
    argument: "<tab name>",
    description: "Start after that process is ready; it starts too. Give it once per process",
    group: "of-process",
  },
  {
    long: "--ready",
    argument: "<check>",
    description:
      "When this process is ready: tcp:<port>, http://<url>, log:<text>, cmd:<command>, or file:<path>. With none, once it starts",
    group: "of-process",
  },
  {
    long: "--follow",
    short: "-f",
    description: "With logs: print new output until Ctrl-C",
    group: "other",
  },
  {
    long: "--dry-run",
    description:
      "Show what the command would start, and start nothing; with migrate: list the scripts and change nothing",
    group: "other",
  },
  {
    long: "--yes",
    short: "-y",
    description: "With clean: delete with no question; with migrate: replace with no question",
    group: "other",
  },
  { long: "--help", short: "-h", description: "Show help", group: "other" },
  { long: "--version", short: "-V", description: "Show version", group: "other" },
] as const satisfies readonly MuxaOption[];

/** Every option muxa reads, once: `muxa --help` prints it, and the parser reads its words from it */
export const OPTIONS: readonly MuxaOption[] = OPTION_ROWS;

export type OptionName = (typeof OPTION_ROWS)[number]["long"];

const OPTION_OF_WORD = new Map<string, OptionName>(
  OPTION_ROWS.flatMap((row): [string, OptionName][] =>
    "short" in row
      ? [
          [row.short, row.long],
          [row.long, row.long],
        ]
      : [[row.long, row.long]],
  ),
);

/** The option a command line word gives, by its short or long form */
export const optionOf = (word: string): OptionName | undefined => OPTION_OF_WORD.get(word);

/** `--help` lists the groups in this order */
const GROUP_HEADINGS: [MuxaOption["group"], string][] = [
  ["adds-process", "Options:"],
  ["of-process", "Options of the process before them:"],
  ["other", "Other options:"],
];

const DESCRIPTION_COLUMN = 20;
/** The longest line of the help text before the table, which `--help` keeps */
const LINE_WIDTH = 100;

/** The option sections of `muxa --help`, from the table */
export function optionsHelp(): string {
  return GROUP_HEADINGS.map(([group, heading]) => {
    const rows = OPTIONS.filter((option) => option.group === group).map(optionHelp);
    return [heading, ...rows].join("\n");
  }).join("\n\n");
}

function optionHelp(option: MuxaOption): string {
  const words = option.short ? `${option.short}, ${option.long}` : `    ${option.long}`;
  const label = `  ${option.argument ? `${words} ${option.argument}` : words}`;
  const indent = " ".repeat(DESCRIPTION_COLUMN);
  const lines = wrapped(option.description, LINE_WIDTH - DESCRIPTION_COLUMN).map(
    (line) => indent + line,
  );
  const first = lines[0] ?? indent;
  if (label.length < DESCRIPTION_COLUMN) {
    return [label.padEnd(DESCRIPTION_COLUMN) + first.trimStart(), ...lines.slice(1)].join("\n");
  }
  return [label, ...lines].join("\n");
}

function wrapped(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}
