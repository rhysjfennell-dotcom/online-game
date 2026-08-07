import { beforeAll, describe, expect, it } from "vitest";
import { Window } from "happy-dom";

let documentRef: Document;

beforeAll(async () => {
  const browser = new Window({ url: "http://localhost/" });
  documentRef = browser.document as unknown as Document;
  browser.document.body.innerHTML = `
    <div id="app">
      <canvas id="game" width="1280" height="720"></canvas>
      <div id="hud" class="hud hidden"></div>
      <main id="screen" class="screen"></main>
      <div id="toast" class="toast"></div>
    </div>`;
  browser.localStorage.setItem("blastbound-settings", JSON.stringify({ sound: false }));

  const gradient = { addColorStop: () => undefined };
  const context = new Proxy({}, {
    get: (target, property) => {
      if (property === "createLinearGradient" || property === "createRadialGradient") return () => gradient;
      if (!(property in target)) (target as Record<PropertyKey, unknown>)[property] = () => undefined;
      return (target as Record<PropertyKey, unknown>)[property];
    },
    set: (target, property, value) => { (target as Record<PropertyKey, unknown>)[property] = value; return true; },
  });
  Object.defineProperty(browser.HTMLCanvasElement.prototype, "getContext", { value: () => context });

  const globals = {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    localStorage: browser.localStorage,
    HTMLElement: browser.HTMLElement,
    HTMLCanvasElement: browser.HTMLCanvasElement,
    HTMLInputElement: browser.HTMLInputElement,
    HTMLSelectElement: browser.HTMLSelectElement,
    KeyboardEvent: browser.KeyboardEvent,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => undefined,
  };
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  await import("../src/main");
});

function click(selector: string): void {
  const element = documentRef.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`Missing UI element: ${selector}`);
  element.click();
}

describe("menu-to-match user flow", () => {
  it("opens local play, selects two fighters and an arena, then starts", () => {
    expect(documentRef.querySelector(".logo")?.textContent).toContain("Blastbound");
    click('[data-action="local"]');
    expect(documentRef.querySelectorAll("[data-fighter]")).toHaveLength(4);
    click('[data-fighter="jett"]');
    click('[data-fighter="rook"]');
    const next = documentRef.querySelector<HTMLButtonElement>('[data-action="next"]');
    expect(next?.disabled).toBe(false);
    next?.click();
    expect(documentRef.querySelectorAll("[data-stage]")).toHaveLength(4);
    click('[data-stage="storm-spire"]');
    click('[data-rules="competitive"]');
    click('[data-action="start"]');
    expect(documentRef.getElementById("screen")?.classList.contains("hidden")).toBe(true);
    expect(documentRef.getElementById("hud")?.textContent).toContain("Storm Spire");
    expect(documentRef.getElementById("hud")?.textContent).toContain("Jett");
    expect(documentRef.getElementById("hud")?.textContent).toContain("Rook");
  });
});
