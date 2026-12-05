import { describe, expect, test } from "bun:test";
import { byteLength, checkCapacity } from "../../src/pin/limits.ts";

describe("byteLength", () => {
  test("counts UTF-8 bytes, not characters", () => {
    expect(byteLength("abc")).toBe(3);
    expect(byteLength("中")).toBe(3);
    expect(byteLength("é")).toBe(2);
    expect(byteLength("🙂")).toBe(4);
  });
});

describe("checkCapacity", () => {
  const maxBytes = 4096;

  test("accepts bodies inside both limits", () => {
    expect(checkCapacity(maxBytes, "a".repeat(maxBytes), 0)).toBeUndefined();
    expect(checkCapacity(maxBytes, "a".repeat(maxBytes), maxBytes, maxBytes)).toBeUndefined();
  });

  test("reports one byte over the entry limit before the branch limit", () => {
    expect(checkCapacity(maxBytes, "a".repeat(maxBytes + 1), 10, 4)).toEqual({
      limit: "entry",
      limitBytes: maxBytes,
      currentBytes: 10,
      replacedBytes: 4,
      bodyBytes: maxBytes + 1,
      attemptedBytes: maxBytes + 7,
      excessBytes: 1,
    });
  });

  test("reports the branch limit with the current branch and the attempted total", () => {
    const body = "a".repeat(100);
    expect(checkCapacity(maxBytes, body, maxBytes - 99)).toEqual({
      limit: "branch",
      limitBytes: maxBytes,
      currentBytes: maxBytes - 99,
      replacedBytes: 0,
      bodyBytes: 100,
      attemptedBytes: maxBytes + 1,
      excessBytes: 1,
    });
  });

  test("subtracts the replaced body from the branch attempt", () => {
    const current = maxBytes;
    const replaced = 100;
    expect(checkCapacity(maxBytes, "a".repeat(replaced), current, replaced)).toBeUndefined();
    expect(checkCapacity(maxBytes, "a".repeat(replaced + 1), current, replaced)).toMatchObject({
      limit: "branch",
      currentBytes: current,
      replacedBytes: replaced,
      bodyBytes: replaced + 1,
      attemptedBytes: maxBytes + 1,
      excessBytes: 1,
    });
  });

  test("measures multi-byte bodies in bytes", () => {
    const body = "中".repeat(1366);
    const bodyBytes = byteLength(body);
    expect(bodyBytes).toBe(4098);
    expect(checkCapacity(maxBytes, body, 0)).toMatchObject({
      limit: "entry",
      bodyBytes,
      excessBytes: 2,
    });
  });
});
