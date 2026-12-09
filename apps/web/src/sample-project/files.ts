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

const server = createServer(async (request, response) => {
  if (request.url !== "/api/products") {
    response.writeHead(404).end();
    return;
  }
  const { rows } = await db.query("SELECT id, name, price FROM products ORDER BY name");
  response.setHeader("Content-Type", "application/json");
  response.end(JSON.stringify(rows));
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

type Product = { id: number; name: string; price: string };

export function App() {
  const [products, setProducts] = useState<Product[]>([]);
  useEffect(() => {
    fetch("/api/products")
      .then((response) => response.json())
      .then(setProducts);
  }, []);

  return (
    <main>
      <h1>Corner shop</h1>
      <ul>
        {products.map(({ id, name, price }) => (
          <li key={id}>
            {name}: {price}
          </li>
        ))}
      </ul>
    </main>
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
