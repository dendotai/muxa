import { describe, expect, it } from "vitest";
import { type Program, type ProgramLine, rowText } from "../simulated-screen";
import { buildTimeApp } from "./build-time-app.gen";
import { createPreview } from "./preview";
import { staticPage } from "./static-page";

/** A preview of the shop with every program running, and the lines the programs printed. */
function shop() {
  const running: Record<Program, boolean> = { api: true, web: true, database: true };
  let lines: ProgramLine[] = [];
  const preview = createPreview({ running: () => running, print: (rows) => lines.push(...rows) });
  const json = async (path: string, method = "GET", body?: unknown) =>
    (await preview.fetch(path, { method, body: JSON.stringify(body) })).json();
  return {
    preview,
    json,
    stop(program: Program) {
      running[program] = false;
    },
    /** The lines printed since the last call, each as `program: text` */
    printed() {
      const texts = lines.map(({ program, row }) => `${program}: ${rowText(row)}`);
      lines = [];
      return texts;
    },
    /** A press on `+` of a product, or on "Add to cart" */
    add: (id: string) =>
      preview.fetch("/api/cart", { method: "POST", body: JSON.stringify({ id }) }),
    /** The text of the page the preview shows, as its script draws it once its requests are answered */
    async page() {
      const page = await staticPage(buildTimeApp.script, preview);
      if ("error" in page) throw new Error(page.error.message);
      return page.html
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    },
  };
}

const connectionError = "api: error  connect ECONNREFUSED 127.0.0.1:5432";

describe("the shop", () => {
  it("lists four products on the main page, under its name and the cart link", async () => {
    const { page } = shop();
    expect(await page()).toBe(
      "Shop Cart (0) Mug $12.00 + Notebook $6.50 + Sticker pack $4.00 + T-shirt $24.00 +",
    );
  });

  it("shows a product with its price, its stock and Add to cart", async () => {
    const { preview, page, printed } = shop();
    preview.open("/products/mug");
    expect(await page()).toBe("Shop Cart (0) Back to the shop Mug $12.00 8 in stock Add to cart");
    expect(printed()).toEqual([
      "web: GET /products/mug 200 in 4ms",
      "api: GET /api/products/mug 200",
      "api: GET /api/cart 200",
    ]);
  });

  it("prints one line of web per page load, and one of api per request of the page", async () => {
    const { preview, page, printed } = shop();
    await page();
    expect(printed()).toEqual(["api: GET /api/products 200", "api: GET /api/cart 200"]);
    preview.open("/cart");
    await page();
    expect(printed()).toEqual(["web: GET /cart 200 in 4ms", "api: GET /api/cart 200"]);
    preview.reload();
    expect(printed()).toEqual(["web: GET /cart 200 in 9ms"]);
    preview.back();
    expect(printed()).toEqual(["web: GET / 200 in 3ms"]);
    expect(preview.get().history).toEqual(["/"]);
  });

  it("prints POST /api/cart 201 at a press on +, and the stock is one lower", async () => {
    const { add, json, printed } = shop();
    expect((await add("mug")).status).toBe(201);
    expect(printed()).toEqual(["api: POST /api/cart 201"]);
    expect(await json("/api/products/mug")).toMatchObject({ stock: 7 });
  });

  it("prints DELETE /api/cart/mug 204 at a press on Remove, and the stock is one higher", async () => {
    const { add, json, preview, page, printed } = shop();
    await add("mug");
    await add("mug");
    preview.open("/cart");
    expect(await page()).toBe(
      "Shop Cart (2) Back to the shop Cart 2 × Mug $12.00 Remove Place order",
    );
    printed();
    await preview.fetch("/api/cart/mug", { method: "DELETE" });
    expect(printed()).toEqual(["api: DELETE /api/cart/mug 204"]);
    expect(await json("/api/products/mug")).toMatchObject({ stock: 7 });
    expect(await json("/api/cart")).toEqual([
      { id: "mug", name: "Mug", price: "12.00", quantity: 1 },
    ]);
  });

  it("prints POST /api/orders 201 at a press on Place order, and opens the confirmation", async () => {
    const { add, json, preview, page, printed } = shop();
    await add("notebook");
    printed();
    const order = await json("/api/orders", "POST");
    expect(printed()).toEqual(["api: POST /api/orders 201"]);
    expect(order).toEqual({ number: 1001 });
    preview.open("/orders/1001");
    expect(await page()).toBe("Shop Cart (0) Back to the shop Thank you! Order 1001 is placed.");
    expect(printed()).toEqual(["web: GET /orders/1001 200 in 4ms", "api: GET /api/cart 200"]);
  });

  it("answers 409 to an add of a product with no stock left, and to an order of an empty cart", async () => {
    const { add, preview, printed } = shop();
    // Five in stock, and a line of the cart holds three: an order between empties the cart
    for (let count = 0; count < 3; count++) await add("t-shirt");
    await preview.fetch("/api/orders", { method: "POST" });
    for (let count = 0; count < 2; count++) await add("t-shirt");
    printed();
    expect((await add("t-shirt")).ok).toBe(false);
    await preview.fetch("/api/orders", { method: "POST" });
    await preview.fetch("/api/orders", { method: "POST" });
    expect(printed()).toEqual([
      "api: POST /api/cart 409",
      "api: POST /api/orders 201",
      "api: POST /api/orders 409",
    ]);
  });

  it("fails the fourth + on one product: the database refuses the line, and the api answers 500", async () => {
    const { add, json, preview, page, printed } = shop();
    for (let count = 0; count < 3; count++) expect((await add("mug")).status).toBe(201);
    printed();
    expect((await add("mug")).status).toBe(500);
    expect(printed()).toEqual([
      'database: ERROR:  new row for relation "cart_items" violates check constraint "cart_items_quantity_check"',
      "database: DETAIL:  Failing row contains (mug, 4).",
      "database: STATEMENT:  UPDATE cart_items SET quantity = quantity + 1 WHERE product_id = $1 RETURNING quantity",
      'api: error  error: new row for relation "cart_items" violates check constraint "cart_items_quantity_check"',
      "api:     at /home/dev/shop/node_modules/pg-pool/index.js:45:11",
      "api:     at process.processTicksAndRejections (node:internal/process/task_queues:105:5)",
      "api:     at async rows (/home/dev/shop/api/src/server.ts:9:11)",
      "api:     at async answer (/home/dev/shop/api/src/server.ts:35:22)",
      "api:     at async Server.<anonymous> (/home/dev/shop/api/src/server.ts:71:22)",
      "api: POST /api/cart 500",
    ]);
    expect(await json("/api/cart")).toMatchObject([{ id: "mug", quantity: 3 }]);
    expect(await json("/api/products/mug")).toMatchObject({ stock: 5 });
    // Another product is another line of the cart
    expect((await add("notebook")).status).toBe(201);
    preview.open("/cart");
    expect(await page()).toContain("3 × Mug");
  });
});

describe("the shop with the database stopped", () => {
  it("prints the connection error and POST /api/cart 500 at a press on +", async () => {
    const { add, stop, printed } = shop();
    stop("database");
    expect((await add("mug")).status).toBe(500);
    expect(printed()).toEqual([connectionError, "api: POST /api/cart 500"]);
  });

  it("shows an error page at a page load", async () => {
    const { preview, page, stop, printed } = shop();
    stop("database");
    preview.open("/products/mug");
    expect(await page()).toBe(
      "Shop Cart (0) Back to the shop Something went wrong: GET /api/products/mug answered 500",
    );
    expect(printed()).toEqual([
      "web: GET /products/mug 200 in 4ms",
      connectionError,
      "api: GET /api/products/mug 500",
      connectionError,
      "api: GET /api/cart 500",
    ]);
  });
});

describe("the shop with the api or the web server stopped", () => {
  it("gets no answer from a stopped api, which prints nothing", async () => {
    const { add, preview, page, stop, printed } = shop();
    stop("api");
    await expect(add("mug")).rejects.toThrow("Failed to fetch");
    preview.open("/cart");
    expect(await page()).toBe(
      "Shop Cart (0) Back to the shop Something went wrong: Failed to fetch",
    );
    expect(printed()).toEqual(["web: GET /cart 200 in 4ms"]);
  });

  it("serves no page with the web server stopped, and no request reaches the api", async () => {
    const { add, preview, stop, printed } = shop();
    stop("web");
    preview.open("/cart");
    expect(preview.get()).toMatchObject({ history: ["/", "/cart"], served: false });
    await expect(add("mug")).rejects.toThrow("Failed to fetch");
    expect(printed()).toEqual([]);
  });
});

describe("the first page", () => {
  it("prints no line for its requests when the screen's first frame holds them", async () => {
    const lines: ProgramLine[] = [];
    const preview = createPreview({
      running: () => ({ api: true, web: true, database: true }),
      print: (rows) => lines.push(...rows),
      firstPagePrinted: true,
    });
    await preview.fetch("/api/products");
    expect(lines).toEqual([]);
    preview.firstPageLoaded();
    await preview.fetch("/api/cart");
    expect(lines.map(({ row }) => rowText(row))).toEqual(["GET /api/cart 200"]);
  });
});
