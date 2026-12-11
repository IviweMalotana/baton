/**
 * Optional live integration check for GitHub and Jira.
 *
 * Run:
 *   npx tsx scripts/test-integrations-live.ts
 *
 * Environment:
 *   GITHUB_TEST_TOKEN       token with repo read access
 *   GITHUB_TEST_REPO        owner/name
 *   GITHUB_TEST_FILE        optional path, defaults to README.md
 *   JIRA_TEST_BASE_URL      https://acme.atlassian.net
 *   JIRA_TEST_EMAIL         account email
 *   JIRA_TEST_API_TOKEN     API token
 *   JIRA_TEST_PROJECT_KEY   project key
 *   INTEGRATION_WRITE=1     also post a harmless Jira comment
 *
 * Missing GitHub or Jira variables skip that provider. This script is not part
 * of `npm test`; it is for a real account.
 */

import { loadLocalEnv } from "./load-env";
import { getDefaultBranch, getFile, getTree, type GhClient } from "../src/lib/github";
import {
  addIssueComment,
  getIssue,
  listIssues,
  listProjects,
  verifyConnection,
  type JiraConnectionConfig,
} from "../src/lib/jira/client";

loadLocalEnv();

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✅ ${name}`);
  else {
    failures++;
    console.log(`  ❌ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

async function testGithub(): Promise<boolean> {
  const token = process.env.GITHUB_TEST_TOKEN ?? "";
  const repo = process.env.GITHUB_TEST_REPO ?? "";
  if (!token || !repo) {
    console.log("GitHub: SKIP (set GITHUB_TEST_TOKEN and GITHUB_TEST_REPO)");
    return false;
  }

  console.log(`GitHub: ${repo}`);
  const client: GhClient = { token, repo };
  try {
    const { base, baseSha } = await getDefaultBranch(client);
    check("reads default branch", Boolean(base && baseSha));
    const tree = await getTree(client, base);
    check("reads repo tree", tree.entries.length > 0);
    const filePath = process.env.GITHUB_TEST_FILE || "README.md";
    const file = await getFile(client, filePath, base);
    check(`reads ${filePath}`, file !== null && file.contents.length > 0);
    console.log(`  branch=${base} sha=${baseSha.slice(0, 7)} files=${tree.entries.length}`);
    return true;
  } catch (err) {
    failures++;
    console.log(`  ❌ GitHub request failed: ${(err as Error).message}`);
    return true;
  }
}

async function testJira(): Promise<boolean> {
  const baseUrl = process.env.JIRA_TEST_BASE_URL ?? "";
  const email = process.env.JIRA_TEST_EMAIL ?? "";
  const apiToken = process.env.JIRA_TEST_API_TOKEN ?? "";
  const projectKey = process.env.JIRA_TEST_PROJECT_KEY ?? "";
  if (!baseUrl || !email || !apiToken || !projectKey) {
    console.log(
      "Jira: SKIP (set JIRA_TEST_BASE_URL, JIRA_TEST_EMAIL, JIRA_TEST_API_TOKEN, JIRA_TEST_PROJECT_KEY)"
    );
    return false;
  }

  console.log(`Jira: ${baseUrl} / ${projectKey}`);
  const cfg: JiraConnectionConfig = { baseUrl, email, apiToken };
  try {
    const me = await verifyConnection(cfg);
    check("verifies credentials", Boolean(me.accountId));
    const projects = await listProjects(cfg);
    check("lists projects", projects.some((p) => p.key === projectKey));
    const { issues } = await listIssues(cfg, projectKey, { maxResults: 5 });
    check("lists issues", Array.isArray(issues));
    if (issues[0]) {
      const issue = await getIssue(cfg, issues[0].key);
      check(`reads ${issues[0].key}`, issue.summary.key === issues[0].key);
      if (process.env.INTEGRATION_WRITE === "1") {
        await addIssueComment(cfg, issues[0].key, "MyLittleBA integration check — safe to ignore.");
        check("posts a test comment", true);
      }
    }
    console.log(`  account=${me.displayName} projects=${projects.length} issues=${issues.length}`);
    return true;
  } catch (err) {
    failures++;
    console.log(`  ❌ Jira request failed: ${(err as Error).message}`);
    return true;
  }
}

async function main() {
  console.log("Live integration checks\n");
  const github = await testGithub();
  const jira = await testJira();
  console.log("");
  if (failures > 0) {
    console.error(`FAILED: ${failures} live integration check(s) failed.`);
    process.exit(1);
  }
  if (!github && !jira) {
    console.log("SKIPPED: no live integration environment variables were configured.");
    return;
  }
  console.log("PASSED: configured live integrations responded.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
