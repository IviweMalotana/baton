/**
 * Offline integration test for the GitHub REST client.
 *
 * Mocks global fetch, so every exported client operation is exercised without
 * a token, network or real repository.
 *
 * Run: npx tsx scripts/test-github-client.ts
 */

import {
  commitFiles,
  compareCommits,
  createPr,
  ensureBranch,
  forceBranch,
  getBranchSha,
  getCiChecks,
  getDefaultBranch,
  getFile,
  getTree,
  listDir,
  listUserRepos,
  openPrWithFile,
  putFile,
} from "../src/lib/github";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const calls: { method: string; path: string; body?: unknown }[] = [];
let refExists = false;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function text(body: string, status: number): Response {
  return new Response(body, { status });
}

const originalFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  const path = new URL(url).pathname + new URL(url).search;
  calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined });

  if (method === "GET" && path === "/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member") {
    return json([
      { full_name: "acme/app", private: false, permissions: { push: true } },
      { full_name: "acme/readonly", private: false, permissions: { push: false } },
    ]);
  }
  if (method === "GET" && path === "/repos/acme/app") {
    return json({ default_branch: "main" });
  }
  if (method === "GET" && path === "/repos/acme/app/git/ref/heads/main") {
    return json({ object: { sha: "base-sha" } });
  }
  if (method === "GET" && path === "/repos/acme/app/git/ref/heads/missing") {
    return text("Not Found", 404);
  }
  if (method === "POST" && path === "/repos/acme/app/git/refs") {
    if (refExists) return text("Reference already exists", 422);
    return json({ ref: "refs/heads/MyLittleBA-test" });
  }
  if (method === "PATCH" && path === "/repos/acme/app/git/refs/heads/MyLittleBA-test") {
    return json({});
  }
  if (method === "GET" && path.startsWith("/repos/acme/app/contents/")) {
    if (path.includes("/src/index.ts")) {
      return json({
        content: Buffer.from("export const x = 1;\n").toString("base64"),
        encoding: "base64",
        sha: "file-sha",
      });
    }
    if (path.includes("/src")) {
      return json([{ path: "src/index.ts", name: "index.ts", type: "file", sha: "file-sha" }]);
    }
    return text("Not Found", 404);
  }
  if (method === "PUT" && path.startsWith("/repos/acme/app/contents/")) {
    return json({ content: { sha: "new-file-sha" } });
  }
  if (method === "GET" && path === "/repos/acme/app/git/trees/main?recursive=1") {
    return json({
      tree: [{ path: "src/index.ts", type: "blob", sha: "blob-sha" }],
      truncated: false,
    });
  }
  if (method === "GET" && path === "/repos/acme/app/compare/main...MyLittleBA-test") {
    return json({
      files: [
        { filename: "src/index.ts", status: "modified", additions: 1, deletions: 0, patch: "@@ +1" },
      ],
    });
  }
  if (method === "GET" && path === "/repos/acme/app/git/commits/base-sha") {
    return json({ tree: { sha: "tree-base" } });
  }
  if (method === "POST" && path === "/repos/acme/app/git/blobs") {
    return json({ sha: "blob-new" });
  }
  if (method === "POST" && path === "/repos/acme/app/git/trees") {
    return json({ sha: "tree-new" });
  }
  if (method === "POST" && path === "/repos/acme/app/git/commits") {
    return json({ sha: "commit-new" });
  }
  if (method === "POST" && path === "/repos/acme/app/pulls") {
    return json({ number: 7, html_url: "https://github.com/acme/app/pull/7" });
  }
  if (method === "GET" && path === "/repos/acme/app/commits/main/check-runs?per_page=100&filter=latest") {
    return json({
      check_runs: [
        { name: "build", status: "completed", conclusion: "success", html_url: "https://ci/build" },
        { name: "tests", status: "in_progress", conclusion: null, html_url: "https://ci/tests" },
        { name: "lint", status: "completed", conclusion: "failure", html_url: "https://ci/lint" },
      ],
    });
  }
  if (method === "GET" && path === "/repos/acme/app/commits/main/status?per_page=100") {
    return json({
      statuses: [
        { context: "ci/legacy", state: "success", target_url: "https://ci/legacy" },
        { context: "ci/old", state: "error", target_url: "https://ci/old" },
      ],
    });
  }
  return text(`Unexpected ${method} ${path}`, 500);
}) as typeof fetch;

async function main() {
  console.log("GitHub REST client\n");

  const repos = await listUserRepos("token");
  check("lists only pushable repos", repos.length === 1 && repos[0].fullName === "acme/app");

  const base = await getDefaultBranch({ token: "token", repo: "acme/app" });
  check("reads default branch and sha", base.base === "main" && base.baseSha === "base-sha");

  check("finds an existing branch", (await getBranchSha({ token: "token", repo: "acme/app" }, "main")) === "base-sha");
  check("returns null for a missing branch", (await getBranchSha({ token: "token", repo: "acme/app" }, "missing")) === null);

  const file = await getFile({ token: "token", repo: "acme/app" }, "src/index.ts", "main");
  check("reads and decodes a file", file?.contents.includes("export const x") === true && file?.sha === "file-sha");
  check("returns null for a missing file", (await getFile({ token: "token", repo: "acme/app" }, "missing.ts", "main")) === null);

  const tree = await getTree({ token: "token", repo: "acme/app" }, "main");
  check("reads the repo tree", tree.entries.length === 1 && !tree.truncated);

  const diff = await compareCommits({ token: "token", repo: "acme/app" }, "main", "MyLittleBA-test");
  check("reads a comparison diff", diff[0]?.filename === "src/index.ts");

  const dir = await listDir({ token: "token", repo: "acme/app" }, "src", "main");
  check("lists a directory", dir[0]?.name === "index.ts");

  await ensureBranch({ token: "token", repo: "acme/app" }, "MyLittleBA-test", "base-sha");
  check("creates a branch", calls.some((c) => c.method === "POST" && c.path === "/repos/acme/app/git/refs"));

  refExists = true;
  await forceBranch({ token: "token", repo: "acme/app" }, "MyLittleBA-test", "base-sha");
  check("force-updates an existing branch", calls.some((c) => c.method === "PATCH" && c.path.includes("/git/refs/heads/MyLittleBA-test")));
  refExists = false;

  const commit = await commitFiles(
    { token: "token", repo: "acme/app" },
    {
      branch: "MyLittleBA-test",
      baseSha: "base-sha",
      message: "test",
      files: [{ path: "src/index.ts", contents: "export const x = 2;\n" }],
    }
  );
  check("commits multiple files atomically", commit === "commit-new");
  check(
    "commit body contains the file path",
    calls.some(
      (c) => c.method === "POST" && c.path === "/repos/acme/app/git/trees" &&
        JSON.stringify(c.body).includes("src/index.ts")
    )
  );

  await putFile(
    { token: "token", repo: "acme/app" },
    { filePath: "src/index.ts", contents: "new", message: "update", branch: "MyLittleBA-test", sha: "file-sha" }
  );
  check("updates a file", calls.some((c) => c.method === "PUT" && c.path.includes("/contents/src/index.ts")));

  const pr = await createPr(
    { token: "token", repo: "acme/app" },
    { title: "Test", head: "MyLittleBA-test", base: "main", body: "Body" }
  );
  check("opens a pull request", pr.number === 7 && pr.url.endsWith("/pull/7"));

  const fallbackPr = await openPrWithFile({
    token: "token",
    repo: "acme/app",
    branch: "MyLittleBA-test",
    filePath: "src/index.ts",
    fileContents: "fallback",
    commitMessage: "fallback",
    prTitle: "Fallback",
    prBody: "Fallback",
  });
  check("opens a requirements PR with a file", fallbackPr.number === 7);

  const checks = await getCiChecks({ token: "token", repo: "acme/app" }, "main");
  check("maps successful check runs", checks.some((c) => c.name === "build" && c.state === "success"));
  check("maps pending check runs", checks.some((c) => c.name === "tests" && c.state === "pending"));
  check("maps failed check runs", checks.some((c) => c.name === "lint" && c.state === "failure"));
  check("maps legacy commit statuses", checks.some((c) => c.name === "ci/legacy" && c.state === "success"));
  check("maps failing commit statuses", checks.some((c) => c.name === "ci/old" && c.state === "failure"));

  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} assertion(s) failed.`);
    process.exit(1);
  }
  console.log("PASSED: GitHub read, write, PR, branch, commit and CI operations behave correctly.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => {
    globalThis.fetch = originalFetch;
  });
