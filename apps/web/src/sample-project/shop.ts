import {
  cartLineErrorLines,
  cartLineLimit,
  cartLineRefusedLines,
  databaseLine,
  type Program,
  type ProgramLine,
  pageLine,
  requestLine,
} from "../simulated-screen";

export type Product = { id: string; name: string; price: string; stock: number };
export type CartItem = { id: string; name: string; price: string; quantity: number };

/** What the shop's database holds. */
export type Shop = { products: Product[]; cart: CartItem[]; nextOrderNumber: number };

/** In the order of the api's query, by name. */
export const firstShop: Shop = {
  products: [
    { id: "mug", name: "Mug", price: "12.00", stock: 8 },
    { id: "notebook", name: "Notebook", price: "6.50", stock: 14 },
    { id: "sticker-pack", name: "Sticker pack", price: "4.00", stock: 30 },
    { id: "t-shirt", name: "T-shirt", price: "24.00", stock: 5 },
  ],
  cart: [],
  nextOrderNumber: 1001,
};

export type ShopRequest = { method: string; path: string; body?: unknown };
export type ShopResponse = { status: number; body?: unknown };

export type ShopAnswer = {
  shop: Shop;
  /** Undefined when the request got no answer */
  response?: ShopResponse;
  lines: ProgramLine[];
};

type Running = Record<Program, boolean>;

function productIdOf(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("id" in body)) return undefined;
  return typeof body.id === "string" ? body.id : undefined;
}

type Answered = {
  shop: Shop;
  response: ShopResponse;
  /** The product of a line of the cart that the database refused to raise */
  refusedLine?: string;
};

/**
 * The database refuses a line of the cart with more than `cartLineLimit` of one product, and the
 * api does not check it, so its statement fails and the request with it.
 */
function addToCart(shop: Shop, id: string | undefined): Answered {
  const product = shop.products.find((candidate) => candidate.id === id);
  if (!product) return { shop, response: { status: 404, body: { error: "No such product" } } };
  if (product.stock === 0) return { shop, response: { status: 409, body: { error: "Sold out" } } };
  if (shop.cart.some((item) => item.id === id && item.quantity >= cartLineLimit)) {
    return { shop, response: { status: 500 }, refusedLine: product.id };
  }
  const { name, price } = product;
  const inCart = shop.cart.some((item) => item.id === id);
  const cart = inCart
    ? shop.cart.map((item) => (item.id === id ? { ...item, quantity: item.quantity + 1 } : item))
    : [...shop.cart, { id: product.id, name, price, quantity: 1 }].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
  const products = shop.products.map((candidate) =>
    candidate === product ? { ...product, stock: product.stock - 1 } : candidate,
  );
  return { shop: { ...shop, products, cart }, response: { status: 201, body: cart } };
}

function removeFromCart(shop: Shop, id: string): { shop: Shop; response: ShopResponse } {
  if (!shop.cart.some((item) => item.id === id)) return { shop, response: { status: 404 } };
  const cart = shop.cart.flatMap((item) => {
    if (item.id !== id) return [item];
    return item.quantity > 1 ? [{ ...item, quantity: item.quantity - 1 }] : [];
  });
  const products = shop.products.map((product) =>
    product.id === id ? { ...product, stock: product.stock + 1 } : product,
  );
  return { shop: { ...shop, products, cart }, response: { status: 204 } };
}

function answerOf(shop: Shop, request: ShopRequest): Answered {
  const { method, path, body } = request;
  const [, id] = /^\/api\/(?:products|cart)\/([^/]+)$/.exec(path) ?? [];
  switch (`${method} ${id === undefined ? path : path.slice(0, -id.length)}`) {
    case "GET /api/products":
      return { shop, response: { status: 200, body: shop.products } };
    case "GET /api/products/": {
      const product = shop.products.find((candidate) => candidate.id === id);
      return { shop, response: product ? { status: 200, body: product } : { status: 404 } };
    }
    case "GET /api/cart":
      return { shop, response: { status: 200, body: shop.cart } };
    case "POST /api/cart":
      return addToCart(shop, productIdOf(body));
    case "DELETE /api/cart/":
      return removeFromCart(shop, id ?? "");
    case "POST /api/orders": {
      if (shop.cart.length === 0) return { shop, response: { status: 409 } };
      return {
        shop: { ...shop, cart: [], nextOrderNumber: shop.nextOrderNumber + 1 },
        response: { status: 201, body: { number: shop.nextOrderNumber } },
      };
    }
    default:
      return { shop, response: { status: 404 } };
  }
}

/**
 * What a data request of the shop's page does: the answer, the shop after it, and the line each
 * program prints. The request reaches the api through the web server, so it gets no answer while
 * either is stopped, and the api answers 500 while the database is. For a statement the database
 * refuses, the database prints its error, and the api the stack of that error and the request with 500.
 */
export function answer(shop: Shop, running: Running, request: ShopRequest): ShopAnswer {
  if (!running.web || !running.api) return { shop, lines: [] };
  const line = (status: number): ProgramLine => ({
    program: "api",
    row: requestLine(request.method, request.path, status),
  });
  if (!running.database) {
    return {
      shop,
      response: { status: 500, body: { error: "connect ECONNREFUSED 127.0.0.1:5432" } },
      lines: [{ program: "api", row: databaseLine(false) }, line(500)],
    };
  }
  const { shop: next, response, refusedLine } = answerOf(shop, request);
  if (refusedLine === undefined) return { shop: next, response, lines: [line(response.status)] };
  return {
    shop: next,
    response,
    lines: [
      ...cartLineRefusedLines(refusedLine).map(
        (row): ProgramLine => ({ program: "database", row }),
      ),
      ...cartLineErrorLines().map((row): ProgramLine => ({ program: "api", row })),
      line(response.status),
    ],
  };
}

/**
 * What a page load does: whether the web server answered, and the line it prints. It serves the
 * same page at every path, and the page's script reads the path.
 */
export function servePage(
  running: Running,
  path: string,
  milliseconds: number,
): { served: boolean; lines: ProgramLine[] } {
  if (!running.web) return { served: false, lines: [] };
  return { served: true, lines: [{ program: "web", row: pageLine(path, 200, milliseconds) }] };
}
