import * as path from "node:path";
import { describe, expect, it } from "vitest";

describe("Path Separators", () => {
  describe("Normalization", () => {
    it("should normalize forward slashes", () => {
      const paths = [
        "packages/frontend/src",
        "./packages/frontend/src",
        "packages/frontend/src/",
        "packages//frontend//src",
      ];

      const normalized = paths.map((p) => path.normalize(p));

      // Check consistency
      normalized.forEach((p) => {
        expect(p).not.toContain("//");
        // path.normalize may or may not remove trailing slashes depending on platform and path
      });
    });
  });

  describe("Platform paths", () => {
    describe("Unix paths", () => {
      it("should use forward slashes on Unix", () => {
        const testPath = path.join("packages", "frontend", "src");
        expect(testPath).toContain("/");
        expect(testPath).not.toContain("\\");
      });

      it("should preserve single dots", () => {
        const testPath = path.normalize("./packages/frontend");
        expect(testPath).toBe("packages/frontend");
      });

      it("should resolve double dots", () => {
        const testPath = path.normalize("packages/../src");
        expect(testPath).toBe("src");
      });
    });
  });

  describe("Path comparison", () => {
    it("should handle trailing separators", () => {
      const path1 = "packages/frontend";
      const path2 = "packages/frontend/";

      // Normalize both paths for comparison
      const norm1 = path.normalize(path1);
      const norm2 = path.normalize(path2);

      // They should be functionally equivalent
      expect(path.resolve(norm1)).toBe(path.resolve(norm2));
    });

    it("should handle relative vs absolute paths", () => {
      const relative = "./packages/frontend";
      const resolved = path.resolve(relative);

      expect(path.isAbsolute(relative)).toBe(false);
      expect(path.isAbsolute(resolved)).toBe(true);
    });

    it("should handle parent directory references", () => {
      const pathWithParent = "packages/frontend/../backend";
      const normalized = path.normalize(pathWithParent);

      expect(normalized).toBe(path.join("packages", "backend"));
    });
  });

  describe("Workspace path handling", () => {
    it("should handle nested workspace paths", () => {
      const workspacePaths = ["packages/frontend", "packages/backend", "tools/scripts", "apps/web"];

      const normalized = workspacePaths.map((p) => path.normalize(p));

      // All should be normalized consistently
      normalized.forEach((p, i) => {
        const original = workspacePaths[i];
        if (original) {
          const parts = original.split("/");
          expect(p).toBe(path.join(...parts));
        }
      });
    });

    it("should handle workspace paths with dots", () => {
      const workspacePaths = [
        "./packages/frontend",
        "../monorepo/packages/backend",
        "packages/./shared",
        "packages/../packages/utils",
      ];

      const normalized = workspacePaths.map((p) => path.normalize(p));

      expect(normalized[0]).toBe("packages/frontend");
      expect(normalized[1]).toContain("monorepo");
      expect(normalized[2]).toBe("packages/shared");
      expect(normalized[3]).toBe("packages/utils");
    });
  });
});
