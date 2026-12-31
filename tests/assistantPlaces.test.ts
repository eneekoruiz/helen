import { describe, expect, it } from "vitest";
import { isOpenAt, learnPlace, placesFor, resolvePlace, type PlacesMemory } from "../src/assistant/places.js";

const base: PlacesMemory = { places: [
  { id: "med-1", category: "medico", name: "Centro A", preferred: true, lat: 43.31, lon: -1.90,
    hours: { weekly: { 4: ["08:00-20:00"] }, exceptions: { "2027-01-01": [] } },
    booking: { channel: "web", requires: ["identificador sanitario"], preparable: true }, updatedAt: "2026-12-31T00:00:00Z" },
  { id: "med-2", category: "medico", name: "Centro B", lat: 40.41, lon: -3.70, updatedAt: "2026-12-31T00:00:00Z" },
  { id: "den-1", category: "dentista", name: "Dentista", person: "otra", updatedAt: "2026-12-31T00:00:00Z" },
]};

describe("places", () => {
  it("aprende y actualiza sin duplicar", () => {
    const mem = learnPlace(base, { ...base.places[0], name: "Centro A2" });
    expect(placesFor(mem, "medico")).toHaveLength(2);
    expect(placesFor(mem, "medico")[0].name).toBe("Centro A2");
  });
  it("rechaza guardar identificadores sensibles", () => {
    expect(() => learnPlace(base, { id: "x", category: "medico", name: "X", updatedAt: "2026-12-31T00:00:00Z", ...( { tis: "123" } as object) })).toThrow();
  });
  it("habitual cerca manda; lejos, el más cercano", () => {
    expect(resolvePlace(base, "medico", { lat: 43.32, lon: -1.91 }).place?.id).toBe("med-1");
    expect(resolvePlace(base, "medico", { lat: 40.42, lon: -3.71 }).place?.id).toBe("med-2");
  });
  it("varias personas, cada una su sitio", () => {
    expect(placesFor(base, "dentista", "otra")).toHaveLength(1);
    expect(resolvePlace(base, "farmacia").place).toBeUndefined();
  });
  it("horarios y excepciones", () => {
    const thu = new Date(2026, 11, 31, 10, 0); // jueves
    expect(isOpenAt(base.places[0], thu)).toBe(true);
    expect(isOpenAt(base.places[0], new Date(2027, 0, 1, 10, 0))).toBe(false);
  });
});
