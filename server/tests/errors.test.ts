import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";

describe("error responses", () => {
  it("hides our own failures and keeps request errors readable", async () => {
    const app = await buildApp();
    app.get("/api/boom", async () => {
      throw new Error('Failed query: select "id" from "conversations"');
    });
    app.get("/api/teapot", async () => {
      throw Object.assign(new Error("Pick a date first"), { statusCode: 400 });
    });

    const boom = await app.inject({ method: "GET", url: "/api/boom" });
    expect(boom.statusCode).toBe(500);
    expect(boom.body).not.toContain("select");
    expect(boom.json().error).toBe("internal");

    const bad = await app.inject({ method: "GET", url: "/api/teapot" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toBe("Pick a date first");
    await app.close();
  });
});
