export type SampleFile = { path: string; text: string };

/** The files of the sample project, directories first, as the file tree lists them. */
export const sampleFiles: SampleFile[] = [
  {
    path: "api/src/server.ts",
    text: `import { createServer } from "node:http";
import pg from "pg";

const db = new pg.Pool({
  connectionString: "postgres://postgres:postgres@localhost:5432/shop",
});

async function rows(sql: string, values: unknown[] = []) {
  return (await db.query(sql, values)).rows;
}

const cart = \`SELECT p.id, p.name, p.price, c.quantity
  FROM cart_items c JOIN products p ON p.id = c.product_id ORDER BY p.name\`;

/** The status of the answer and, for most requests, its body. */
async function answer(route: string, id?: string): Promise<[number, unknown?]> {
  switch (route) {
    case "GET /api/products":
      return [200, await rows("SELECT id, name, price, stock FROM products ORDER BY name")];
    case "GET /api/products/:id": {
      const [product] = await rows(
        "SELECT id, name, price, stock FROM products WHERE id = $1",
        [id],
      );
      return product ? [200, product] : [404];
    }
    case "GET /api/cart":
      return [200, await rows(cart)];
    case "POST /api/cart": {
      const [taken] = await rows(
        "UPDATE products SET stock = stock - 1 WHERE id = $1 AND stock > 0 RETURNING id",
        [id],
      );
      if (!taken) return [409];
      const [line] = await rows(
        "UPDATE cart_items SET quantity = quantity + 1 WHERE product_id = $1 RETURNING quantity",
        [id],
      );
      if (!line) await rows("INSERT INTO cart_items (product_id, quantity) VALUES ($1, 1)", [id]);
      return [201, await rows(cart)];
    }
    case "DELETE /api/cart/:id": {
      const [item] = await rows(
        "UPDATE cart_items SET quantity = quantity - 1 WHERE product_id = $1 RETURNING quantity",
        [id],
      );
      if (!item) return [404];
      await rows("DELETE FROM cart_items WHERE quantity = 0");
      await rows("UPDATE products SET stock = stock + 1 WHERE id = $1", [id]);
      return [204];
    }
    case "POST /api/orders": {
      const [item] = await rows("DELETE FROM cart_items RETURNING product_id");
      if (!item) return [409];
      const [order] = await rows("INSERT INTO orders DEFAULT VALUES RETURNING number");
      return [201, order];
    }
    default:
      return [404];
  }
}

const server = createServer(async (request, response) => {
  const { method, url = "/" } = request;
  let text = "";
  for await (const chunk of request) text += chunk;
  const [, , list, id] = url.split("/");
  let status = 500;
  let body: unknown;
  try {
    [status, body] = await answer(
      \`\${method} /api/\${list}\${id ? "/:id" : ""}\`,
      id ?? (text ? JSON.parse(text).id : undefined),
    );
  } catch (error) {
    // A refused connection has one cause; any other error is found by its stack
    const { message, stack } = error as Error;
    console.error("error ", message.includes("ECONNREFUSED") ? message : stack);
  }
  console.log(method, url, status);
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(body === undefined ? undefined : JSON.stringify(body));
});

server.listen(3000, () => {
  console.log("ready  api listening on http://localhost:3000");
});`,
  },
  {
    path: "api/package.json",
    text: `{
  "name": "api",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts"
  },
  "dependencies": {
    "pg": "^8.16.0"
  },
  "devDependencies": {
    "tsx": "^4.20.0"
  }
}`,
  },
  {
    path: "web/src/components/Header.tsx",
    text: `import type { CartItem } from "../api";

export function Header({ cart }: { cart: CartItem[] }) {
  let count = 0;
  for (const item of cart) count += item.quantity;
  return (
    <header>
      <strong>Shop</strong>
      <a href="/cart">Cart ({count})</a>
    </header>
  );
}`,
  },
  {
    path: "web/src/components/ProductCard.tsx",
    text: `import type { Product } from "../api";

type Props = {
  product: Product;
  add: (product: Product) => void;
};

export function ProductCard({ product, add }: Props) {
  return (
    <li className="card">
      <span className={\`picture \${product.id}\`} />
      <a href={\`/products/\${product.id}\`}>{product.name}</a>
      <span>\${product.price}</span>
      <button
        title="Add to cart"
        disabled={!product.stock}
        onClick={() => add(product)}
      >
        +
      </button>
    </li>
  );
}`,
  },
  {
    path: "web/src/hooks/useCart.ts",
    text: `import { useState } from "react";
import type { CartItem, Order, Product } from "../api";
import { api } from "../api";
import type { Shop } from "./useShop";

/** What the shop's buttons do, and the notice when one fails. */
export function useCart(shop: Shop) {
  const { products, setProducts, cart, setCart } = shop;
  const [notice, setNotice] = useState("");

  // Says so when the api did not make a change of the cart.
  const change = async (
    request: () => Promise<void>,
    failure: string,
  ) => {
    try {
      await request();
      setNotice("");
    } catch {
      setNotice(failure);
    }
  };

  const add = (product: Product) =>
    change(async () => {
      const body = { id: product.id };
      setCart(await api<CartItem[]>("/api/cart", "POST", body));
      const taken = { ...product, stock: product.stock - 1 };
      const swap = (p: Product) => (p === product ? taken : p);
      setProducts(products.map(swap));
    }, \`Could not add the \${product.name.toLowerCase()}\`);

  const remove = (item: CartItem) =>
    change(async () => {
      await api(\`/api/cart/\${item.id}\`, "DELETE");
      const left = { ...item, quantity: item.quantity - 1 };
      const kept = left.quantity ? [left] : [];
      setCart(cart.flatMap((i) => (i === item ? kept : [i])));
    }, \`Could not remove the \${item.name.toLowerCase()}\`);

  const order = () =>
    change(async () => {
      const { number } = await api<Order>("/api/orders", "POST");
      window.location.assign(\`/orders/\${number}\`);
    }, "Could not place the order");

  return { notice, add, remove, order };
}`,
  },
  {
    path: "web/src/hooks/useShop.ts",
    text: `import { useEffect, useState } from "react";
import { api, type CartItem, type Product } from "../api";

export type Shop = ReturnType<typeof useShop>;

/** The products and the cart of a page, loaded once. */
export function useShop(path: string) {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const requests: Promise<void>[] = [];
    if (path === "/") {
      const all = api<Product[]>("/api/products");
      requests.push(all.then(setProducts));
    }
    if (path.startsWith("/products/")) {
      const one = api<Product>(\`/api\${path}\`);
      requests.push(one.then((shown) => setProducts([shown])));
    }
    requests.push(api<CartItem[]>("/api/cart").then(setCart));
    Promise.all(requests).then(
      () => setLoaded(true),
      (reason) => setError(reason.message),
    );
  }, []);

  return { products, setProducts, cart, setCart, loaded, error };
}`,
  },
  {
    path: "web/src/pages/CartPage.tsx",
    text: `import type { CartItem } from "../api";

type Props = {
  cart: CartItem[];
  remove: (item: CartItem) => void;
  order: () => void;
};

export function CartPage({ cart, remove, order }: Props) {
  return (
    <>
      <h1>Cart</h1>
      {cart.map((item) => (
        <p key={item.id} className="row">
          {item.quantity} × {item.name}
          <span>\${item.price}</span>
          <button onClick={() => remove(item)}>Remove</button>
        </p>
      ))}
      {cart.length ? (
        <button onClick={order}>Place order</button>
      ) : (
        <p>Your cart is empty.</p>
      )}
    </>
  );
}`,
  },
  {
    path: "web/src/pages/OrderPage.tsx",
    text: `export function OrderPage({ number }: { number: string }) {
  return (
    <>
      <h1>Thank you!</h1>
      <p>Order {number} is placed.</p>
    </>
  );
}`,
  },
  {
    path: "web/src/pages/ProductList.tsx",
    text: `import type { Product } from "../api";
import { ProductCard } from "../components/ProductCard";

type Props = {
  products: Product[];
  add: (product: Product) => void;
};

export function ProductList({ products, add }: Props) {
  return (
    <ul>
      {products.map((product) => (
        <ProductCard
          key={product.id}
          product={product}
          add={add}
        />
      ))}
    </ul>
  );
}`,
  },
  {
    path: "web/src/pages/ProductPage.tsx",
    text: `import type { Product } from "../api";

type Props = {
  product: Product;
  add: (product: Product) => void;
};

export function ProductPage({ product, add }: Props) {
  return (
    <article>
      <span className={\`picture \${product.id}\`} />
      <h1>{product.name}</h1>
      <p>\${product.price}</p>
      <p>{product.stock} in stock</p>
      <button
        disabled={!product.stock}
        onClick={() => add(product)}
      >
        Add to cart
      </button>
    </article>
  );
}`,
  },
  {
    path: "web/src/api.ts",
    text: `export type Product = {
  id: string;
  name: string;
  price: string;
  stock: number;
};

export type CartItem = {
  id: string;
  name: string;
  price: string;
  quantity: number;
};

export type Order = { number: number };

/** Sends a request to the api and returns its answer. */
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
) {
  const init = { method, body: JSON.stringify(body) };
  const response = await fetch(path, init);
  if (!response.ok) {
    const { status } = response;
    throw new Error(\`\${method} \${path} answered \${status}\`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}`,
  },
  {
    path: "web/src/App.tsx",
    text: `import { Header } from "./components/Header";
import { useCart } from "./hooks/useCart";
import { useShop } from "./hooks/useShop";
import { CartPage } from "./pages/CartPage";
import { OrderPage } from "./pages/OrderPage";
import { ProductList } from "./pages/ProductList";
import { ProductPage } from "./pages/ProductPage";

export function App() {
  const path = window.location.pathname;
  const shop = useShop(path);
  const { products, cart, loaded, error } = shop;
  const { notice, add, remove, order } = useCart(shop);
  const shown = products[0];

  let page = <p>Page not found</p>;
  if (error) page = <p>Something went wrong: {error}</p>;
  else if (!loaded) page = <p>Loading…</p>;
  else if (path === "/")
    page = <ProductList products={products} add={add} />;
  else if (path.startsWith("/products/") && shown)
    page = <ProductPage product={shown} add={add} />;
  else if (path === "/cart")
    page = <CartPage cart={cart} remove={remove} order={order} />;
  else if (path.startsWith("/orders/"))
    page = <OrderPage number={path.slice("/orders/".length)} />;

  return (
    <>
      <Header cart={cart} />
      {path !== "/" && <a href="/">Back to the shop</a>}
      {notice && <p role="alert">{notice}</p>}
      <main>{page}</main>
    </>
  );
}`,
  },
  {
    path: "web/package.json",
    text: `{
  "name": "web",
  "type": "module",
  "scripts": {
    "dev": "vite"
  },
  "dependencies": {
    "react": "^19.2.0",
    "react-dom": "^19.2.0"
  },
  "devDependencies": {
    "@vitejs/plugin-react": "^5.0.0",
    "vite": "^7.1.0"
  }
}`,
  },
  {
    path: "compose.yaml",
    text: `# The database of the shop.
services:
  postgres:
    image: postgres:18
    ports:
      - "5432:5432"
    environment:
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: shop`,
  },
  {
    path: "package.json",
    text: `{
  "name": "shop",
  "workspaces": ["api", "web"],
  "scripts": {
    "dev": "muxa -s api dev -s web dev -c 'docker compose up postgres' db"
  }
}`,
  },
];
