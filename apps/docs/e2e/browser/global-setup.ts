import { buildAndServe } from "../serve";

export default async function globalSetup(): Promise<() => Promise<void>> {
  const { origin, stop } = await buildAndServe();
  process.env.BROWSER_E2E_ORIGIN = origin;
  return stop;
}
