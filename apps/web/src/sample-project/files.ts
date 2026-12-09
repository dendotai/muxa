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
  FROM cart c JOIN products p ON p.id = c.product_id ORDER BY p.name\`;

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
      await rows(
        \`INSERT INTO cart (product_id, quantity) VALUES ($1, 1)
          ON CONFLICT (product_id) DO UPDATE SET quantity = cart.quantity + 1\`,
        [id],
      );
      return [201, await rows(cart)];
    }
    case "DELETE /api/cart/:id": {
      const [item] = await rows(
        "UPDATE cart SET quantity = quantity - 1 WHERE product_id = $1 RETURNING quantity",
        [id],
      );
      if (!item) return [404];
      await rows("DELETE FROM cart WHERE quantity = 0");
      await rows("UPDATE products SET stock = stock + 1 WHERE id = $1", [id]);
      return [204];
    }
    case "POST /api/orders": {
      const [item] = await rows("DELETE FROM cart RETURNING product_id");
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
    console.error("error ", (error as Error).message);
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
    path: "web/src/App.tsx",
    text: `import { useEffect, useState } from "react";

type Product = { id: string; name: string; price: string; stock: number };
type CartItem = { id: string; name: string; price: string; quantity: number };

async function api<T>(path: string, method = "GET", body?: unknown) {
  const response = await fetch(path, { method, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(\`\${method} \${path} answered \${response.status}\`);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export function App() {
  const path = window.location.pathname;
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const requests: Promise<void>[] = [];
    if (path === "/") requests.push(api<Product[]>("/api/products").then(setProducts));
    if (path.startsWith("/products/"))
      requests.push(api<Product>(\`/api\${path}\`).then((product) => setProducts([product])));
    requests.push(api<CartItem[]>("/api/cart").then(setCart));
    Promise.all(requests).then(() => setLoaded(true), (reason) => setError(reason.message));
  }, []);

  // Runs a change of the cart, and says so when the api did not make it.
  const change = async (request: () => Promise<void>, failure: string) => {
    try {
      await request();
      setNotice("");
    } catch {
      setNotice(failure);
    }
  };

  const add = (product: Product) =>
    change(async () => {
      setCart(await api<CartItem[]>("/api/cart", "POST", { id: product.id }));
      setProducts(products.map((p) => (p === product ? { ...p, stock: p.stock - 1 } : p)));
    }, \`Could not add the \${product.name.toLowerCase()}\`);

  const remove = (item: CartItem) =>
    change(async () => {
      await api(\`/api/cart/\${item.id}\`, "DELETE");
      const left = { ...item, quantity: item.quantity - 1 };
      setCart(cart.flatMap((i) => (i !== item ? [i] : left.quantity ? [left] : [])));
    }, \`Could not remove the \${item.name.toLowerCase()}\`);

  const placeOrder = () =>
    change(async () => {
      const order = await api<{ number: number }>("/api/orders", "POST");
      window.location.assign(\`/orders/\${order.number}\`);
    }, "Could not place the order");

  const count = cart.reduce((sum, item) => sum + item.quantity, 0);
  const shown = products[0];
  let page = <p>Page not found</p>;
  if (error) page = <p>Something went wrong: {error}</p>;
  else if (!loaded) page = <p>Loading…</p>;
  else if (path === "/")
    page = (
      <ul>
        {products.map((product) => (
          <li key={product.id} className="card">
            <span className={\`picture \${product.id}\`} />
            <a href={\`/products/\${product.id}\`}>{product.name}</a>
            <span>\${product.price}</span>
            <button title="Add to cart" disabled={!product.stock} onClick={() => add(product)}>
              +
            </button>
          </li>
        ))}
      </ul>
    );
  else if (path.startsWith("/products/") && shown)
    page = (
      <article>
        <span className={\`picture \${shown.id}\`} />
        <h1>{shown.name}</h1>
        <p>\${shown.price}</p>
        <p>{shown.stock} in stock</p>
        <button disabled={!shown.stock} onClick={() => add(shown)}>Add to cart</button>
      </article>
    );
  else if (path === "/cart")
    page = (
      <>
        <h1>Cart</h1>
        {cart.map((item) => (
          <p key={item.id} className="row">
            {item.quantity} × {item.name}
            <span>\${item.price}</span>
            <button onClick={() => remove(item)}>Remove</button>
          </p>
        ))}
        {count ? <button onClick={placeOrder}>Place order</button> : <p>Your cart is empty.</p>}
      </>
    );
  else if (path.startsWith("/orders/"))
    page = (
      <>
        <h1>Thank you!</h1>
        <p>Order {path.slice("/orders/".length)} is placed.</p>
      </>
    );

  return (
    <>
      <header>
        <strong>Corner shop</strong>
        <a href="/cart">Cart ({count})</a>
      </header>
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
  "name": "corner-shop",
  "workspaces": ["api", "web"],
  "scripts": {
    "dev": "muxa -s api dev -s web dev -c 'docker compose up postgres' db"
  }
}`,
  },
];
