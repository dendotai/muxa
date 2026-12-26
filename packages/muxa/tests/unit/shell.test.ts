import { describe, expect, it } from "vitest";
import { composeCommand } from "@/compose";
import {
  dekitCommand,
  mprocsModeTabName,
  needsShellWrapping,
  quotedWord,
  sameDekitCommand,
  shellWords,
  typedCommand,
} from "@/shell";

describe("dekitCommand", () => {
  it("gives a plain command as dekit's string form", () => {
    for (const command of ["npm run dev", "echo hello", "ls -la"]) {
      expect(dekitCommand(command)).toBe(command);
    }
  });

  it("wraps a command with a shell's syntax in sh -c", () => {
    for (const command of [
      "echo hello && echo world",
      "echo hello || echo world",
      "echo hello | grep world",
      "echo hello; echo world",
      "echo hello > output.txt",
      "echo hello < input.txt",
      "ls *.txt",
      "echo $HOME",
    ]) {
      expect(dekitCommand(command)).toEqual(["sh", "-c", command]);
    }
  });

  it("wraps a Compose service's command in no shell", () => {
    expect(dekitCommand(composeCommand("db"))).toBe(composeCommand("db"));
  });

  it("gives a string only for plain words: no quote, backslash, $, or line break", () => {
    for (const command of [
      "echo 'a b'",
      'echo "a b"',
      "echo a\\ b",
      "echo $A",
      "echo $$",
      "echo $@",
      "echo a$ b",
      "echo a\nb",
      "echo a\rb",
    ]) {
      expect(typeof dekitCommand(command)).not.toBe("string");
    }
  });
});

describe("typedCommand", () => {
  it("gives a string command as it is", () => {
    expect(typedCommand("npm run dev")).toBe("npm run dev");
  });

  it("gives the command inside sh -c", () => {
    expect(typedCommand(["sh", "-c", "a && b"])).toBe("a && b");
  });

  it("joins the words dekit gives for a string command", () => {
    expect(typedCommand(["npm", "run", "dev"])).toBe("npm run dev");
  });

  it("gives back the command dekitCommand was built from", () => {
    for (const command of ["npm run dev", "a && b", "echo 'x'"]) {
      expect(typedCommand(dekitCommand(command))).toBe(command);
    }
  });

  it("gives an empty text for no command", () => {
    expect(typedCommand(undefined)).toBe("");
  });
});

describe("sameDekitCommand", () => {
  it("matches a string command with the words dekit gives for it", () => {
    expect(sameDekitCommand(["npm", "run", "dev"], dekitCommand("npm run dev"))).toBe(true);
  });

  it("matches a string command with more spaces between its words", () => {
    expect(sameDekitCommand("npm  run dev", "npm run dev")).toBe(true);
  });

  it("matches the same sh -c command", () => {
    expect(sameDekitCommand(["sh", "-c", "a && b"], dekitCommand("a && b"))).toBe(true);
  });

  it("tells another command apart", () => {
    expect(sameDekitCommand(["npm", "run", "dev"], dekitCommand("npm run start"))).toBe(false);
    expect(sameDekitCommand(["sh", "-c", "a && b"], dekitCommand("a || b"))).toBe(false);
  });

  it("tells no command apart from a command", () => {
    expect(sameDekitCommand(undefined, "npm run dev")).toBe(false);
    expect(sameDekitCommand("npm run dev", undefined)).toBe(false);
  });
});

describe("mprocsModeTabName", () => {
  it("gives a plain command as it is", () => {
    expect(mprocsModeTabName("npm run dev")).toBe("npm run dev");
  });

  it("gives a wrapped command as sh -c with each quote escaped", () => {
    expect(mprocsModeTabName("a && b")).toBe("sh -c 'a && b'");
    expect(mprocsModeTabName("echo 'x'")).toBe("sh -c 'echo '\\''x'\\'''");
  });
});

describe("needsShellWrapping", () => {
  describe("Shell operators", () => {
    it("should detect && operator", () => {
      expect(needsShellWrapping("echo hello && echo world")).toBe(true);
    });

    it("should detect || operator", () => {
      expect(needsShellWrapping("echo hello || echo world")).toBe(true);
    });

    it("should detect pipe operator", () => {
      expect(needsShellWrapping("echo hello | grep world")).toBe(true);
    });

    it("should detect semicolon", () => {
      expect(needsShellWrapping("echo hello; echo world")).toBe(true);
    });

    it("should detect background operator", () => {
      expect(needsShellWrapping("npm start &")).toBe(true);
    });
  });

  describe("Glob patterns", () => {
    it("should detect asterisk glob", () => {
      expect(needsShellWrapping("ls *.js")).toBe(true);
    });

    it("should detect question mark glob", () => {
      expect(needsShellWrapping("ls file?.txt")).toBe(true);
    });

    it("should detect bracket glob", () => {
      expect(needsShellWrapping("ls [abc]*.js")).toBe(true);
    });

    it("should detect brace expansion", () => {
      expect(needsShellWrapping("echo {a,b,c}.txt")).toBe(true);
    });
  });

  describe("Environment variables", () => {
    it("should detect simple env var", () => {
      expect(needsShellWrapping("echo $HOME")).toBe(true);
    });

    it("should detect braced env var", () => {
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell expansion in a muxa command, not a template literal
      expect(needsShellWrapping("echo ${HOME}")).toBe(true);
    });

    it("should detect env var in path", () => {
      expect(needsShellWrapping("cd $HOME/projects")).toBe(true);
    });
  });

  describe("Command substitution", () => {
    it("should detect backtick substitution", () => {
      expect(needsShellWrapping("echo `date`")).toBe(true);
    });

    it("should detect $() substitution", () => {
      expect(needsShellWrapping("echo $(pwd)")).toBe(true);
    });

    it("should detect nested substitution", () => {
      expect(needsShellWrapping("echo $(echo $(date))")).toBe(true);
    });
  });

  describe("Subshells", () => {
    it("should detect simple subshell", () => {
      expect(needsShellWrapping("(cd src && npm install)")).toBe(true);
    });

    it("should detect subshell in command", () => {
      expect(needsShellWrapping("echo hello && (cd src; ls)")).toBe(true);
    });
  });

  describe("Tilde expansion", () => {
    it("should detect tilde at start", () => {
      expect(needsShellWrapping("~/scripts/test.sh")).toBe(true);
    });

    it("should detect tilde after space", () => {
      expect(needsShellWrapping("cd ~/projects")).toBe(true);
    });

    it("should detect tilde in PATH-like syntax", () => {
      expect(needsShellWrapping("PATH=~/bin:$PATH")).toBe(true);
    });

    it("should not detect tilde in middle of word", () => {
      expect(needsShellWrapping("echo test~file")).toBe(false);
    });
  });

  describe("What dekit refuses in a string command", () => {
    it.each([
      ["a variable set before the command", "PORT=3000 vite"],
      ["a comment", "vite # the web app"],
      ["a shell keyword", "while true do vite"],
      ["a subshell with no other shell syntax", "(vite)"],
      ["a shell builtin", "export PORT"],
    ])("should detect %s", (_, command) => {
      expect(needsShellWrapping(command)).toBe(true);
    });
  });

  describe("Escaped characters", () => {
    it("should detect escaped dollar", () => {
      expect(needsShellWrapping("echo \\$HOME")).toBe(true);
    });

    it("should detect escaped space", () => {
      expect(needsShellWrapping("echo hello\\ world")).toBe(true);
    });

    it("should detect escaped quotes", () => {
      expect(needsShellWrapping('echo \\"hello\\"')).toBe(true);
    });
  });

  describe("Quotes", () => {
    it("should detect single quotes", () => {
      expect(needsShellWrapping("echo 'hello world'")).toBe(true);
    });

    it("should detect double quotes", () => {
      expect(needsShellWrapping('echo "hello world"')).toBe(true);
    });

    it("should detect mixed quotes", () => {
      expect(needsShellWrapping("echo \"hello\" 'world'")).toBe(true);
    });
  });

  describe("Redirections", () => {
    it("should detect output redirection", () => {
      expect(needsShellWrapping("echo hello > output.txt")).toBe(true);
    });

    it("should detect append redirection", () => {
      expect(needsShellWrapping("echo hello >> output.txt")).toBe(true);
    });

    it("should detect input redirection", () => {
      expect(needsShellWrapping("wc -l < input.txt")).toBe(true);
    });

    it("should detect stderr redirection", () => {
      expect(needsShellWrapping("npm test 2> errors.log")).toBe(true);
    });

    it("should detect stderr to stdout", () => {
      expect(needsShellWrapping("npm test 2>&1")).toBe(true);
    });

    it("should detect &> redirection", () => {
      expect(needsShellWrapping("npm test &> output.log")).toBe(true);
    });

    it("should detect numbered file descriptors", () => {
      expect(needsShellWrapping("exec 3>&1")).toBe(true);
    });
  });

  describe("Here documents", () => {
    it("should detect here doc with <<", () => {
      expect(needsShellWrapping("cat << EOF")).toBe(true);
    });

    it("should detect here doc with <<-", () => {
      expect(needsShellWrapping("cat <<- EOF")).toBe(true);
    });

    it("should detect here doc with custom delimiter", () => {
      expect(needsShellWrapping("cat << DELIMITER")).toBe(true);
    });
  });

  describe("Simple commands", () => {
    it("should not wrap npm commands", () => {
      expect(needsShellWrapping("npm run dev")).toBe(false);
    });

    it("should not wrap simple executables", () => {
      expect(needsShellWrapping("node index.js")).toBe(false);
    });

    it("should not wrap commands with flags", () => {
      expect(needsShellWrapping("ls -la")).toBe(false);
    });

    it("should not wrap commands with paths", () => {
      expect(needsShellWrapping("./scripts/test.sh")).toBe(false);
    });

    it("should not wrap commands with arguments", () => {
      expect(needsShellWrapping("git commit -m test")).toBe(false);
    });
  });

  describe("Edge cases", () => {
    it("should handle empty command", () => {
      expect(needsShellWrapping("")).toBe(false);
    });

    it("should handle single word", () => {
      expect(needsShellWrapping("ls")).toBe(false);
    });

    it("should handle multiple patterns", () => {
      expect(needsShellWrapping("echo $HOME && ls *.js | grep test")).toBe(true);
    });

    it("should handle complex command", () => {
      expect(needsShellWrapping("FOO=bar npm test > output.log 2>&1 && echo 'done'")).toBe(true);
    });
  });
});

describe("shellWords", () => {
  it("splits on blanks", () => {
    expect(shellWords("  curl -f  localhost ")).toEqual(["curl", "-f", "localhost"]);
  });

  it("keeps quoted blanks in one word and drops the quotes", () => {
    expect(shellWords(`sh -c 'test -n x' "a b"c`)).toEqual(["sh", "-c", "test -n x", "a bc"]);
  });

  it("keeps an empty quoted word", () => {
    expect(shellWords(`echo '' ""`)).toEqual(["echo", "", ""]);
  });

  it("reads a backslash as a shell does", () => {
    expect(shellWords(String.raw`a\ b "c\"d\x" 'e\f'`)).toEqual(["a b", 'c"d\\x', "e\\f"]);
    expect(shellWords(String.raw`\ a b`)).toEqual([" a", "b"]);
  });

  it("gives words as they are", () => {
    expect(shellWords(["sh", "-c", "a b"])).toEqual(["sh", "-c", "a b"]);
  });
});

describe("quotedWord", () => {
  it("leaves a plain word as it is", () => {
    expect(quotedWord("localhost:8080/health")).toBe("localhost:8080/health");
  });

  it("quotes a word a shell reads apart", () => {
    expect(quotedWord("test -n x")).toBe("'test -n x'");
    expect(quotedWord("a;b")).toBe("'a;b'");
    expect(quotedWord("it's")).toBe(`'it'\\''s'`);
    expect(quotedWord("")).toBe("''");
  });
});
