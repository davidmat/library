/**
 * Post-deploy check: the API's /health reports the expected commit, and the web app's page carries
 * the same commit in its library-commit meta tag. Retries while new custom domains and certificates come up.
 * Usage: node scripts/check-deploy.ts <api-url> <web-url> <commit>
 */

export async function check(apiUrl: string, webUrl: string, commit: string, fetchImpl = fetch) {
  const health = (await (await fetchImpl(new URL("/health", apiUrl))).json()) as {
    commit?: string;
  };
  if (health.commit !== commit) {
    throw new Error(`API reports commit ${health.commit}, expected ${commit}`);
  }
  const page = await fetchImpl(webUrl);
  if (!page.ok) throw new Error(`Web app returned ${page.status}`);
  const html = await page.text();
  const served = html.match(/<meta name="library-commit" content="([^"]*)"/)?.[1];
  if (served !== commit) throw new Error(`Web app serves commit ${served}, expected ${commit}`);
}

async function main() {
  const [apiUrl, webUrl, commit] = process.argv.slice(2);
  if (!apiUrl || !webUrl || !commit)
    throw new Error("Usage: check-deploy.ts <api-url> <web-url> <commit>");
  for (let attempt = 1; ; attempt++) {
    try {
      await check(apiUrl, webUrl, commit);
      console.log(`API and web app at ${commit}`);
      return;
    } catch (error) {
      if (attempt >= 12) throw error;
      console.log(`Attempt ${attempt}: ${(error as Error).message}; retrying in 10 s`);
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
  }
}

if (import.meta.main) {
  await main();
}
