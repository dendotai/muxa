// `@den-ai/muxa/parser`: how muxa reads its command line, for a program that shows muxa commands
// without running them.

export { type MuxaOption, OPTIONS, type OptionName } from "../options";
export {
  type ComposeCommand,
  type ImageCommand,
  type PackageCommand,
  type ParsedCommand,
  ParseError,
  type ParseResult,
  type PlainCommand,
  parseArguments,
  type ReadyCheck,
  readyCheckText,
  type ScriptCommand,
  type StartCommand,
} from "../parser";
export { shellWords, typedCommand } from "../shell";
