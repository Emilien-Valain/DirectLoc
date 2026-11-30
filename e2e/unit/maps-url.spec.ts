import { test, expect } from "@playwright/test";
import { locationSchema } from "../../lib/validation";

const ok = (u: string) => locationSchema.safeParse({ googleMapsUrl: u }).success;

test.describe("googleMapsUrl : hostname exact + https", () => {
  for (const u of [
    "https://www.google.com/maps/place/x",
    "https://maps.google.fr/?q=x",
    "https://www.google.co.uk/maps",
    "https://maps.app.goo.gl/x",
    "https://goo.gl/maps/x",
    "",
  ]) {
    test(`accepte ${u || "(vide)"}`, () => expect(ok(u)).toBe(true));
  }
  for (const u of [
    "https://google.evil.tld",
    "https://notgoogle.com",
    "https://google.com.evil.tld/maps",
    "http://maps.google.com",
    "javascript:alert(1)",
    "https://evil.com/?google",
  ]) {
    test(`refuse ${u}`, () => expect(ok(u)).toBe(false));
  }
});
