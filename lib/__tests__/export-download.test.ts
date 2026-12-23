import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { downloadBlob } from "@/lib/export";

describe("downloadBlob (#1380)", () => {
  let createObjectURL: ReturnType<typeof vi.fn>;
  let revokeObjectURL: ReturnType<typeof vi.fn>;
  let click: ReturnType<typeof vi.fn>;
  let anchor: { href: string; download: string; style: { display: string }; click: ReturnType<typeof vi.fn> };
  let appendChild: ReturnType<typeof vi.fn>;
  let removeChild: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    createObjectURL = vi.fn(() => "blob:test");
    revokeObjectURL = vi.fn();
    click = vi.fn();
    anchor = { href: "", download: "", style: { display: "" }, click };
    appendChild = vi.fn();
    removeChild = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    vi.stubGlobal("document", {
      createElement: vi.fn(() => anchor),
      body: { appendChild, removeChild },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("clicks before revoking and defers revoke to a tick", () => {
    downloadBlob(new Blob(["hi"]), "report.csv");

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(appendChild).toHaveBeenCalledWith(anchor);
    expect(click).toHaveBeenCalledTimes(1);
    expect(removeChild).toHaveBeenCalledWith(anchor);
    expect(anchor.download).toBe("report.csv");
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.runAllTimers();

    expect(revokeObjectURL).toHaveBeenCalledWith("blob:test");
    expect(click.mock.invocationCallOrder[0]).toBeLessThan(
      revokeObjectURL.mock.invocationCallOrder[0]
    );
  });

  it("sanitizes unsafe filename characters", () => {
    downloadBlob(new Blob(["hi"]), "bad/name\\file\n.txt");
    expect(anchor.download).toBe("bad_name_file .txt");
  });
});
