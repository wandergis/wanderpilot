import { describe, expect, it } from "vitest";
import { classifyDangerousCommand } from "./dangerous-command";

function rule(command: string): string | undefined {
  return classifyDangerousCommand(command)?.rule;
}

describe("dangerous command guard", () => {
  it("matches recursive delete variants", () => {
    expect(rule("rm -rf build")).toBe("recursive-delete");
    expect(rule("rm -r -f build")).toBe("recursive-delete");
    expect(rule("rm -fR build")).toBe("recursive-delete");
    expect(rule("rm --recursive --force build")).toBe("recursive-delete");
    expect(rule('bash -c "rm -rf build"')).toBe("recursive-delete");
    expect(rule("find . -name '*.tmp' -delete")).toBe("find-delete");
  });

  it("matches broad permission changes without blocking chmod +x", () => {
    expect(rule("chmod 777 deploy.sh")).toBe("broad-permissions");
    expect(rule("chmod -R 0777 shared")).toBe("broad-permissions");
    expect(rule("chown -R me:staff shared")).toBe("recursive-ownership");
    expect(rule("chmod +x deploy.sh")).toBeUndefined();
  });

  it("matches privilege, disk and destructive commands", () => {
    expect(rule("sudo systemsetup -setremotelogin off")).toBe("privilege-escalation");
    expect(rule("doas pkg_add ripgrep")).toBe("privilege-escalation");
    expect(rule("mkfs.ext4 /dev/disk4")).toBe("filesystem-format");
    expect(rule("dd if=image.iso of=/dev/disk4 bs=1m")).toBe("raw-disk-write");
    expect(rule("diskutil eraseDisk APFS Empty /dev/disk4")).toBe("disk-erase");
  });

  it("does not intercept ordinary commands or quoted mentions", () => {
    expect(rule("npm test")).toBeUndefined();
    expect(rule("git status --short")).toBeUndefined();
    expect(rule("rm notes.txt")).toBeUndefined();
    expect(rule("npm rm lodash")).toBeUndefined();
    expect(rule('echo "rm -rf is dangerous"')).toBeUndefined();
    expect(rule("git rm old.txt")).toBeUndefined();
  });

});
