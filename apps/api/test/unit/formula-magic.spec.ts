import { sanitizeCell } from "../../src/modules/exports/formula";
import { detectUpload } from "../../src/modules/uploads/magic";

describe("sanitizeCell", () => {
  it("prefixes formula-like values", () => {
    expect(sanitizeCell("=1+1")).toBe("'=1+1");
    expect(sanitizeCell("+cmd")).toBe("'+cmd");
    expect(sanitizeCell("-1")).toBe("'-1");
    expect(sanitizeCell("@sum")).toBe("'@sum");
    expect(sanitizeCell("safe")).toBe("safe");
  });
});

describe("detectUpload", () => {
  it("accepts jpeg magic", () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x00]);
    expect(detectUpload("a.jpg", buf)).toBe("image/jpeg");
  });

  it("rejects double extension", () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff]);
    expect(() => detectUpload("a.jpg.exe", buf)).toThrow();
  });

  it("rejects path traversal", () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff]);
    expect(() => detectUpload("../a.jpg", buf)).toThrow();
  });

  it("rejects pdf magic mismatch", () => {
    const buf = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    expect(() => detectUpload("a.pdf", buf)).toThrow();
  });
});
