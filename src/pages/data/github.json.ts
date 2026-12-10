/**
 * /data/github.json in the build: the data the pages were rendered with
 * (src/lib/github-data.ts). On the server this one path is served from the
 * data directory instead, which the refresh timer keeps current
 * (deploy/site-config.json githubData); the copy here is the fallback for
 * local serving and the seed of that directory.
 */
import { githubData } from "../../lib/github-data";

export function GET() {
  return new Response(`${JSON.stringify(githubData(), null, 1)}\n`, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
