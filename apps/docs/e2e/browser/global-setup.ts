import { buildAndServe } from "../serve";

// Serves the built site once for the run and gives the tests its origin through the environment.
export default async function globalSetup(): Promise<() => Promise<void>> {
  const { origin, stop } = await buildAndServe();
  process.env.BROWSER_E2E_ORIGIN = origin;
  return stop;
}
