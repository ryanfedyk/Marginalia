import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

const generateContent = vi.fn();
vi.mock("@google/genai", async (orig) => {
  const real = await orig<typeof import("@google/genai")>();
  return { ...real, GoogleGenAI: class { models = { generateContent }; } };
});
process.env.GEMINI_API_KEY = "test";

const call = async () => {
  const { structured } = await import("./ai");
  return structured({
    system: "s",
    content: "c",
    schema: z.object({ ok: z.boolean() }),
    jsonSchema: { type: "object" },
    thinking: "low",
    timeoutMs: 1234,
  });
};

describe("structured", () => {
  it("sends the thinking level, a time limit and room for the answer", async () => {
    generateContent.mockReset().mockResolvedValueOnce({ text: '{"ok":true}' });
    await expect(call()).resolves.toEqual({ ok: true });
    const config = generateContent.mock.calls[0][0].config;
    expect(config.thinkingConfig).toEqual({ thinkingLevel: "LOW" });
    expect(config.httpOptions).toEqual({ timeout: 1234 });
    expect(config.maxOutputTokens).toBe(32768);
  });

  it("asks again without the thinking setting if a model rejects it", async () => {
    const { ApiError } = await import("@google/genai");
    generateContent
      .mockReset()
      .mockRejectedValueOnce(new ApiError({ message: "thinking_level is not supported for this model", status: 400 }))
      .mockResolvedValueOnce({ text: '{"ok":true}' });
    await expect(call()).resolves.toEqual({ ok: true });
    expect(generateContent.mock.calls[1][0].config.thinkingConfig).toBeUndefined();
  });

  it("treats a cut-off answer as a reason to try the next model", async () => {
    generateContent
      .mockReset()
      .mockResolvedValueOnce({ text: '{"ok":tr', candidates: [{ finishReason: "MAX_TOKENS" }] })
      .mockResolvedValueOnce({ text: '{"ok":true}' });
    await expect(call()).resolves.toEqual({ ok: true });
    expect(generateContent.mock.calls.map((c) => c[0].model)).toEqual(["gemini-4-hydrogen", "gemini-3.8-flash"]);
  });
});
