import { test, expect } from "@playwright/test";
import { randomBytes } from "node:crypto";

test("Audit privé, publication contrôlée et révocation", async ({ request }) => {
  const path = "/audit/" + randomBytes(24).toString("hex");
  const url = "http://directloc.localhost:3001" + path;
  const headers = { Authorization: "Bearer " + process.env.AUDIT_PUBLISH_KEY };
  const data = { name: "Les Gîtes <script>", town: "Les Epesses", source: "https://example.org/",
    date: "2026-12-17", observation: "Un calendrier public.", actions: ["Afficher les dates."], example: "Voir les dates" };
  expect((await request.put(url, { data })).status()).toBe(404);
  expect((await request.put(url, { data: { ...data, notes: "privé" }, headers })).status()).toBe(400);
  expect((await request.put(url, { data, headers })).status()).toBe(201);
  try {
    expect((await request.get(path)).status()).toBe(404);
    const res = await request.get(url);
    expect(res.status()).toBe(200);
    expect(res.headers()["x-robots-tag"]).toContain("noindex");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(await res.text()).toContain("Les Gîtes &lt;script&gt;");
    expect((await request.delete(url)).status()).toBe(404);
  } finally {
    expect((await request.delete(url, { headers })).status()).toBe(204);
  }
  expect((await request.get(url)).status()).toBe(404);
});
